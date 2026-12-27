"""Employer career sites. Each reader yields plain job rows; rules.py decides what qualifies.

A site that fails, refuses or limits us is recorded as a coverage gap, never as "no vacancies".
robots.txt is respected, requests to one vendor are spaced out, and nothing is read behind a login.
"""
from __future__ import annotations

import html, ipaddress, json, re, socket, threading, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, quote, unquote, urlencode, urljoin, urlparse
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup

from . import rules
from .common import iso, now_utc, parse_iso, relative_bounds

UA = 'VPDirectorDashboard/2.0 (public job research)'
VENDORS = ('myworkdayjobs.com', 'lever.co', 'greenhouse.io', 'ashbyhq.com', 'oraclecloud.com', 'smartrecruiters.com', 'peoplestrong.com', 'beesite.de')
GAPS = {'myworkdayjobs.com': 2.0, 'greenhouse.io': 0.6, 'ashbyhq.com': 0.6, 'lever.co': 0.8}      # seconds between requests to one vendor
RECENT_DAYS = 3          # feeds are read newest first and only this far back
MAX_LIST_PAGES = 100
MAX_NEW_PAGES = 150      # job pages opened per employer and scan; a longer backlog is finished by the next scans
# Published for anyone to read (developers.ashbyhq.com, "Job Postings API"). This host answers 401 to every address it does not
# know, robots.txt included, so that answer says nothing about what may be read.
OPEN_APIS = ('api.ashbyhq.com',)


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
        self.refusals = {}          # vendor -> employers in a row that were told to slow down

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
        self.date_order = ''       # "dmy" or "mdy" for sites that write 10/12/2026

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
            if r.status_code != 429:
                self.pace.refusals[family] = 0
                return r
            # Once a vendor has turned several employers away, waiting and asking again only adds to its load.
            if pause is None or self.pace.refusals.get(family, 0) >= 3: break
            asked = r.headers.get('Retry-After', '')
            pause = min(int(asked), 60) if asked.isdigit() else pause
            if time.monotonic() + pause >= self.deadline: break
            time.sleep(pause)
        self.pace.limited[host] = time.monotonic() + 300
        self.pace.refusals[family] = self.pace.refusals.get(family, 0) + 1
        raise RateLimited(host)

    def request(self, url, payload=None, redirects=0):
        if redirects > 3: raise ValueError('Redirect limit reached')
        self.guard(); host = self.allowed(url); base = 'https://' + host
        if host not in self.pace.robots:
            r = self.send('GET', base + '/robots.txt', timeout=15)
            for _ in range(4):                      # RFC 9309: follow redirects to the robots file
                if not 300 <= r.status_code < 400: break
                moved = urljoin(r.url or base, r.headers.get('Location', '')); self.allowed(moved); r = self.send('GET', moved, timeout=15)
            if host in OPEN_APIS: self.pace.robots[host] = None
            elif r.status_code in (401, 403): raise PermissionError('robots access refused')
            elif r.status_code == 200:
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
    return [{'title':value('title'),'company':company,'location':', '.join(x for x in [value('addressLocality') or value('streetAddress'),value('addressRegion'),value('addressCountry')] if x),'job_url':base,'description':value('description'),'date_posted':stamp,'requisition_id':'','valid_through':'','availability':'structured_listing_present'}]

def structured(document,base,company):
    soup=BeautifulSoup(document,'html.parser');jobs=[]
    def visit(obj):
        if isinstance(obj,list):
            for v in obj:visit(v)
        elif isinstance(obj,dict):
            types=obj.get('@type',[]);types=[types] if isinstance(types,str) else types
            if 'JobPosting' in types:
                locations=obj.get('jobLocation',[]);locations=[locations] if isinstance(locations,dict) else locations
                addresses=[a for x in locations if isinstance(x,dict) for a in (x.get('address') if isinstance(x.get('address'),list) else [x.get('address',{})])]
                location='; '.join(', '.join(str(a[k].get('name','') if isinstance(a[k],dict) else a[k]).strip(' ,') for k in ['addressLocality','addressRegion','addressCountry'] if a.get(k)) for a in addresses if isinstance(a,dict))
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

def day_from(text,order):
    """"24/12/2026" or "12/24/26" as a date. Which number is the day differs by site, so employers.json says it."""
    m=re.fullmatch(r'(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})',str(text or '').strip())
    if not m or not order:return ''
    day,month=(m[1],m[2]) if order=='dmy' else (m[2],m[1])
    try:return datetime(int(m[3])%100+2000,int(month),int(day)).date().isoformat()
    except ValueError:return ''

def from_page(soup,order):
    """Title, place and date of a job page without structured data, from its heading and its "Location:" and "Posted:" labels."""
    title=soup.select_one('[itemprop="title"]') or soup.select_one('h1');text=soup.get_text(' | ',strip=True)
    place=re.search(r'\|\s*(?:Job )?Location:?\s*\|\s*:?\s*(?!All\b)([^|]{3,120})',text) or re.search(r'\|\s*City:\s*\|\s*([^|]{3,60}(?:\|\s*State/Province:\s*\|[^|]{2,60})?)',text)
    date=re.search(r'(?:Posting Start Date|Date Posted|Posted On|Posted):?\s*\|?\s*(\d{1,2}/\d{1,2}/\d{2,4})',text)
    return {'title':title.get_text(' ',strip=True) if title else '','location':re.sub(r'\s*\|\s*(?:State/Province:)?[\s|]*',', ',place[1]).strip(' ,') if place else '','date_posted':day_from(date[1],order) if date else ''}

def read_page(link,company,client,rows,**known_facts):
    """Open one job page and pass it on. Facts from the results page fill what the job page leaves out."""
    if client.known(link):rows.append({'job_url':link,'seen_only':True});return None
    found,soup=structured(client.request(link).text,link,company)
    row=found[0] if found else {'title':'','company':company,'location':'','description':'','date_posted':'','requisition_id':''}
    row['date_posted']=day_from(row['date_posted'],client.date_order) or row['date_posted']
    if not (row['title'] and row['location'] and row['date_posted']):
        for key,value in from_page(soup,client.date_order).items():row[key]=row[key] or value
    row['job_url']=link
    if len(row['description'])<200:
        body=soup.select_one('[itemprop="description"],.job-description,.jobdescription,.article--details,.article__content,.job-details,main') or soup.body
        if body:row['description']=body.get_text(' ',strip=True)
    for key,value in known_facts.items():
        if value and (key in ('title','date_posted') or not row.get(key)):row[key]=value
    if not row['title']:return None
    rows.append(row);return row

def phenom_data(document,key):
    """Phenom sites print their search results and job details as JSON inside the page."""
    start=re.search(r'phApp\.ddo\s*=\s*',document)
    if not start:raise ValueError('Invalid Phenom page')
    return (json.JSONDecoder().raw_decode(document,start.end())[0].get(key) or {})

def phenom(url,company,client,rows,grade_in_description):
    base=url.rstrip('/');offset=0
    for _ in range(MAX_LIST_PAGES):
        found=phenom_data(client.request(base+'/search-results?'+urlencode({'qcountry':'India','sortBy':'Most recent','from':offset})).text,'eagerLoadRefineSearch')
        page=(found.get('data') or {}).get('jobs') or []
        if not page:return 'exhausted_published_feed' if offset or found.get('status')==200 else 'invalid_phenom_response'
        for j in page:
            title=plain(j.get('title'));link=f"{base}/job/{j.get('jobSeqNo')}";place=j.get('cityStateCountry') or ', '.join(x for x in [j.get('city'),j.get('country')] if x)
            if not j.get('jobSeqNo') or not re.search('india',str(j.get('country')),re.I) or not recent(j.get('postedDate')):rows.seen+=1;continue
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            if client.known(link):rows.append({'job_url':link,'seen_only':True});continue
            detail=((phenom_data(client.request(link).text,'jobDetail').get('data') or {}).get('job') or {})
            rows.append({'title':title,'company':company,'location':place,'job_url':link,'apply_url':(j.get('applyUrl') or '') if str(j.get('applyUrl')).startswith('https://') else '','description':plain(detail.get('description') or j.get('descriptionTeaser')),'date_posted':j.get('postedDate') or '','requisition_id':str(j.get('jobId') or '')})
        if not any(recent(j.get('postedDate')) for j in page):return 'recent_postings_complete'
        offset+=len(page)
        if offset>=int(found.get('totalHits') or 0):return 'exhausted_published_feed'
    return 'safety_limit_reached'

JOB_PATH=re.compile(r'/(?:job|jobs|job-details?|jobdetails?|vacanc(?:y|ies)|positions?)/.*[a-z]{2,}-[a-z]|/[a-z]+-[^/]+/job/\w+$',re.I)

def slug_words(link):
    """The place and the title as far as a job address tells them. The place may be the whole address when it is not marked."""
    marked=re.search(r'/job/([^/]+)/([^/]+)(?:/\d+){1,2}/?$',urlparse(link).path)      # /job/city/title/company/number
    if marked:
        city,title=(re.sub(r'[-_+\s]+',' ',unquote(x)) for x in marked.groups())
        return ('India, '+city if rules.in_india(city) else 'abroad'),title
    path=re.sub(r'^/(?:[a-z]{2}(?:-[a-z]{2})?|[a-z]+-en)/','/',urlparse(link).path)      # "/india-en/" is a language, not a place
    parts=[re.sub(r'[-_+\s]+',' ',unquote(unquote(html.unescape(x)))).strip() for x in path.split('/')]
    parts=[x for x in parts if re.search('[A-Za-z]{2}',x)]
    return ', '.join(parts),max(parts,key=len,default='')

def sitemap(url,company,client,rows,grade_in_description):
    """Sites that list every open job in their sitemap, the file made for automated readers. Titles come from the job address."""
    pending,read,jobs=[url],set(),{};host=urlparse(url).hostname;dates=set()
    while pending and len(read)<25:
        page=pending.pop(0)
        if page in read:continue
        read.add(page);text=client.request(page).text
        entries=[(html.unescape(m[1].strip()),(re.search(r'<lastmod>\s*(.*?)\s*</lastmod>',m[0],re.S) or ['',''])[1]) for m in re.finditer(r'<loc>\s*(?:<!\[CDATA\[)?\s*(.*?)\s*(?:\]\]>)?\s*</loc>(?:(?!<loc>).)*',text,re.S)]
        if '<sitemapindex' in text:
            children=[x for x,_ in entries if not x.endswith('.gz')];pending+=[x for x in children if re.search('job',x,re.I)] or children
            continue
        for link,changed in entries:
            p=urlparse(link)
            if JOB_PATH.search(p.path):jobs[f'https://{host}{p.path}']=changed;dates.add(changed)      # one site lists its test server here
    if not jobs:return 'no_listing_found'
    # Sites in several languages list each job once per language ("/en/jobs/...", "/fr-ca/jobs/..."). Read one of them.
    tongue=lambda x:(re.match(r'https://[^/]+/([a-z]{2}(?:-[a-z]{2})?|[a-z]+-en)/',x) or ['',''])[1]  # noqa: E731
    tongues={tongue(x) for x in jobs}
    if len(tongues)>1:
        best=min(tongues,key=lambda x:(x!='en',not x.endswith('-en') and not x.startswith('en-'),x!='',x));jobs={k:v for k,v in jobs.items() if tongue(k)==best}
    fresh=failed=0;backlog=False
    for link,changed in sorted(jobs.items(),key=lambda x:x[1],reverse=True):
        words,title=slug_words(link);here=rules.in_india(words)
        if not here and rules.abroad(words):rows.seen+=1;continue
        if not (senior(title) or grade_in_description and here):
            if here:rows.skip(title,link,'India')
            else:rows.seen+=1
            continue
        if not client.known(link):
            if fresh>=MAX_NEW_PAGES:backlog=True;rows.seen+=1;continue
            fresh+=1
        try:read_page(link,company,client,rows,location=', '.join(dict.fromkeys([m.title() for m in re.findall(r'\b(?:'+rules.CITIES+r')\b',words,re.I)]+['India'])) if here else 'Not stated')
        except (requests.RequestException,ValueError) as exc:
            rows.seen+=1;code=getattr(getattr(exc,'response',None),'status_code',0)
            if code in (404,410):continue              # closed since the sitemap was written
            failed+=1                                  # one broken page must not hide the jobs after it
            if code in (401,403) or failed>5:raise
    return f'{failed} job pages failed' if failed else 'backlog_continues_next_scan' if backlog else 'exhausted_published_feed'

def avature(url,company,client,rows,grade_in_description):
    """portal_url is the site's own results page for India."""
    page=url;seen=set()
    for _ in range(60):
        soup=BeautifulSoup(client.request(page).text,'html.parser');new=0
        for card in soup.select('.article--result'):
            a=card.select_one('a[href*="JobDetail"]')
            if not a:continue
            link=urljoin(url,a['href'])
            if link in seen:continue
            seen.add(link);new+=1;title=a.get_text(' ',strip=True);text=card.get_text(' | ',strip=True)
            if not rules.in_india(text.replace(title,'')) :rows.seen+=1;continue
            place=next((x.strip() for x in text.replace(title,'').split('|') if rules.in_india(x)),'India')[:120]
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            read_page(link,company,client,rows,title=title,location=place)
        offset=lambda x:int((re.search(r'Offset=(\d+)',x) or [0,0])[1])  # noqa: E731
        following=sorted({urljoin(url,a['href']) for a in soup.select('a[href*="Offset="]') if offset(a['href'])>offset(page)},key=offset)
        if not new or not following:return 'exhausted_published_feed' if seen else 'no_listing_found'
        page=following[0]
    return 'safety_limit_reached'

def smartrecruiters(url,company,client,rows,grade_in_description):
    """The public job search at jobs.smartrecruiters.com, limited to one company, newest first."""
    name=parse_qs(urlparse(url).query)['company'][0];offset=0
    for _ in range(50):
        data=client.request('https://jobs.smartrecruiters.com/sr-jobs/search?'+urlencode({'company':name,'limit':100,'offset':offset})).json();page=data.get('content')
        if not isinstance(page,list):raise ValueError('Invalid SmartRecruiters schema')
        if not page:return 'exhausted_published_feed' if offset else 'no_listing_found'
        for j in page:
            title,link,place=j.get('name') or '',(j.get('applyUrl') or '').split('?')[0],j.get('shortLocation') or ''
            if (j.get('location') or {}).get('country')!='in' or not recent(j.get('releasedDate')) or not link:rows.seen+=1;continue
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            read_page(link,company,client,rows,title=title,location=place,date_posted=j.get('releasedDate'))
        if not any(recent(j.get('releasedDate')) for j in page):return 'recent_postings_complete'
        offset+=len(page)
        if offset>=int(data.get('totalFound') or 0):return 'exhausted_published_feed'
    return 'safety_limit_reached'

def deutsche(url,company,client,rows,grade_in_description):
    """Deutsche Bank's own search service, as its careers page uses it. 81 is its code for India."""
    root='https://api-deutschebank.beesite.de';offset=1
    for _ in range(20):
        query={'LanguageCode':'en','SearchParameters':{'FirstItem':offset,'CountItem':100,'MatchedObjectDescriptor':['PositionID','PositionTitle','PositionLocation.CountryName','PositionLocation.CityName','PublicationStartDate'],'Sort':[{'Criterion':'PublicationStartDate','Direction':'DESC'}]},'SearchCriteria':[{'CriterionName':'PositionLocation.Country','CriterionValue':['81']}]}
        result=client.request(root+'/search/?data='+quote(json.dumps(query))).json().get('SearchResult') or {};page=result.get('SearchResultItems')
        if not isinstance(page,list):raise ValueError('Invalid Deutsche Bank schema')
        dates=[]
        for item in page:
            j=item.get('MatchedObjectDescriptor') or {};number,title,day=str(j.get('PositionID') or ''),j.get('PositionTitle') or '',j.get('PublicationStartDate') or ''
            place=', '.join(dict.fromkeys(x.get('CityName') or '' for x in j.get('PositionLocation') or []))+', India';link='https://careers.db.com/professionals/search-roles/?job='+number+'#/professional/job/'+number;dates.append(day)
            if not number or not recent(day):rows.seen+=1;continue
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            if client.known(link):rows.append({'job_url':link,'seen_only':True});continue
            rows.append({'title':title,'company':company,'location':place,'job_url':link,'description':plain(client.request(f'{root}/jobhtml/{number}.json').json().get('html')),'date_posted':day,'requisition_id':number})
        if not page or not any(recent(d) for d in dates):return 'recent_postings_complete'
        offset+=len(page)
        if offset>int(result.get('SearchResultCountAll') or 0):return 'exhausted_published_feed'
    return 'safety_limit_reached'

def peoplestrong(url,company,client,rows,grade_in_description):
    """Job list of the PeopleStrong candidate sites used by Indian banks and lenders, newest first."""
    root='https://'+urlparse(url).hostname;offset=0;unit=parse_qs(urlparse(url).query).get('unit',[''])[0]      # one site can serve a whole group
    for _ in range(MAX_LIST_PAGES):
        data=client.request(f'{root}/api/cp/rest/altone/cp/jobs/v1?offset={offset}&limit=45').json();page=data.get('response')
        if not isinstance(page,list):raise ValueError('Invalid PeopleStrong schema')
        if not page:return 'exhausted_published_feed'
        for j in page:
            title,link,day=j.get('jobTitle') or '',j.get('jobDetailUrl') or '',j.get('jobPostedDate') or ''
            place=', '.join(x for x in reversed((j.get('locationHierarchyComplete') or '').split('>')) if re.search('[A-Za-z]{3}',x));place=place if rules.in_india(place) else place+', India'
            if not link or not recent(day) or unit not in (j.get('organizationUnitComplete') or ''):rows.seen+=1;continue
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            if client.known(link):rows.append({'job_url':link,'seen_only':True});continue
            detail=client.request(f"{root}/api/cp/rest/altone/cp/job/{link.rsplit('/',1)[1]}/v2?part=basic,descriprion&isReqId=false").json().get('response') or {}      # the service spells it this way
            rows.append({'title':title,'company':company,'location':place[:160],'job_url':link,'description':plain(detail.get('jobDescription')),'date_posted':day,'requisition_id':j.get('jobCode') or ''})
        if not any(recent(j.get('jobPostedDate')) for j in page):return 'recent_postings_complete'
        offset+=len(page)
        if offset>=int(data.get('totalRecords') or 0):return 'exhausted_published_feed'
    return 'safety_limit_reached'

def amazon(url,company,client,rows,grade_in_description):
    offset=0
    for _ in range(MAX_LIST_PAGES):
        data=client.request('https://www.amazon.jobs/en/search.json?'+urlencode({'normalized_country_code[]':'IND','sort':'recent','result_limit':100,'offset':offset})).json();page=data.get('jobs')
        if not isinstance(page,list):raise ValueError('Invalid Amazon schema')
        if not page:return 'exhausted_published_feed'
        days=[]
        for j in page:
            try:day=datetime.strptime(re.sub(r'\s+',' ',j.get('posted_date') or ''),'%B %d, %Y').date().isoformat()
            except ValueError:day=''
            days.append(day);link=urljoin(url,j.get('job_path') or '');title=j.get('title') or '';place=j.get('normalized_location') or ''
            if not recent(day):rows.seen+=1;continue
            if not (senior(title) or grade_in_description):rows.skip(title,link,place);continue
            rows.append({'title':title,'company':company,'location':place,'job_url':link,'description':' '.join(plain(j.get(k)) for k in ('description','basic_qualifications','preferred_qualifications')),'date_posted':day,'requisition_id':str(j.get('id_icims') or '')})
        if not any(recent(d) for d in days):return 'recent_postings_complete'
        offset+=len(page)
        if offset>=int(data.get('hits') or 0):return 'exhausted_published_feed'
    return 'safety_limit_reached'

COMPLETE=('exhausted_published_feed','recent_postings_complete')
READERS={'phenom':phenom,'sitemap':sitemap,'avature':avature,'smartrecruiters':smartrecruiters,'peoplestrong':peoplestrong,'deutsche':deutsche,'amazon':amazon}      # chosen by "portal_type" in employers.json

def created(value):
    """Lever gives the creation time in milliseconds. A post cannot be older than its creation, so it is safe evidence."""
    try:return datetime.fromtimestamp(int(value)/1000,timezone.utc).isoformat()
    except (TypeError,ValueError,OSError):return ''

def vendor(url,company,client,emit,grade_in_description=False,kind=''):
    p=urlparse(url);host=p.hostname or '';parts=p.path.strip('/').split('/');rows=Sink(emit)
    if kind in READERS:return rows,READERS[kind](url,company,client,rows,grade_in_description)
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
    grade = entry.get('grade_in_description', False); client.date_order = entry.get('date_order', '')
    while pending and not feed:
        client.guard(); url = pending.pop(0)
        if url in seen: continue
        if len(seen) >= 120: issues.append('page limit reached'); break
        seen.add(url)
        try:
            rows, status = vendor(url, entry['name'], client, emit, grade, entry.get('portal_type', '') if url == entry.get('portal_url') else '')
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
    state = 'ok' if feed and not issues else 'partial' if count else 'throttled' if refused else 'blocked' if any('robots' in i or 'HTTP 40' in i for i in issues) else 'manual' if 'needs its own reader' in issues else 'error'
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
def scan(employers, minutes, known, workers=8, log=print, last_read=None):
    """Read every employer inside the time allowance. Employers sharing a vendor queue up; the rest run side by side.

    `last_read` says when each employer last answered. Employers of one vendor take turns, longest unread first, because a
    vendor that limits us answers only a few of them per scan. Returns (observations, statuses).
    """
    employers = [e for e in employers if e.get('portal_url') or e.get('read_careers')]
    deadline, pace = time.monotonic() + minutes * 60, Pace()
    roots = [u for e in employers for u in (e.get('portal_url'), e.get('careers_url') if e.get('read_careers') else '') if u]
    observations, statuses, guard, queues = [], {}, threading.Lock(), {}
    for entry in employers:
        host = urlparse(entry.get('portal_url') or entry['careers_url']).hostname or ''
        family = Client.family(host)
        queues.setdefault(family if family in VENDORS else host, []).append(entry)
    for queue in queues.values(): queue.sort(key=lambda e: (last_read or {}).get(e['id'], ''))

    def visit(client, entry):
        seen_at, found = now_utc(), []
        def emit(row):
            title = row.get('title') or ''                  # two employers can share one site
            if title and (entry.get('title_has', '') not in title or entry.get('title_lacks') and entry['title_lacks'] in title): return
            found.append({**row, 'employer_id': entry['id'], 'seen_at': seen_at})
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
    if entry.get('portal_type'): return entry['portal_type']
    host = urlparse(entry.get('portal_url') or '').hostname or ''
    if 'locationsearch' in (entry.get('portal_url') or ''): return 'successfactors'
    return next((name for v, name in (('myworkdayjobs.com', 'workday'), ('oraclecloud.com', 'oracle'), ('greenhouse.io', 'greenhouse'), ('lever.co', 'lever'), ('ashbyhq.com', 'ashby')) if host.endswith(v)), 'own_site')
