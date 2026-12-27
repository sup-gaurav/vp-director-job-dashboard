"""Employer career sites. Each reader yields plain job rows; rules.py decides what qualifies.

A site that fails, refuses or limits us is recorded as a coverage gap, never as "no vacancies".
robots.txt is respected, requests to one vendor are spaced out, and nothing is read behind a login.
"""
from __future__ import annotations

import ipaddress, json, re, socket, threading, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, quote, urljoin, urlparse
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup

from . import rules
from .common import iso, now_utc, parse_iso, relative_bounds

UA = 'VPDirectorDashboard/2.0 (public job research)'
VENDORS = ('myworkdayjobs.com', 'lever.co', 'greenhouse.io', 'ashbyhq.com', 'oraclecloud.com')
GAPS = {'myworkdayjobs.com': 2.0, 'greenhouse.io': 0.6, 'ashbyhq.com': 0.6, 'lever.co': 0.8}      # seconds between requests to one vendor
RECENT_DAYS = 3          # feeds are read newest first and only this far back
MAX_LIST_PAGES = 100


class Paused(Exception): pass
class RateLimited(Exception): pass


def senior(title): return bool(rules.level_of(title)[0])


def recent(value, now=None):
    """False only when a source date is clearly older than the window. Unknown dates stay in play."""
    stamp = parse_iso(value)
    return stamp is None or stamp >= (now or now_utc()) - timedelta(days=RECENT_DAYS + 1)


class Pace:
    """Shared by every worker: one queue per vendor, so parallel readers never hit a vendor in bursts."""

    def __init__(self):
        self.guard, self.locks, self.last, self.limited, self.robots = threading.Lock(), {}, {}, {}, {}

    def lock(self, family):
        with self.guard:
            return self.locks.setdefault(family, threading.Lock())


class Client:
    def __init__(self, roots, deadline, pace=None, known=None):
        self.hosts = {urlparse(u).hostname for u in roots if u}
        self.deadline, self.pace = deadline, pace or Pace()
        self.known = known or (lambda url: False)       # True when a past scan already read this job page
        self.session = requests.Session()
        self.session.headers['User-Agent'] = UA
        self.requests = 0

    @staticmethod
    def family(host):
        return next((v for v in VENDORS if host == v or host.endswith('.' + v)), host)

    def allowed(self, url):
        p = urlparse(url); host = p.hostname or ''
        if p.scheme != 'https' or p.username or p.password or p.port not in (None, 443): raise ValueError('Unsafe URL')
        if host not in self.hosts and not any(host == v or host.endswith('.' + v) for v in VENDORS): raise ValueError('Host not approved')
        for answer in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM):
            if not ipaddress.ip_address(answer[4][0]).is_global: raise ValueError('Non-public address')
        return host

    def guard(self):
        if time.monotonic() >= self.deadline: raise Paused('Time budget reached')

    def send(self, method, url, **kw):
        """One paced request. Backs off when a site asks us to slow down, then leaves that employer for later."""
        host = urlparse(url).hostname or ''; family = self.family(host)
        for pause in (10, 25, None):
            with self.pace.lock(family):
                if self.pace.limited.get(host, 0) > time.monotonic(): raise RateLimited(host)
                wait = GAPS.get(family, 1.5) - (time.monotonic() - self.pace.last.get(family, -9))
                if wait > 0: time.sleep(wait)
                self.guard(); self.pace.last[family] = time.monotonic(); self.requests += 1
                r = self.session.request(method, url, allow_redirects=False, **kw)
            if r.status_code != 429: return r
            if pause is None: break
            asked = r.headers.get('Retry-After', '')
            pause = min(int(asked), 60) if asked.isdigit() else pause
            if time.monotonic() + pause >= self.deadline: break
            time.sleep(pause)
        self.pace.limited[host] = time.monotonic() + 300
        raise RateLimited(host)

    def request(self, url, payload=None, redirects=0):
        if redirects > 3: raise ValueError('Redirect limit reached')
        self.guard(); host = self.allowed(url); base = 'https://' + host
        if host not in self.pace.robots:
            r = self.send('GET', base + '/robots.txt', timeout=15)
            if r.status_code in (401, 403): raise PermissionError('robots access refused')
            if r.status_code == 200:
                parser = RobotFileParser(); parser.parse(r.text.splitlines()); self.pace.robots[host] = parser
            elif r.status_code == 404: self.pace.robots[host] = None
            else: raise PermissionError('robots policy unavailable')
        parser = self.pace.robots[host]
        if parser and not parser.can_fetch(UA, url): raise PermissionError('robots disallows this path')
        r = self.send('POST' if payload is not None else 'GET', url, json=payload, timeout=25)
        if 300 <= r.status_code < 400:
            if payload is not None: raise ValueError('Unexpected POST redirect')
            url = urljoin(url, r.headers.get('Location', '')); self.allowed(url); return self.request(url, redirects=redirects + 1)
        r.raise_for_status()
        if 'charset' not in r.headers.get('Content-Type', '').lower(): r.encoding = 'utf-8'      # otherwise dashes and accents turn to junk
        return r


def plain(value):return BeautifulSoup(str(value or ''),'html.parser').get_text(' ',strip=True)

def microdata(soup,base,company):
    """schema.org microdata, used by SuccessFactors sites (HSBC, Nomura, ANZ, EY, Deloitte, Capgemini)."""
    def value(name):
        tag=soup.select_one(f'[itemprop="{name}"]')
        return '' if tag is None else (tag.get('content') or tag.get_text(' ',strip=True)).strip()
    if not value('datePosted') or not value('title'):return []
    stamp=value('datePosted')
    # These sites publish a day with a filler time ("Wed Dec 23 02:00:00 UTC 2026"); keep only the day.
    try:stamp=datetime.strptime(re.sub(r' [A-Z]{2,5} (?=\d{4}$)',' ',stamp),'%a %b %d %H:%M:%S %Y').date().isoformat()
    except ValueError:pass
    return [{'title':value('title'),'company':company,'location':', '.join(x for x in [value('addressLocality'),value('addressRegion'),value('addressCountry')] if x),'job_url':base,'description':value('description'),'date_posted':stamp,'requisition_id':'','valid_through':'','availability':'structured_listing_present'}]

def structured(document,base,company):
    soup=BeautifulSoup(document,'html.parser');jobs=[]
    def visit(obj):
        if isinstance(obj,list):
            for v in obj:visit(v)
        elif isinstance(obj,dict):
            types=obj.get('@type',[]);types=[types] if isinstance(types,str) else types
            if 'JobPosting' in types:
                locations=obj.get('jobLocation',[]);locations=[locations] if isinstance(locations,dict) else locations
                addresses=[x.get('address',{}) for x in locations if isinstance(x,dict)]
                location='; '.join(', '.join(str(a[k]).strip(' ,') for k in ['addressLocality','addressRegion','addressCountry'] if a.get(k)) for a in addresses if isinstance(a,dict))
                hiring=obj.get('hiringOrganization') or {};identifier=obj.get('identifier') or {}
                jobs.append({'title':plain(obj.get('title','')),'company':company or (hiring.get('name','') if isinstance(hiring,dict) else ''),'location':location,'job_url':urljoin(base,str(obj.get('url') or base)),'description':plain(obj.get('description','')),'date_posted':obj.get('datePosted',''),'requisition_id':identifier.get('value','') if isinstance(identifier,dict) else str(identifier),'valid_through':obj.get('validThrough',''),'availability':'structured_listing_present'})
            for key in ['@graph','itemListElement','item']:visit(obj.get(key))
    for tag in soup.select('script[type="application/ld+json"]'):
        try:visit(json.loads(tag.string or tag.get_text()))
        except (ValueError,TypeError):pass
    if not jobs:jobs=microdata(soup,base,company)
    return jobs,soup

class Sink:
    def __init__(self,emit):self.emit=emit;self.count=0;self.seen=0
    def append(self,row):self.emit(row);self.count+=1
    def skip(self,title,url,place=''):
        """Count a job that is not read. A title that sounds senior is passed on for the list of near misses."""
        self.seen+=1
        if url and rules.near_miss(title):self.emit({'title':title,'job_url':url,'location':place,'left_out':True})
    def __iter__(self):return iter(())
    def __len__(self):return self.count

def india_facets(facets):
    """Find the filter values that mean "India" in a Workday career site: a country if offered, else its offices."""
    countries,offices={},{}
    def walk(nodes):
        for node in nodes or []:
            for v in node.get('values') or []:
                if 'values' in v:walk([v]);continue
                name,param=str(v.get('descriptor') or ''),node.get('facetParameter')
                if re.fullmatch(r'India|IND',name,re.I):countries.setdefault(param,[]).append(v['id'])
                elif rules.in_india(name) or re.search(r'\bIndia\b',name,re.I):offices.setdefault(param,[]).append(v['id'])
    walk(facets)
    chosen=countries or offices
    return dict([next(iter(chosen.items()))]) if chosen else {}

def workday_age(text):
    """Days since posting from "Posted Today" / "Posted 3 Days Ago"; None when the site does not say."""
    text=str(text or '').lower()
    if 'today' in text or 'just' in text:return 0
    if 'yesterday' in text:return 1
    days=re.search(r'(\d+)\+?\s+day',text)
    return int(days.group(1)) if days else None

def workday(url,company,client,rows,grade_in_description):
    p=urlparse(url);host=p.hostname;parts=p.path.strip('/').split('/')
    index=1 if re.fullmatch(r'[a-z]{2}-[A-Z]{2}',parts[0]) else 0
    if len(parts)!=index+1 or not parts[index]:return None
    site=parts[index];root='https://'+host+'/wday/cxs/'+host.split('.')[0]+'/'+site
    def listing(facets,offset):
        payload=client.request(root+'/jobs',{'appliedFacets':facets,'limit':20,'offset':offset,'searchText':''}).json()
        if not isinstance(payload.get('jobPostings'),list) or not isinstance(payload.get('total'),int):raise ValueError('Unvalidated Workday response')
        return payload
    first=listing({},0);facets=india_facets(first.get('facets'))
    if not facets:
        if any('ocation' in str(f.get('facetParameter')) for f in first.get('facets') or []):return 'exhausted_published_feed'
        return 'india_filter_not_found'
    # Workday reports the real total on the first page only; later pages say 0. Trust page one.
    page=listing(facets,0);total=page['total'];offset=0;stale=0
    for _ in range(MAX_LIST_PAGES):
        postings=page['jobPostings']
        if not postings:return 'exhausted_published_feed' if offset>=total else 'incomplete_workday_response'
        ages=[workday_age(j.get('postedOn')) for j in postings]
        for j,age in zip(postings,ages):
            path=j.get('externalPath','');title=j.get('title','')
            if age is not None and age>RECENT_DAYS or not path:rows.seen+=1;continue
            page_url='https://'+host+'/'+site+path
            if not senior(title) and not grade_in_description:rows.skip(title,page_url);continue
            if client.known(page_url):rows.append({'job_url':page_url,'seen_only':True});continue
            info=client.request(root+path).json().get('jobPostingInfo') or {}
            start=str(info.get('startDate') or '')
            # startDate is the posting day; use it only when it agrees with the "Posted N days ago" label.
            try:agrees=age is not None and abs((datetime.now(timezone.utc).date()-datetime.fromisoformat(start).date()).days-age)<=1
            except ValueError:agrees=False
            country=(info.get('country') or {}).get('descriptor','')
            place=info.get('location') or j.get('locationsText','')
            rows.append({'title':info.get('title') or title,'company':company,'location':place if 'india' in place.lower() else ', '.join(x for x in [place,country or 'India'] if x),'job_url':page_url,'apply_url':info.get('externalUrl') or '','posted_text':j.get('postedOn') or '','description':plain(info.get('jobDescription','')),'date_posted':start if agrees else '','requisition_id':info.get('jobReqId','')})
        offset+=len(postings)
        stale=stale+1 if all(a is not None and a>RECENT_DAYS for a in ages) else 0
        if offset>=total:return 'exhausted_published_feed'
        if stale>=2:return 'recent_postings_complete'
        page=listing(facets,offset)
    return 'safety_limit_reached'

def oracle(url,company,client,rows,grade_in_description):
    p=urlparse(url);match=re.search(r'/sites/([^/]+)',p.path)
    if not match:return None
    site=match.group(1);api='https://'+p.hostname+'/hcmRestApi/resources/latest/'
    place=parse_qs(p.query).get('locationId',[''])[0];place='locationId='+place if place.isdigit() else 'location=India'
    offset=0
    for _ in range(MAX_LIST_PAGES):
        data=client.request(api+f'recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber={site},facetsList=LOCATIONS,limit=25,offset={offset},{place},sortBy=POSTING_DATES_DESC').json()
        result=(data.get('items') or [{}])[0];page=result.get('requisitionList')
        if not isinstance(page,list):raise ValueError('Invalid Oracle schema')
        if not page:return 'exhausted_published_feed'
        for j in page:
            if not recent(j.get('PostedDate')):rows.seen+=1;continue
            number=str(j['Id']);page_url=f'https://{p.hostname}/hcmUI/CandidateExperience/en/sites/{site}/job/{number}'
            if not (senior(j.get('Title')) or grade_in_description):rows.skip(j.get('Title') or '',page_url,j.get('PrimaryLocation') or '');continue
            if client.known(page_url):rows.append({'job_url':page_url,'seen_only':True});continue
            found=client.request(api+f'recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22{quote(number)}%22,siteNumber={site}').json().get('items') or []
            if not found:continue
            d=found[0]
            rows.append({'title':d.get('Title') or j.get('Title',''),'company':company,'location':d.get('PrimaryLocation') or j.get('PrimaryLocation',''),'job_url':page_url,'description':' '.join(plain(d.get(k)) for k in ['ExternalDescriptionStr','ExternalResponsibilitiesStr','ExternalQualificationsStr'] if d.get(k)),'date_posted':d.get('ExternalPostedStartDate') or j.get('PostedDate',''),'requisition_id':number})
        if not any(recent(j.get('PostedDate')) for j in page):return 'recent_postings_complete'
        offset+=len(page)
        if offset>=int(result.get('TotalJobsCount') or 0):return 'exhausted_published_feed'
    return 'safety_limit_reached'

def listed_place(link):
    """The location printed beside a job title on a results page; some sites leave it off the job page itself."""
    for parent in link.parents:
        tag=parent.select_one('.jobLocation')
        if tag:return tag.get_text(' ',strip=True)
        if parent.name in ('tr','li','table','body'):return ''
    return ''

def successfactors(url,company,client,rows,grade_in_description):
    p=urlparse(url);root='https://'+p.hostname+'/search/?q=&locationsearch=India&sortColumn=referencedate&sortDirection=desc&startrow='
    offset=0;seen=set();old=0
    for _ in range(40):
        soup=BeautifulSoup(client.request(root+str(offset)).text,'html.parser');links={}
        for a in soup.select('a.jobTitle-link[href]'):links.setdefault(urljoin(url,a['href']),(a.get_text(' ',strip=True),listed_place(a)))
        fresh={k:v for k,v in links.items() if k not in seen}
        if not fresh:return 'exhausted_published_feed' if seen else 'no_listing_found'
        seen.update(fresh);offset+=len(links)
        for link,(title,place) in fresh.items():
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            if client.known(link):rows.append({'job_url':link,'seen_only':True});continue
            found,_=structured(client.request(link).text,link,company)
            for row in found[:1]:
                row['location']=row['location'] or place;rows.append(row);old=0 if recent(row['date_posted']) else old+1
            if old>=3:return 'recent_postings_complete'
        days=[]
        for tag in soup.select('.jobDate'):
            for form in ('%b %d, %Y','%d %b %Y'):
                try:days.append(datetime.strptime(tag.get_text(' ',strip=True),form).date().isoformat())
                except ValueError:pass
        if days and not any(recent(d) for d in days):return 'recent_postings_complete'
    return 'safety_limit_reached'

COMPLETE=('exhausted_published_feed','recent_postings_complete')

def created(value):
    """Lever gives the creation time in milliseconds. A post cannot be older than its creation, so it is safe evidence."""
    try:return datetime.fromtimestamp(int(value)/1000,timezone.utc).isoformat()
    except (TypeError,ValueError,OSError):return ''

def vendor(url,company,client,emit,grade_in_description=False):
    p=urlparse(url);host=p.hostname or '';parts=p.path.strip('/').split('/');rows=Sink(emit)
    if host in ('jobs.lever.co','jobs.eu.lever.co') and parts[0]:
        root=('https://api.eu.lever.co' if host=='jobs.eu.lever.co' else 'https://api.lever.co')+'/v0/postings/'+quote(parts[0],safe='')
        for offset in range(0,10000,100):
            page=client.request(root+f'?mode=json&skip={offset}&limit=100').json()
            if not isinstance(page,list):raise ValueError('Invalid Lever schema')
            if not page:return rows,'exhausted_published_feed'
            for j in page:
                rows.append({'title':j.get('text',''),'company':company,'location':(j.get('categories') or {}).get('location','')+(', India' if j.get('country')=='IN' else ''),'job_url':j.get('hostedUrl',''),'description':' '.join([j.get('descriptionPlain') or plain(j.get('description')),j.get('additionalPlain') or '']+[plain(x.get('content')) for x in j.get('lists') or []]).strip(),'date_posted':created(j.get('createdAt')),'requisition_id':j.get('id','')})
        return rows,'safety_limit_reached'
    if host in ('boards.greenhouse.io','job-boards.greenhouse.io'):
        token=parse_qs(p.query).get('for',[parts[0]])[0]
        root='https://boards-api.greenhouse.io/v1/boards/'+quote(token,safe='')+'/jobs'
        payload=client.request(root+'?content=true').json()
        if not isinstance(payload.get('jobs'),list):raise ValueError('Invalid Greenhouse schema')
        for j in payload['jobs']:
            desc=plain(j.get('content',''));date=''
            if senior(j.get('title','')) and rules.in_india((j.get('location') or {}).get('name','')):date=j.get('first_published') or client.request(root+'/'+str(j['id'])).json().get('first_published','')
            rows.append({'title':j.get('title',''),'company':company,'location':(j.get('location') or {}).get('name',''),'job_url':j.get('absolute_url',''),'description':desc,'date_posted':date,'requisition_id':j.get('requisition_id','')})
        return rows,'exhausted_published_feed'
    if host=='jobs.ashbyhq.com' and parts[0]:
        payload=client.request('https://api.ashbyhq.com/posting-api/job-board/'+quote(parts[0],safe='')).json()
        if not isinstance(payload.get('jobs'),list):raise ValueError('Invalid Ashby schema')
        for j in payload['jobs']:
            if j.get('isListed') is False:continue
            address=(j.get('address') or {}).get('postalAddress',{})
            rows.append({'title':j.get('title',''),'company':company,'location':j.get('location','')+(', India' if address.get('addressCountry') in ('IN','IND','India') else ''),'job_url':j.get('jobUrl',''),'description':j.get('descriptionPlain') or plain(j.get('descriptionHtml')),'date_posted':j.get('publishedAt','')})
        return rows,'exhausted_published_feed'
    if host.endswith('.myworkdayjobs.com'):adapter=workday
    elif host.endswith('.oraclecloud.com'):adapter=oracle
    elif parse_qs(p.query,keep_blank_values=True).get('locationsearch'):adapter=successfactors
    else:return None,None
    status=adapter(url,company,client,rows,grade_in_description)
    return (None,None) if status is None else (rows,status)

RECOGNIZED = ('jobs.lever.co', 'jobs.eu.lever.co', 'boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.ashbyhq.com')


def read_employer(entry, client, emit):
    """Read one employer: the job feed first, then its own careers page if no feed works. Returns a status record."""
    pending = [u for u in (entry.get('portal_url'), entry.get('careers_url') if entry.get('read_careers') else '') if u]
    seen, issues, count, feed, end = set(), [], 0, False, False
    grade = entry.get('grade_in_description', False)
    while pending and not feed:
        client.guard(); url = pending.pop(0)
        if url in seen: continue
        if len(seen) >= 120: issues.append('page limit reached'); break
        seen.add(url)
        try:
            rows, status = vendor(url, entry['name'], client, emit, grade)
            if rows is not None:
                count += len(rows) + rows.seen; feed = True
                if status not in COMPLETE: issues.append(status.replace('_', ' '))
                continue
            if client.known(url): emit({'job_url': url, 'seen_only': True}); count += 1; continue
            rows, soup = structured(client.request(url).text, url, entry['name'])
            for row in rows: emit(row)
            count += len(rows)
            numbers = re.search(r'Page\s+(\d+)\s+of\s+(\d+)', soup.get_text(' ', strip=True), re.I)
            end = end or bool(numbers and numbers[1] == numbers[2])
            following = soup.select('a[rel="next"],a.paginationItemNext,a.pagination__next,a[aria-label="Next"],a[aria-label="Next page"]')
            pending += [urljoin(url, a['href']) for a in following if a.get('href')]
            for a in soup.select('a[href],iframe[src]'):
                link = urljoin(url, a.get('href') or a.get('src')); lp = urlparse(link); host = lp.hostname or ''
                board = host in RECOGNIZED or host.endswith('.myworkdayjobs.com')
                detail = host == urlparse(url).hostname and re.search(r'/(?:job|job-detail)/|/jobs/\d+', lp.path, re.I) and senior(a.get_text(' ', strip=True))
                if (board or detail) and link not in seen and link not in pending:
                    client.allowed(link); pending.append(link)
            if not rows and not following and len(seen) == 1 and not pending: issues.append('needs its own reader')
        except Paused: raise
        except RateLimited: issues.append('asked us to slow down')
        except PermissionError as exc: issues.append(str(exc))
        except Exception as exc:
            response = getattr(exc, 'response', None)
            issues.append(f'HTTP {response.status_code}' if response is not None else type(exc).__name__)
    if not feed and not end and count: issues.append('may be incomplete')
    issues = list(dict.fromkeys(issues))
    refused = any('slow down' in i for i in issues)
    state = 'ok' if feed and not issues else 'partial' if count else 'throttled' if refused else 'blocked' if any('robots' in i or 'HTTP 40' in i for i in issues) else 'manual' if 'needs its own reader' in issues else 'ok' if feed else 'error'
    return {'state': state, 'returned': count, 'pages': len(seen), 'error': '; '.join(issues)}


# ---------------------------------------------------------------- posting time
def day_bounds(value, seen):
    """A date-only field: the job was posted at some point during that day in India."""
    day = parse_iso(str(value)[:10])
    if not day: return None
    start = day - timedelta(hours=5, minutes=30); end = max(start, min(seen, start + timedelta(hours=24)))
    return start + (end - start) / 2, start, end, 'day'


def posted(row, seen):
    """Best posting-time estimate for a row: (posted, earliest, latest, precision) or None."""
    value = str(row.get('date_posted') or '')
    stamp = parse_iso(value)
    if stamp and stamp <= seen + timedelta(days=1):
        if len(value) > 10 and (stamp.hour or stamp.minute): return stamp, stamp, stamp, 'hour'
        return day_bounds(value, seen)
    bounds = relative_bounds(row.get('posted_text', ''))
    if not bounds: return None
    low, high, precision = bounds
    return seen - timedelta(hours=(low + high) / 2), seen - timedelta(hours=high), seen - timedelta(hours=low), precision


# ---------------------------------------------------------------- all employers
def scan(employers, minutes, known, workers=6, log=print):
    """Read every employer inside the time allowance. Employers sharing a vendor queue up; the rest run side by side.

    Returns (observations, statuses). Employers not reached are reported as "not reached this time".
    """
    employers = [e for e in employers if e.get('portal_url') or e.get('read_careers')]
    deadline, pace = time.monotonic() + minutes * 60, Pace()
    roots = [u for e in employers for u in (e.get('portal_url'), e.get('careers_url') if e.get('read_careers') else '') if u]
    observations, statuses, guard, queues = [], {}, threading.Lock(), {}
    for entry in employers:
        host = urlparse(entry.get('portal_url') or entry['careers_url']).hostname or ''
        family = Client.family(host)
        queues.setdefault(family if family in VENDORS else host, []).append(entry)

    def visit(client, entry):
        seen_at, found = now_utc(), []
        def emit(row): found.append({**row, 'employer_id': entry['id'], 'seen_at': seen_at})
        try:
            status = read_employer(entry, client, emit)
        except Paused:
            status = {'state': 'partial' if found else 'skipped_budget', 'returned': len(found), 'error': 'ran out of time'}
        with guard:
            observations.extend(found)
            statuses[entry['id']] = {'name': entry['name'], 'type': system(entry), **status}
        log(f"   {entry['name'][:32]:32} {status['state']:14} {status.get('returned', 0):5} {status.get('error', '')}", flush=True)
        return status

    def work(queue):
        client = Client(roots, deadline, pace, known)
        again = [e for e in queue if visit(client, e)['state'] == 'throttled']
        for entry in again[:12]:                       # one more try after a rest for sites that asked us to slow down
            host = urlparse(entry.get('portal_url') or entry['careers_url']).hostname
            rest = pace.limited.get(host, 0) - time.monotonic()
            if time.monotonic() + max(0, rest) + 30 > deadline: break
            if rest > 0: time.sleep(rest)
            if visit(client, entry)['state'] == 'throttled': break

    with ThreadPoolExecutor(max_workers=workers) as pool:
        # The longest queue goes first so it has the whole allowance.
        for result in [pool.submit(work, q) for q in sorted(queues.values(), key=len, reverse=True)]: result.result()
    return observations, statuses


def system(entry):
    host = urlparse(entry.get('portal_url') or '').hostname or ''
    if 'locationsearch' in (entry.get('portal_url') or ''): return 'successfactors'
    return next((name for v, name in (('myworkdayjobs.com', 'workday'), ('oraclecloud.com', 'oracle'), ('greenhouse.io', 'greenhouse'), ('lever.co', 'lever'), ('ashbyhq.com', 'ashby')) if host.endswith(v)), 'own_site')
