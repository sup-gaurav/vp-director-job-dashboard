"""What counts: VP/Director level, a named data tool, and a workplace in India.

Edit this file to change who gets shortlisted. The order of the shortlist (points) is in config/scoring.json.
"""
from __future__ import annotations

import re

# ---------------------------------------------------------------- seniority
# Order matters: the first match wins, so "Associate Director" must come before "Director".
# "Analytics Head" and "Head Analytics" are Heads; "Branch Head", "Plant Head" and "Head Office" are not.
_FIELD = (r"data|analytics?|insights?|bi|business\s+intelligence|mis|reporting|risk|credit|fraud|compliance|aml|financial\s+crime|modell?ing|finance|accounts?|fp&a|treasury|audit|tax|pricing|"
          r"strategy|product|technology|it|digital|engineering|operations|ops|ai|ml|machine\s+learning|(?:data|decision)\s+science|research|quant\w*|transformation|governance|portfolio|collections|"
          r"underwriting|marketing|growth|crm|supply\s+chain|procurement|hr|human\s+resources|people|sales|customer\s+success|investments?|legal|programs?")
_UNIT = r"business|national|country|regional|zonal|practice|vertical|delivery|department|division|group|global|functional?"
LEVELS = [
    ("AVP", r"\b(?:ass\w*t\.?|associate|assoc\.?|deputy|junior)\s+vice[\s-]+president\b|\b(?:avp|dvp)\d?\b"),
    ("SVP / EVP", r"\b(?:senior|executive|sr\.?|exec\.?|group)\s+vice[\s-]+president\b|\b(?:svp|evp)\d?\b|\b(?:senior|sr\.?)\s+vp\d?\b"),
    ("VP", r"\bvice[\s-]+president\b|\bvp\d?\b"),
    ("Managing / Executive Director", r"\b(?:managing|executive|exec\.?)\s+director\b"),
    ("Associate Director", r"\b(?:associate|assistant|assoc\.?|asst\.?|deputy)\s+director\b"),
    ("Director", r"\bdirector\b"),
    ("Chief officer", r"\bchief\s+(?:\w+\s+){1,3}officer\b"),
    ("Head", r"\bhead\s+of\b|^\s*(?:(?:global|regional|national|country|group|india)\s+)?head\s*[-–,:|]|[-–,|]\s*head\s*$"
             r"|\bhead\s+(?:" + _FIELD + r")\b|\b(?:" + _FIELD + "|" + _UNIT + r")\s+head\b(?!\s*(?:office|quarter|count|hunt))"),
    # In consulting and investing a Principal ranks with a Director. "Principal Engineer" and "Principal Consultant" are other grades.
    ("Principal", r"^(?!.*\b(?:engineer|developer|architect|consultant|programmer|school|college)\b)(?:\s*principal\s*(?:[-–,:|(/]|$)|.*[-–,|/(]\s*principal\s*\)?\s*$|.*\bprincipal\s+(?:data|analytics?|risk|credit|decision|quant\w*|machine learning|ai|bi|business intelligence|strategy|insights?)\b)"),
]
LEVELS = [(name, re.compile(pattern, re.I)) for name, pattern in LEVELS]

# Titles that contain a senior word but are not senior jobs ("Executive Assistant to the Director").
NOT_SENIOR = re.compile(
    r"\b(?:assistant|secretary|ea|pa|aide|support|associate|analyst|office)\s+to\b"
    r"|\bexecutive\s+(?:assistant|secretary)\b|\bpersonal\s+assistant\b|\bsecretary\b"
    r"|\bvice[\s-]+principal\b|\breporting\s+to\b|\bdirector['’]?s\s+office\b"
    r"|\b(?:art|creative|film|casting|music|choir|medical|nursing|funeral)\s+director\b"
    r"|\bintern(?:ship)?\b|\bfresher\b|\btrainee\b|\bapprentice\b|\breceptionist\b|\bdata entry\b", re.I)

# Some banks keep the grade out of the title and state it in the description instead: "Corporate Title: Vice President"
# (Deutsche Bank, Bank of America), "Vice President Expectations" (Barclays), "at vice president level" (NatWest).
_GRADE = r"(?:(?:assistant|associate|senior|executive|managing|deputy)\s+)?(?:vice[\s-]+president|director)"
STATED = re.compile(
    r"\b(?:corporate\s+title|corporate\s+grade|job\s+(?:level|grade)|officer\s+title|designation)\s*(?:is|[:\-–])\s*(" + _GRADE + r"|avp|svp|evp|dvp|vp)\b"
    r"|\b(" + _GRADE + r")\s+expectations\b"
    r"|\b(?:this|the)\s+role\s+(?:is\s+)?at\s+(?:an?\s+)?(" + _GRADE + r")\s+level\b", re.I)


def readable(text) -> str:
    """Undo separators such as 'Risk_Vice President_Mumbai' that hide words from the patterns."""
    return str(text or "").replace("_", " ")


def spelled_out(title) -> str:
    """Write short forms in full: "Sr. V.P." becomes "Sr. VP" and "Assoc. Dir." becomes "Assoc. Director"."""
    title = re.sub(r"\b([ASED]\.?\s?)?V\.\s?P\b\.?", lambda m: (m[1] or "")[:1] + "VP", readable(title), flags=re.I)
    return re.sub(r"(?<!active )\bdir\b\.?(?!ect)", "Director", title, flags=re.I)


def level_of(title, description=""):
    """Return (level, 'title' or 'description'), or ('', '') when the job is not VP/Director level."""
    title = spelled_out(title)
    if NOT_SENIOR.search(title):
        return "", ""
    for name, pattern in LEVELS:
        if pattern.search(title):
            return name, "title"
    stated = STATED.search(readable(description))
    if stated:
        words = next(g for g in stated.groups() if g)
        for name, pattern in LEVELS:
            if pattern.search(words):
                return name, "description"
    return "", ""


# Titles that sound senior but do not count. The Coverage tab lists them, so a wrong rule shows up instead of losing jobs quietly.
NEAR_MISSES = [
    ("General Manager, DGM, AGM", r"\bgeneral\s+manager\b|\b(?:gm|dgm|agm|cgm|avgm|sr\.?\s*gm)\b"),
    ("Head", r"\bhead\b(?!\s*(?:office|quarter|count|hunt))"),
    ("Principal", r"\bprincipal\b"),
    ("Chief or C-level", r"\bchief\b|\b(?:ceo|cfo|cto|coo|cio|cdo|cro|cmo|ciso|chro)\b"),
    ("Partner, President, Country Manager", r"^\s*(?:managing\s+|equity\s+)?partner\b|\bpresident\b|\bcountry\s+manager\b"),
]
NEAR_MISSES = [(name, re.compile(pattern, re.I)) for name, pattern in NEAR_MISSES]


def near_miss(title) -> str:
    title = spelled_out(title)
    if NOT_SENIOR.search(title) or level_of(title)[0]:
        return ""
    return next((name for name, pattern in NEAR_MISSES if pattern.search(title)), "")


# -------------------------------------------------------------------- tools
# Any one of these is enough to qualify. Plain "Excel" or "MS Office" does not count: almost every posting says it.
TOOLS = [
    ("Python", r"\bpython\b|\bpyspark\b|\bpandas\b"),
    # "MQL, SQL, BANT" in sales jobs means sales-qualified lead, not the language.
    ("SQL", r"(?<!mql, )(?<!mql/)(?<!mql / )(?<!mql and )(?<!mql & )(?<!mql to )(?<!mqls, )(?<!mqls and )(?<!qualified lead \()(?<!qualified leads \()\bsql\b(?!\s*(?:,|/|and|&|to)\s*(?:mqls?|bant)\b)(?!\s*\(sales)|\bpl/?sql\b|\bt-?sql\b|\b(?:my|postgre|ms\s?)sql\b"),
    ("SAS", r"\bsas\b(?!\s*70)"),
    ("Power BI", r"\bpower[\s-]?bi\b|\bpowerbi\b|\bdax\b|\bpower\s+query\b"),
    ("Tableau", r"\btableau\b"),
    ("Dashboarding", r"\bdash\s?boards?\b|\bdash\s?boarding\b"),
    ("Advanced Excel",
     r"\b(?:advanced?|expert(?:ise|[\s-]level)?)\b[^.;\n]{0,30}\b(?-i:Excel|EXCEL)\b"
     r"|\bstrong\s+(?:ms[\s-]*|microsoft\s+)?(?-i:Excel|EXCEL)\b"
     r"|\b(?-i:Excel|EXCEL)\b\s*(?:\(\s*advanced|[-–:,]?\s*advanced|macros?|model|formula|vba|pivot)"
     r"|\bmodel(?:s|ling|ing)?\s+(?:in|using|with|on)\s+(?:ms[\s-]*|microsoft\s+)?(?-i:Excel|EXCEL)\b"
     r"|\bpivot\s+tables?\b|\bv-?lookups?\b"),
    ("VBA", r"\bvba\b|\bexcel\s+macros?\b"),
    ("Qlik", r"\bqlik\s?(?:view|sense)?\b"),
    ("Looker", r"\blooker\b|\bdata\s?studio\b"),
    ("Alteryx", r"\balteryx\b"),
    ("Snowflake", r"\bsnowflake\b"),
    ("Databricks", r"\bdatabricks\b"),
    ("Spark", r"\bapache\s+spark\b|\bpyspark\b|\bspark\s?sql\b|(?<!\w)(?-i:Spark)\s*(?:,|/|and\b)"),
    ("Cloud warehouse", r"\bbig\s?query\b|\bredshift\b|\bsynapse\b"),
    ("SPSS / Stata", r"\bspss\b|\bstata\b"),
    ("Other BI", r"\bmicrostrategy\b|\bcognos\b|\bthoughtspot\b|\bsisense\b|\bdomo\b|\bsuperset\b"),
]
TOOLS = [(label, re.compile(pattern, re.I)) for label, pattern in TOOLS]


def tools_in(text) -> list[str]:
    text = readable(text)
    return [label for label, pattern in TOOLS if pattern.search(text)]


def tool_evidence(text, limit=3, width=150) -> list[dict]:
    """The words around the first mention of each tool, so the reader can see how the posting uses it."""
    text = re.sub(r"\s+", " ", readable(text))
    out = []
    for label, pattern in TOOLS:
        shared = next((o for o in out if pattern.search(o["text"])), None)
        if shared:                      # a sentence such as "Python, SQL and SAS" is quoted once
            shared["tools"].append(label)
            continue
        hit = pattern.search(text)
        if not hit or len(out) >= limit:
            continue
        start = max(0, hit.start() - width // 2)
        end = min(len(text), hit.end() + width // 2)
        if start:
            start = text.find(" ", start, hit.start()) + 1 or start
        if end < len(text):
            end = max(text.rfind(" ", hit.end(), end), hit.end())
        snippet = text[start:end].strip()
        out.append({"tools": [label], "text": ("…" if start else "") + (snippet.rstrip(" .,;:") + "…" if end < len(text) else snippet)})
    return out


# ---------------------------------------------------------------- titles that name only a grade
# "Vice President" or "Senior Manager, Mumbai" says nothing about the job, so it cannot tell two openings apart.
GRADE_WORDS = set("""senior junior lead leader principal expert specialist manager analyst associate assistant deputy officer executive consultant advisor
director vp avp svp evp dvp president head chief managing general group staff team member level grade band role position i ii iii iv v 1 2 3 4 5
of the and for in at to hybrid remote onsite office full time permanent contract india""".split())


def generic_title(normalized, places=()) -> bool:
    """True for a title (already through norm_title) that holds nothing but a grade, and perhaps a place."""
    for place in places:
        normalized = re.sub(rf"\b{re.escape(place)}\b", " ", normalized)
    return not set(normalized.split()) - GRADE_WORDS


# ---------------------------------------------------------------- job function
# Used for the filter and for points. It never removes a job.
FUNCTIONS = [
    ("Software & IT", r"\b(?:software|full[\s-]?stack|back[\s-]?end|front[\s-]?end|java|\.net|devops|sre|site reliability|infrastructure|application (?:development|support)|developer|production support|cyber\w*|security|network|engineer(?:ing)?|technology|architect)\b"),
    ("Data & analytics", r"\b(?:data|analytics?|business intelligence|bi|insights?|(?<!regulatory )(?<!financial )reporting|mis|machine learning|ml|ai|artificial intelligence|decision science|statistic\w*|visuali[sz]ation|dashboards?|forecasting)\b"),
    ("Risk & compliance", r"\b(?:risk|credit|model|compliance|aml|kyc|financial crime|fraud|audit|controls?|regulatory|basel|ifrs|underwriting|collections)\b"),
    ("Finance", r"\b(?:finance|financial|fp&a|accounting|controller|treasury|tax|valuations?|investment|portfolio|equity|research|quant\w*|pricing|trading|markets?)\b"),
    ("Product & strategy", r"\b(?:product|strategy|strategic|transformation|consult\w*|program(?:me)?|project|change|business analyst|growth)\b"),
    ("Operations", r"\b(?:operations?|supply chain|procurement|logistics|service delivery|process|settlements?|collateral)\b"),
    ("Sales & marketing", r"\b(?:sales|marketing|customer|client|relationship|commercial|account)\b"),
    ("People", r"\b(?:hr|human resources|talent|people|compensation|payroll|recruit\w*|benefits)\b"),
]
FUNCTIONS = [(label, re.compile(pattern, re.I)) for label, pattern in FUNCTIONS]


def function_of(title) -> str:
    title = readable(title)
    if re.search(r"\bdata\s+(?:engineer|scien|analy|governance|platform|architect)", title, re.I):
        return "Data & analytics"
    return next((label for label, pattern in FUNCTIONS if pattern.search(title)), "Other")


# ------------------------------------------------------------------ location
CITIES = ("noida|gurgaon|gurugram|delhi|mumbai|bengaluru|bangalore|hyderabad|pune|chennai|kolkata|ahmedabad|"
          "gandhinagar|jaipur|kochi|thiruvananthapuram|coimbatore|chandigarh|mohali|indore|vadodara")
_INDIA = re.compile(r"\bIndia\b", re.I)
_CODE = re.compile(r"(?:^|,\s*)(?:IN|IND)(?:$|\s*[(;,])")  # country code; also Indiana's, hence the check below
_CITY = re.compile(r"\b(?:" + CITIES + r")\b", re.I)
_ABROAD = re.compile(r"\b(?:USA?|United States|Texas|UK|United Kingdom|Pakistan|Canada|Singapore)\b", re.I)


def in_india(location) -> bool:
    location = str(location or "")
    if _INDIA.search(location):
        return True
    return not _ABROAD.search(location) and bool(_CODE.search(location) or _CITY.search(location))


_FOREIGN = re.compile(r"\b(?:abroad|usa?|united states|canada|uk|united kingdom|england|scotland|ireland|germany|france|spain|portugal|italy|netherlands|belgium|switzerland|austria|"
                      r"poland|czech\w*|hungary|romania|bulgaria|sweden|norway|denmark|finland|turkey|israel|uae|dubai|abu dhabi|saudi|qatar|egypt|south africa|nigeria|kenya|china|hong kong|"
                      r"taiwan|japan|korea|singapore|malaysia|philippines|manila|indonesia|thailand|vietnam|australia|new zealand|brazil|mexico|argentina|chile|colombia|costa rica|"
                      r"new york|new jersey|texas|california|florida|illinois|chicago|boston|massachusetts|atlanta|charlotte|dallas|houston|austin|seattle|denver|phoenix|san francisco|"
                      r"los angeles|philadelphia|pennsylvania|ohio|michigan|minnesota|minneapolis|virginia|maryland|london|edinburgh|glasgow|manchester|dublin|paris|berlin|munich|frankfurt|"
                      r"madrid|barcelona|lisbon|milan|rome|amsterdam|brussels|zurich|geneva|warsaw|krakow|prague|budapest|bucharest|toronto|montreal|vancouver|sydney|melbourne|tokyo|"
                      r"shanghai|beijing|shenzhen|seoul|taipei|bangkok|jakarta|sao paulo)\b", re.I)


def abroad(words) -> bool:
    """True when a job address names a place outside India. Only used to decide which pages are worth opening."""
    return not in_india(words) and bool(_FOREIGN.search(str(words or "")))


def work_mode(text) -> str:
    text = str(text or "")
    if re.search(r"\bhybrid\b", text, re.I):
        return "Hybrid"
    if re.search(r"\b(?:fully|100%|work)\s+remote(?:ly)?\b|\bremote\s+(?:role|position|job|work|working|first)\b|\bwork from home\b|\(remote\)", text, re.I):
        return "Remote"
    return ""
