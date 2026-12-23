"""Shortlist rules: a job qualifies when it is VP/Director level, in India, and names a data tool.

Everything that decides "is this the kind of job we want" lives in this file.
To add a tool, add a line to TOOLS. To add a seniority wording, add a line to LEVELS.
"""
import re
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

# ---------------------------------------------------------------- seniority
# Order matters: the first match wins, so "Associate Director" must come before "Director".
LEVELS = [
    ('AVP', r'\b(?:ass\w*t\.?|associate|assoc\.?|deputy|junior)\s+vice[\s-]+president\b|\b(?:avp|dvp)\b'),
    ('SVP / EVP', r'\b(?:senior|executive|sr\.?|exec\.?|group)\s+vice[\s-]+president\b|\b(?:svp|evp)\b|\b(?:senior|sr\.?)\s+vp\b'),
    ('VP', r'\bvice[\s-]+president\b|\bvp\b'),
    ('Managing / Executive Director', r'\b(?:managing|executive|exec\.?)\s+director\b'),
    ('Associate Director', r'\b(?:associate|assistant|assoc\.?|asst\.?|deputy)\s+director\b'),
    ('Director', r'\bdirector\b'),
    ('Head', r'\bhead\s+of\b|^\s*(?:(?:global|regional|national|country|group|india)\s+)?head\s*[-–,:|]'),
]
LEVELS = [(name, re.compile(pattern, re.I)) for name, pattern in LEVELS]

# Titles that contain a senior word but are not senior jobs ("Executive Assistant to the Director").
NOT_SENIOR = re.compile(
    r'\b(?:assistant|secretary|ea|pa|aide|support|associate|analyst|office)\s+to\b'
    r'|\bexecutive\s+(?:assistant|secretary)\b|\bpersonal\s+assistant\b|\bsecretary\b'
    r'|\breporting\s+to\b|\bdirector[\'’]?s\s+office\b'
    r'|\b(?:art|creative|film|casting|music|choir|medical|nursing|funeral)\s+director\b'
    r'|\bintern(?:ship)?\b|\bfresher\b|\btrainee\b|\bapprentice\b|\breceptionist\b|\bdata entry\b', re.I)

# Some banks keep the grade out of the title and state it in the description instead:
# "Corporate Title: Vice President" (Deutsche Bank), "Vice President Expectations" (Barclays).
STATED = re.compile(
    r'\b(?:corporate\s+title|corporate\s+grade|job\s+(?:level|grade)|officer\s+title|designation)\s*(?:is|[:\-–])\s*'
    r'((?:(?:assistant|associate|senior|executive|managing|deputy)\s+)?(?:vice[\s-]+president|director)|avp|svp|evp|dvp|vp)\b'
    r'|\b((?:(?:assistant|associate|senior)\s+)?(?:vice\s+president|director))\s+expectations\b', re.I)


def readable(text):
    """Undo separators such as 'Risk_Vice President_Mumbai' that hide words from the patterns."""
    return str(text or '').replace('_', ' ')


def level_of(title, description=''):
    """Return (level, where it was found) or ('', '')."""
    title = readable(title)
    if NOT_SENIOR.search(title):
        return '', ''
    for name, pattern in LEVELS:
        if pattern.search(title):
            return name, 'title'
    stated = STATED.search(readable(description))
    if stated:
        words = stated.group(1) or stated.group(2)
        for name, pattern in LEVELS:
            if pattern.search(words):
                return name, 'description'
    return '', ''


# -------------------------------------------------------------------- tools
# (label, points, pattern). Points only affect ranking; any one tool is enough to qualify.
TOOLS = [
    ('Python', 14, r'\bpython\b|\bpyspark\b|\bpandas\b'),
    ('SQL', 14, r'\bsql\b|\bpl/?sql\b|\bt-?sql\b|\b(?:my|postgre|ms\s?)sql\b'),
    ('SAS', 14, r'\bsas\b(?!\s*70)'),
    ('Power BI', 12, r'\bpower[\s-]?bi\b|\bpowerbi\b|\bdax\b|\bpower\s+query\b'),
    ('Tableau', 10, r'\btableau\b'),
    ('Dashboarding', 8, r'\bdash\s?boards?\b|\bdash\s?boarding\b'),
    ('Advanced Excel', 8,
     r'\b(?:advanced?|expert(?:ise|[\s-]level)?)\b[^.;\n]{0,30}\b(?-i:Excel|EXCEL)\b'
     r'|\bstrong\s+(?:ms[\s-]*|microsoft\s+)?(?-i:Excel|EXCEL)\b'
     r'|\b(?-i:Excel|EXCEL)\b\s*(?:\(\s*advanced|[-–:,]?\s*advanced|macros?|model|formula|vba|pivot)'
     r'|\bmodel(?:s|ling|ing)?\s+(?:in|using|with|on)\s+(?:ms[\s-]*|microsoft\s+)?(?-i:Excel|EXCEL)\b'
     r'|\bpivot\s+tables?\b|\bv-?lookups?\b'),
    ('VBA', 8, r'\bvba\b|\bexcel\s+macros?\b'),
    ('R', 8, r'\b(?-i:R)\s*(?:programming|studio)\b|\brstudio\b'
             r'|\b(?:python|sas|sql|matlab|stata|spss|scala|julia)\s*(?:,|/|\bor\b|\band\b|&|,\s*and|,\s*or)\s*(?-i:R)\b(?!\s*&|\'|’)'
             r'|(?<![\w&])(?-i:R)\s*(?:,|/|\bor\b|\band\b)\s*(?:python|sas|sql|matlab|stata|spss|scala|julia)\b'),
    ('Qlik', 6, r'\bqlik\s?(?:view|sense)?\b'),
    ('Looker', 6, r'\blooker\b|\bdata\s?studio\b'),
    ('Alteryx', 6, r'\balteryx\b'),
    ('Snowflake', 6, r'\bsnowflake\b'),
    ('Databricks', 6, r'\bdatabricks\b'),
    ('Spark', 6, r'\bapache\s+spark\b|\bpyspark\b|\bspark\s?sql\b|(?<!\w)(?-i:Spark)\s*(?:,|/|and\b)'),
    ('Cloud warehouse', 6, r'\bbig\s?query\b|\bredshift\b|\bsynapse\b'),
    ('SPSS / Stata / MATLAB', 6, r'\bspss\b|\bstata\b|\bmatlab\b'),
    ('Other BI', 6, r'\bmicrostrategy\b|\bcognos\b|\bthoughtspot\b|\bsisense\b|\bdomo\b|\bsuperset\b'),
]
TOOLS = [(label, points, re.compile(pattern, re.I)) for label, points, pattern in TOOLS]


def tools_in(text):
    """Tools named in the text, most valuable first. Plain "Excel" / "MS Office" does not count."""
    text = readable(text)
    return [label for label, _, pattern in TOOLS if pattern.search(text)]


# ---------------------------------------------------------------- job family
# Used for the dashboard filter and for ranking. It never removes a job from the shortlist.
FAMILIES = [
    ('Software & IT', r'\b(?:software|full[\s-]?stack|back[\s-]?end|front[\s-]?end|java|\.net|devops|sre|site reliability|infrastructure|application (?:development|support)|developer|production support|cyber\w*|security|network|engineer(?:ing)?|technology|architect)\b'),
    ('Data & analytics', r'\b(?:data|analytics?|business intelligence|bi|insights?|(?<!regulatory )(?<!financial )reporting|mis|machine learning|ml|ai|artificial intelligence|decision science|statistic\w*|visuali[sz]ation|dashboards?)\b'),
    ('Risk & compliance', r'\b(?:risk|credit|model|compliance|aml|kyc|financial crime|fraud|audit|controls?|regulatory|basel|ifrs|underwriting|collections)\b'),
    ('Finance', r'\b(?:finance|financial|fp&a|accounting|controller|treasury|tax|valuations?|investment|portfolio|equity|research|quant\w*|pricing|trading|markets?)\b'),
    ('Product & strategy', r'\b(?:product|strategy|strategic|transformation|consult\w*|program(?:me)?|project|change|business analyst|growth)\b'),
    ('Operations', r'\b(?:operations?|supply chain|procurement|logistics|service delivery|process|settlements?|collateral)\b'),
    ('Sales & marketing', r'\b(?:sales|marketing|customer|client|relationship|commercial|account)\b'),
    ('People', r'\b(?:hr|human resources|talent|people|compensation|payroll|recruit\w*|benefits)\b'),
]
FAMILIES = [(label, re.compile(pattern, re.I)) for label, pattern in FAMILIES]


def family_of(title):
    title = readable(title)
    if re.search(r'\bdata\s+(?:engineer|scien|analy|governance|platform|architect)', title, re.I):
        return 'Data & analytics'
    return next((label for label, pattern in FAMILIES if pattern.search(title)), 'Other')


# ------------------------------------------------------------------ location
CITIES = ('noida|gurgaon|gurugram|delhi|mumbai|bengaluru|bangalore|hyderabad|pune|chennai|kolkata|ahmedabad|'
          'gandhinagar|jaipur|kochi|thiruvananthapuram|coimbatore|chandigarh|mohali|indore|vadodara').split('|')
_INDIA = re.compile(r'\bIndia\b', re.I)
_CODE = re.compile(r'(?:^|,\s*)(?:IN|IND)(?:$|\s*[(;,])')   # country code; also Indiana's, hence the check below
_CITY = re.compile(r'\b(?:' + '|'.join(CITIES) + r')\b', re.I)
_ABROAD = re.compile(r'\b(?:USA?|United States|Texas|UK|United Kingdom|Pakistan|Canada|Singapore)\b', re.I)


def in_india(location):
    location = str(location or '')
    if _INDIA.search(location):
        return True
    return not _ABROAD.search(location) and bool(_CODE.search(location) or _CITY.search(location))


# ------------------------------------------------------------------- helpers
def canonical(url):
    p = urlsplit(url)
    if p.scheme not in ('https', 'http') or not p.hostname or p.username or p.password:
        return ''
    query = urlencode([(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True)
                       if not k.lower().startswith(('utm_', 'trk', 'tracking'))])
    return urlunsplit((p.scheme, p.netloc.lower(), p.path.rstrip('/'), query, ''))


def assess(row, profile=None):
    """Check one job against the three rules and explain any that fail."""
    profile = profile or {}
    title, description = str(row.get('title', '')), str(row.get('description', ''))
    level, level_source = level_of(title, description)
    tools = tools_in(title + '\n' + description)
    gates = {'level': bool(level), 'tools': bool(tools), 'india': in_india(row.get('location', ''))}
    gaps = []
    if not gates['level']:
        gaps.append('Not stated as VP or Director level')
    if not gates['tools']:
        gaps.append('No qualifying tool named' if description else 'Description unavailable, so tools could not be checked')
    if not gates['india']:
        gaps.append('India work location not confirmed')
    skills = {str(s).casefold() for s in profile.get('skills', [])}
    return {'gates': gates, 'level': level, 'level_source': level_source, 'tools': tools,
            'family': family_of(title), 'gaps': gaps,
            'supported_skill_matches': [t for t in tools if t.casefold() in skills],
            'availability': 'unverified'}
