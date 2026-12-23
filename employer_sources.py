"""Employer career-site adapters. Each one yields plain job rows; quality.py decides what qualifies."""
import ipaddress, json, re, socket, time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse, urljoin, quote, parse_qs
from urllib.robotparser import RobotFileParser
import requests
from bs4 import BeautifulSoup
import quality

UA='VPDirectorJobDashboard/1.0 (public job research)'
VENDORS=('myworkdayjobs.com','lever.co','greenhouse.io','ashbyhq.com','oraclecloud.com')
RECENT_DAYS=2          # employer feeds are read newest-first and only this far back; the 48-hour rule still decides
MAX_LIST_PAGES=100

class Paused(Exception):pass
class RateLimited(Exception):pass

def senior(title):return bool(quality.level_of(title)[0])

def recent(value,now=None):
    """False only when a source date is clearly older than the window. Unknown dates stay in play."""
    now=now or datetime.now(timezone.utc)
    try:stamp=datetime.fromisoformat(str(value).replace('Z','+00:00'))
    except ValueError:return True
    if stamp.tzinfo is None:stamp=stamp.replace(tzinfo=timezone.utc)
    return stamp>=now-timedelta(days=RECENT_DAYS+1)

class Client:
    def __init__(self,roots,deadline):
        self.hosts={urlparse(u).hostname for u in roots if u};self.deadline=deadline;self.last={};self.robots={};self.limited={};self.session=requests.Session();self.session.headers['User-Agent']=UA
    @staticmethod
    def family(host):
        """Employers on the same vendor share one request queue, so we never hit a vendor in bursts."""
        return next((v for v in VENDORS if host==v or host.endswith('.'+v)),host)
    def allowed(self,url):
        p=urlparse(url);host=p.hostname or ''
        if p.scheme!='https' or p.username or p.password or p.port not in (None,443):raise ValueError('Unsafe URL')
        if host not in self.hosts and not any(host==v or host.endswith('.'+v) for v in VENDORS):raise ValueError('Host not approved')
        for answer in socket.getaddrinfo(host,443,type=socket.SOCK_STREAM):
            if not ipaddress.ip_address(answer[4][0]).is_global:raise ValueError('Non-public address')
        return host
    def guard(self):
        if time.monotonic()>=self.deadline:raise Paused('Runtime budget reached; resume saved state')
    def send(self,method,url,**kw):
        """One paced request. Backs off when a site asks us to slow down, then leaves that employer for later."""
        host=urlparse(url).hostname or '';family=self.family(host)
        if self.limited.get(host,0)>time.monotonic():raise RateLimited(host)
        for pause in (10,25,None):
            wait=1.5-(time.monotonic()-self.last.get(family,-9))
            if wait>0:time.sleep(wait)
            self.guard();self.last[family]=time.monotonic()
            r=self.session.request(method,url,allow_redirects=False,**kw)
            if r.status_code!=429:return r
            if pause is None:break
            asked=r.headers.get('Retry-After','')
            pause=min(int(asked),60) if asked.isdigit() else pause
            if time.monotonic()+pause>=self.deadline:break
            time.sleep(pause)
        self.limited[host]=time.monotonic()+300
        raise RateLimited(host)
    def request(self,url,payload=None,redirects=0):
        if redirects>3:raise ValueError('Redirect limit reached')
        self.guard();host=self.allowed(url);base='https://'+host
        if host not in self.robots:
            r=self.send('GET',base+'/robots.txt',timeout=15)
            if r.status_code in (401,403):raise PermissionError('robots access refused')
            if r.status_code==200:
                parser=RobotFileParser();parser.parse(r.text.splitlines());self.robots[host]=parser
            elif r.status_code==404:self.robots[host]=None
            else:raise PermissionError('robots policy unavailable')
        parser=self.robots[host]
        if parser and not parser.can_fetch(UA,url):raise PermissionError('robots disallows this path')
        r=self.send('POST' if payload is not None else 'GET',url,json=payload,timeout=25)
        if 300<=r.status_code<400:
            if payload is not None:raise ValueError('Unexpected POST redirect')
            url=urljoin(url,r.headers.get('Location',''));self.allowed(url);return self.request(url,redirects=redirects+1)
        r.raise_for_status()
        if 'charset' not in r.headers.get('Content-Type','').lower():r.encoding='utf-8'      # otherwise dashes and accents turn to junk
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
                elif quality.in_india(name) or re.search(r'\bIndia\b',name,re.I):offices.setdefault(param,[]).append(v['id'])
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
            if not senior(title) and not grade_in_description:rows.seen+=1;continue
            info=client.request(root+path).json().get('jobPostingInfo') or {}
            start=str(info.get('startDate') or '')
            # startDate is the posting day; use it only when it agrees with the "Posted N days ago" label.
            try:agrees=age is not None and abs((datetime.now(timezone.utc).date()-datetime.fromisoformat(start).date()).days-age)<=1
            except ValueError:agrees=False
            country=(info.get('country') or {}).get('descriptor','')
            place=info.get('location') or j.get('locationsText','')
            rows.append({'title':info.get('title') or title,'company':company,'location':place if 'india' in place.lower() else ', '.join(x for x in [place,country or 'India'] if x),'job_url':info.get('externalUrl') or 'https://'+host+'/'+site+path,'description':plain(info.get('jobDescription','')),'date_posted':start if agrees else '','requisition_id':info.get('jobReqId','')})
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
            if not recent(j.get('PostedDate')) or not (senior(j.get('Title')) or grade_in_description):rows.seen+=1;continue
            number=str(j['Id']);found=client.request(api+f'recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22{quote(number)}%22,siteNumber={site}').json().get('items') or []
            if not found:continue
            d=found[0]
            rows.append({'title':d.get('Title') or j.get('Title',''),'company':company,'location':d.get('PrimaryLocation') or j.get('PrimaryLocation',''),'job_url':f'https://{p.hostname}/hcmUI/CandidateExperience/en/sites/{site}/job/{number}','description':' '.join(plain(d.get(k)) for k in ['ExternalDescriptionStr','ExternalResponsibilitiesStr','ExternalQualificationsStr'] if d.get(k)),'date_posted':d.get('ExternalPostedStartDate') or j.get('PostedDate',''),'requisition_id':number})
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
            if not (senior(title) or grade_in_description):rows.seen+=1;continue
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
            if senior(j.get('title','')):date=j.get('first_published') or client.request(root+'/'+str(j['id'])).json().get('first_published','')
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

def employer(entry,client,consume):
    # Read the job feed first; the marketing page is only a fallback when no feed works.
    pending=[u for u in [entry.get('listing_url',''),entry['careers_url']] if u];seen=set();issues=[];count=0;feed=False;explicit_end=False
    while pending and not feed:
        client.guard();url=pending.pop(0)
        if url in seen:continue
        if len(seen)>=150:issues.append('safety_limit_reached');break
        seen.add(url)
        try:
            rows,status=vendor(url,entry['name'],client,lambda row:consume(row,'employer:'+entry['name']),entry.get('grade_in_description')=='yes')
            if rows is not None:
                for row in rows:consume(row,'employer:'+entry['name'])
                count+=len(rows)+rows.seen;feed=True
                if status not in COMPLETE:issues.append(status)
                continue
            response=client.request(url);rows,soup=structured(response.text,url,entry['name'])
            for row in rows:consume(row,'employer:'+entry['name'])
            count+=len(rows)
            page_text=soup.get_text(' ',strip=True);numbers=re.search(r'Page\s+(\d+)\s+of\s+(\d+)',page_text,re.I)
            if numbers and numbers.group(1)==numbers.group(2):explicit_end=True
            next_links=soup.select('a[rel="next"],a.paginationItemNext,a.pagination__next,a[aria-label="Next"],a[aria-label="Next page"]')
            for a in next_links:
                if a.get('href'):pending.append(urljoin(url,a['href']))
            for a in soup.select('a[href],iframe[src]'):
                link=urljoin(url,a.get('href') or a.get('src'));lp=urlparse(link);lh=lp.hostname or ''
                recognized=lh in ('jobs.lever.co','jobs.eu.lever.co','boards.greenhouse.io','job-boards.greenhouse.io','jobs.ashbyhq.com') or lh.endswith('.myworkdayjobs.com')
                label=a.get_text(' ',strip=True)
                detail=lh==urlparse(url).hostname and re.search(r'/(?:job|job-detail)/|/jobs/\d+',lp.path,re.I) and senior(label)
                if recognized or detail:
                    client.allowed(link)
                    if link not in seen and link not in pending:pending.append(link)
            if not rows and not next_links and len(seen)==1 and not pending:issues.append('requires_source_specific_adapter')
        except Paused:raise
        except RateLimited as exc:issues.append('rate_limited:'+str(exc))      # skip this page, keep reading the employer's others
        except Exception as exc:issues.append(type(exc).__name__+(':'+str(exc.response.status_code) if getattr(exc,'response',None) is not None else ''))
    if not feed and not explicit_end:issues.append('pagination_not_verified')
    return {'state':'completed_with_gaps' if issues else 'exhausted_accessible_listing','urls_inspected':len(seen),'returned_observations':count,'issues':sorted(set(issues)),'note':'HTML discovery uses structured JobPosting data and observed links; unhandled dynamic portals are coverage gaps, not zero vacancies'}
