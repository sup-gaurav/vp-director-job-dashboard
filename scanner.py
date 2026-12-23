"""Search plan and ranking. The rules for what qualifies are in quality.py."""
import html, re
import quality

PREFERRED_COMPANIES = "Citi|Goldman Sachs|JPMorgan|JPMorganChase|Deutsche Bank|Barclays|Morgan Stanley|UBS|Nomura|BNP Paribas|Societe Generale|Macquarie|Credit Agricole|DBS|Wells Fargo|Standard Chartered|HSBC|Bank of America|MUFG|State Street|BNY|Northern Trust|American Express|BlackRock|Ares Management|Fidelity|Apex Group|Moody's|Fitch|S&P Global|Experian|Equifax|TransUnion|MSCI|Kroll|EY|Deloitte|KPMG|PwC|Accenture|Capgemini|Cognizant|Evalueserve|EXL|SG Analytics|Tiger Analytics|Acuity|ZS|Capco|PayU|ICICI Bank|Credit Saison|NatWest|OakNorth|Jefferies|SBI Card|HDFC Bank|Kotak Mahindra|Acies|BDO|Fractal|Genpact|CRISIL|Blackstone".split('|')

# Indeed understands title:(...) and OR, and returns full descriptions. These searches ask for every
# VP/Director title in India; the tool rule is then checked here against the full description, so a
# job is not missed because Indeed failed to index one tool word.
TOOL_WORDS = '(python OR sql OR sas OR "power bi" OR tableau OR dashboard OR dashboards OR "advanced excel" OR vba OR qlik OR alteryx)'
INDEED_QUERIES = [
    'title:("vice president")',
    'title:(VP OR SVP OR EVP)',
    'title:(AVP OR DVP)',
    'title:("assistant vice president" OR "associate vice president" OR "deputy vice president")',
    'title:("senior vice president" OR "executive vice president")',
    'title:(director)',
    'title:("associate director" OR "assistant director" OR "deputy director")',
    'title:("managing director" OR "executive director" OR "senior director")',
    'title:("head of")',
    'title:("vice president" OR VP OR AVP OR SVP) ' + TOOL_WORDS,
    'title:(director OR "head of") ' + TOOL_WORDS,
    # Banks that state the grade in the description rather than the title.
    '("corporate title" OR "vice president expectations") ("vice president" OR VP OR AVP OR director) ' + TOOL_WORDS,
]

# LinkedIn has no title: filter, so pair each seniority wording with each tool.
LINKEDIN_LEVELS = ['vice president', 'director', 'assistant vice president', 'associate director', 'AVP', 'senior vice president', 'head of']
LINKEDIN_TOOLS = ['python', 'sql', 'power bi', 'sas', 'tableau', 'advanced excel', 'dashboard']
LINKEDIN_QUERIES = [f'"{level}" {tool}' for tool in LINKEDIN_TOOLS for level in LINKEDIN_LEVELS]


def queries_for(source, employers=()):
    if source == 'indeed':
        return list(INDEED_QUERIES)
    return LINKEDIN_QUERIES + [name + ' vice president' for name in employers]


LEVEL_POINTS = {'VP': 25, 'SVP / EVP': 25, 'Director': 25, 'Managing / Executive Director': 25,
                'Associate Director': 22, 'Head': 22, 'AVP': 18}
FAMILY_POINTS = {'Data & analytics': 20, 'Risk & compliance': 14, 'Finance': 12, 'Product & strategy': 8,
                 'Operations': 6, 'Software & IT': 0, 'Sales & marketing': 0, 'People': 0, 'Other': 4}
CITY_POINTS = [('noida', 18), ('gurugram', 18), ('gurgaon', 18), ('delhi', 15), ('mumbai', 10), ('bengaluru', 10),
               ('bangalore', 10), ('hyderabad', 8), ('pune', 8), ('chennai', 8)]
TOOL_CAP = 45


def clean(value):
    if value is None:
        return ''
    text = str(value)
    if text.lower() in ('nan', 'nat', 'none', '<na>'):
        return ''
    return html.unescape(re.sub('<[^>]+>', ' ', text)).strip()


def has(text, word):
    return re.search(r'(?<!\w)' + re.escape(word) + r'(?!\w)', text, re.I) is not None


def score(job, assessment):
    """Rank a job. Points order the list; they never decide whether a job qualifies."""
    text = quality.readable(job.get('title', '') + ' ' + job.get('description', ''))
    location = job.get('location', '').lower()
    points = LEVEL_POINTS.get(assessment['level'], 0)
    points += min(TOOL_CAP, sum(p for label, p, _ in quality.TOOLS if label in assessment['tools']))
    points += FAMILY_POINTS.get(assessment['family'], 0)
    points += max([w for city, w in CITY_POINTS if city in location] or [0])
    if any(has(job.get('company', ''), c) for c in PREFERRED_COMPANIES):
        points += 12
    for signal, penalty in [('entry level', -20), ('0-2 years', -25), ('night shift', -8), ('temporary', -5)]:
        if has(text, signal):
            points += penalty
    mode = 'Hybrid' if has(text, 'hybrid') else 'Remote' if has(text, 'remote') or has(text, 'work from home') else ''
    return {'match_score': points, 'work_mode': mode,
            'tier': 'hot' if points >= 85 else 'good' if points >= 60 else 'monitor' if points >= 40 else 'stretch'}
