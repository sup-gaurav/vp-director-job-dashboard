"""Scan LinkedIn, Indeed and employer career sites in order, then publish the VP/Director + tools shortlist."""
import csv, hashlib, io, json, multiprocessing as mp, os, re, sys, tempfile, time
from datetime import datetime, timezone, timedelta
from pathlib import Path
import scanner as engine
import quality
import freshness
from employer_sources import Client, Paused, employer, structured
from scan_recovery import defer_source, mark_deferred, ready as recovery_ready, advance as advance_source, finish as finish_recovery, new_campaign

STATE=Path('data/ordered-state.json');PAGE=25
BUDGET_MINUTES=int(os.getenv('SCAN_BUDGET_MINUTES','150'))
BOARD_MINUTES=int(os.getenv('SCAN_BOARD_MINUTES','30'))   # the most any one job board may use of that budget
MIN_DESCRIPTION=300
RULES=['config/employers.csv','ordered_scan.py','employer_sources.py','quality.py','scanner.py','freshness.py','scan_recovery.py']
STATES={'KA':'Karnataka','MH':'Maharashtra','TN':'Tamil Nadu','TS':'Telangana','TG':'Telangana','HR':'Haryana','UP':'Uttar Pradesh','DL':'Delhi','GJ':'Gujarat','WB':'West Bengal','KL':'Kerala','RJ':'Rajasthan','AP':'Andhra Pradesh','PB':'Punjab','MP':'Madhya Pradesh','OD':'Odisha','CH':'Chandigarh','GA':'Goa'}

CITIES={'Karnataka':{'Bengaluru':'bengaluru|bangalore','Mysuru':'mysuru|mysore'},'Maharashtra':{'Mumbai':'mumbai','Pune':'pune','Nagpur':'nagpur'},'Tamil Nadu':{'Chennai':'chennai','Coimbatore':'coimbatore'},'Telangana':{'Hyderabad':'hyderabad'},'Haryana':{'Gurugram':'gurugram|gurgaon','Faridabad':'faridabad'},'Uttar Pradesh':{'Noida':'noida','Lucknow':'lucknow'},'West Bengal':{'Kolkata':'kolkata'},'Gujarat':{'Ahmedabad':'ahmedabad','Gandhinagar':'gandhinagar|gift city','Vadodara':'vadodara'},'Kerala':{'Kochi':'kochi','Thiruvananthapuram':'thiruvananthapuram|trivandrum'}}

def save(path,data):
    path.parent.mkdir(parents=True,exist_ok=True);temp=path.with_suffix('.tmp');temp.write_text(json.dumps(data,ensure_ascii=False,indent=1),encoding='utf-8');temp.replace(path)

def load(path,default):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default

def read_employers():
    rows=list(csv.DictReader(io.StringIO(Path('config/employers.csv').read_text(encoding='utf-8'))))
    if not rows or len({e['name'] for e in rows})!=len(rows):raise ValueError('Employer names must be present and distinct')
    return rows

def board_worker(source,query,offset,path):
    result={'rows':[],'errors':{},'warnings':{}}
    try:
        from jobspy import scrape_jobs
        frame=scrape_jobs(site_name=[source],search_term=query,location='India',country_indeed='india',hours_old=48,results_wanted=PAGE,offset=offset,fetch_description=False,verbose=1)
        result.update(rows=frame.to_dict('records'),errors=frame.attrs.get('errors',{}),warnings=frame.attrs.get('warnings',{}))
        if source=='linkedin':
            from jobspy.linkedin.constant import max_results
            result['native_cap']=max_results
    except Exception as exc:result['errors']={source:type(exc).__name__}
    Path(path).write_text(json.dumps(result,default=str),encoding='utf-8')

def location(value):
    if isinstance(value,dict):value=', '.join(str(value.get(k,'')) for k in ['city','state','country'] if value.get(k))
    value=engine.clean(value)
    # Indeed abbreviates states ("HR, India"); spell them out so the dashboard's location search works.
    value=re.sub(r'(^|, )([A-Z]{2})(?=, (?:India|IN)\b)',lambda m:m.group(1)+STATES.get(m.group(2),m.group(2)),value)
    return re.sub(r', IN$',', India',value)

def with_city(place,text):
    """Indeed often gives only the state. Add the city when the posting names exactly one city in that state."""
    match=re.fullmatch(r'([A-Z][A-Za-z ]+), (?:India|IN)',place)
    named=[city for city,words in CITIES.get(match.group(1),{}).items() if re.search(r'\b(?:'+words+r')\b',text,re.I)] if match else []
    return named[0]+', '+place if len(named)==1 else place

def consume(state,raw,source,query='',profile=None,previous=None):
    """Judge one job row and keep it if it is senior enough to matter. Returns the stored record, or None."""
    job={k:engine.clean(raw.get(k,'')) for k in ['title','company','job_url','description','date_posted','requisition_id','valid_through']}
    job['location']=with_city(location(raw.get('location','')),quality.readable(job['title']+' '+job['description']));job['site']=source
    url=quality.canonical(job['job_url'])
    if not url or not job['title']:return None
    state['observations']+=1
    assessment=quality.assess(job,profile)
    existing=state['items'].get(url,{})
    if not assessment['gates']['level'] and not existing:return None      # not a VP/Director job: nothing to keep
    stamp=datetime.now(timezone.utc).isoformat()
    events=existing.get('posting_events',[]);queries=existing.get('matched_queries',[])
    if job['date_posted']:
        event={'value':job['date_posted'],'url':url,'source':source}
        if event not in events:events.append(event)
    if query and query not in queries:queries=(queries+[query])[:12]
    if existing.get('description_available') and len(job['description'])<MIN_DESCRIPTION:
        existing.update(last_seen=stamp,posting_events=events,matched_queries=queries);return existing
    readable=len(job['description'])>=MIN_DESCRIPTION
    eligible=all(assessment['gates'].values()) and readable
    if assessment['gates']['level'] and assessment['gates']['india'] and not readable:verdict='tool_unconfirmed'
    else:verdict='eligible' if eligible else 'excluded'
    known=existing or (previous or {}).get(url,{})
    record={k:job[k] for k in ['title','company','location','site','date_posted','requisition_id','valid_through']}
    record.update(assessment,**engine.score(job,assessment),eligibility=verdict,id=known.get('id') or hashlib.sha256(url.encode()).hexdigest()[:24],first_seen=known.get('first_seen',stamp),last_seen=stamp,posting_events=events,matched_queries=queries,description_available=readable,description_excerpt=job['description'][:400],job_url=url,canonical_url=url,availability=raw.get('availability','unverified'))
    state['items'][url]=record
    return record

def fresh_verdict(item,now):
    """The strictest-first freshness answer across every date a source gave for this job."""
    results=[freshness.assess({'date_posted':e['value'],'job_url':e['url']},now) for e in item.get('posting_events',[])]
    for wanted in ('within_48h','boundary_unverified','older_than_48h'):
        for result in results:
            if result['status']==wanted:return result
    return {'status':'date_unverified'}

def same_job(item):
    """Company, title and city reduced to a comparable key, to spot one job listed on two sites."""
    words=lambda v:re.sub(r'[^a-z0-9]+',' ',str(v).lower()).strip()
    company=re.sub(r'\b(?:bank|group|limited|ltd|pvt|private|inc|llc|plc|india|chase|co)\b',' ',words(item['company']))
    return re.sub(r'\s+','',company),words(item['title'])

def wording(item):
    """The opening text without its numbers, since copies of one role differ only by requisition ID."""
    return re.sub(r'[\d\W]+',' ',item['description_excerpt']).strip()

def merge_duplicates(items):
    """One card per role: join copies found on different sites, and stack identical openings listed on one site."""
    groups={}
    for item in items:
        for kept in groups.setdefault(same_job(item),[]):
            if item['site'].split(':')[0] not in {s.split(':')[0] for s in kept['sites']}:
                kept['sites'].append(item['site'])
                if item['site'].startswith('employer') and not kept['site'].startswith('employer'):
                    kept.update(other_url=kept['job_url'],job_url=item['job_url'],site=item['site'])
                else:kept.setdefault('other_url',item['job_url'])
                break
            if item['site']==kept['site'] and item['location'].split(',')[0]==kept['location'].split(',')[0] and wording(item)==wording(kept):
                kept.setdefault('more_openings',[]).append(item['job_url']);break
        else:groups[same_job(item)].append(dict(item,sites=[item['site']]))
    return [item for group in groups.values() for item in group]

def shortlist(state,now):
    """Apply the 48-hour rule and split the results into the shortlist and the tool-unconfirmed leads."""
    counts={};jobs=[];leads=[]
    for item in state['items'].values():
        verdict=fresh_verdict(item,now);kind=item['eligibility']
        counts[(kind,verdict['status'])]=counts.get((kind,verdict['status']),0)+1
        if verdict['status']!='within_48h':continue
        if kind=='eligible':jobs.append(dict(item,freshness=verdict))
        elif kind=='tool_unconfirmed':leads.append(dict(item,freshness=verdict))
    order=lambda j:(-j['match_score'],j['title'])
    jobs=sorted(merge_duplicates(jobs),key=order);taken={same_job(j) for j in jobs}
    checked={same_job(i) for i in state['items'].values() if i['description_available']}
    leads=sorted((l for l in merge_duplicates(leads) if same_job(l) not in taken|checked),key=order)
    return jobs,leads,counts

def publish(state,employers,paused=False):
    now=datetime.now(timezone.utc);jobs,leads,counts=shortlist(state,now)
    board_gaps=sum(c['state'] not in ('empty_terminal_observed','platform_cap') for c in state['board_coverage'].values())
    employer_gaps=sum(c['state']!='exhausted_accessible_listing' for c in state['employer_coverage'].values())
    coverage={'ordered_phases':['linkedin','indeed','employers','description_evidence','publication'],'employers_configured':len(employers),'employer_entries_attempted':len(state['employer_coverage']),'employer_listing_scans_with_gaps':employer_gaps,'board_queries_with_gaps':board_gaps,
        'board_searches':{k:{x:y for x,y in c.items() if x!='seen'} for k,c in state['board_coverage'].items()},'employers':state['employer_coverage'],'coverage_complete':False,'note':'Failed, unsupported and capped sources are coverage gaps, never counted as zero vacancies.'}
    boards={}
    for c in state['board_coverage'].values():
        b=boards.setdefault(c['source'],{'searches':0,'searches_done':0,'results':0});b['searches']+=1;b['searches_done']+=c['state'] in ('empty_terminal_observed','platform_cap','pagination_stalled');b['results']+=c['observations']
    total=lambda kind,*status:sum(n for (k,s),n in counts.items() if k==kind and (not status or s in status))
    status='partial_time_budget_reached' if paused else 'completed_with_deferred_sources' if state.get('deferred_boards') else 'completed_with_coverage_gaps' if board_gaps or employer_gaps else 'completed_attempt_pass'
    report={'last_scan':now.isoformat(),'status':status,'run_id':os.getenv('GITHUB_RUN_ID','local'),'total_scanned':state['observations'],'actionable':len(jobs),'jobs':jobs,'leads':leads,
        'sources':{'boards':boards,'employers':{'configured':len(employers),'attempted':len(state['employer_coverage']),'readable':sum(c['state']=='exhausted_accessible_listing' or c['returned_observations']>0 for c in state['employer_coverage'].values()),'results':sum(c['returned_observations'] for c in state['employer_coverage'].values())}},
        'funnel':{'results_scanned':state['observations'],'vp_director_jobs':len(state['items']),'passed_level_tool_india':total('eligible'),'passed_but_date_too_old':total('eligible','older_than_48h'),'passed_but_date_unclear':total('eligible','boundary_unverified','date_unverified'),'no_tool_named_or_not_india':total('excluded'),'shortlisted':len(jobs),'leads_tool_unconfirmed':len(leads)},
        'freshness_policy':{'policy':'0_to_48_hours_only','evaluated_at':now.isoformat(),'cutoff':(now-timedelta(hours=48)).isoformat()},'campaign_started_at':state.get('started_at'),'deferred_sources':state.get('deferred_boards',{}),
        'note':'A job is shortlisted when it is VP/Director level, names at least one data tool, is in India and was posted within 48 hours. Points only affect the order. Whether a job is still open is not checked.'}
    save(Path('site/jobs.json'),report);save(Path('site/coverage.json'),coverage);save(Path('site/scan-status.json'),{'status':status,'run_id':report['run_id'],'updated_at':now.isoformat(),'jobs_found':len(jobs),'coverage_complete':False})
    Path('site/digest.md').write_text('# VP / Director jobs that name a data tool, posted in the last 48 hours\n\n'+'\n'.join(f"- {j['title']} | {j['company']} | {', '.join(j['tools'])} | {j['job_url']}" for j in jobs[:50])+'\n',encoding='utf-8')
    print(f"PUBLISHED {len(jobs)} shortlisted, {len(leads)} leads with tool unconfirmed; status={status}; coverage gaps={board_gaps+employer_gaps}",flush=True)
    return report

def scan_boards(state,names,deadline,take,checkpoint,client):
    context=mp.get_context('spawn')
    for phase,source in enumerate(['linkedin','indeed']):
        if state['phase']>phase:continue
        queries=engine.queries_for(source,names)
        if not recovery_ready(state,source):
            mark_deferred(state,source,queries);advance_source(state,phase);checkpoint();continue
        source_deferred=False;slice_end=min(deadline,time.monotonic()+BOARD_MINUTES*60)
        print(f'PHASE {source}: {len(queries)} searches',flush=True)
        while state['query_index']<len(queries):
            client.guard()
            if time.monotonic()>=slice_end:
                defer_source(state,source,phase,queries,reason='Time share used; continues here next run',wait=timedelta(0));source_deferred=True;checkpoint();continue
            q=queries[state['query_index']];key=source+':'+str(state['query_index']);coverage=state['board_coverage'].setdefault(key,{'query':q,'source':source,'state':'pending','windows':0,'observations':0,'seen':[]})
            if state['offset']>=2500:coverage['state']='safety_or_source_cap';state['query_index']+=1;state['offset']=0;checkpoint();continue
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
                path=str(Path(tmp)/'page.json');process=context.Process(target=board_worker,args=(source,q,state['offset'],path));process.start();process.join(min(90,max(1,deadline-time.monotonic())))
                if process.is_alive():process.terminate();process.join(3)
                if process.is_alive():process.kill();process.join()
                try:page=json.loads(Path(path).read_text(encoding='utf-8'))
                except (OSError,ValueError):page={'rows':[],'errors':{'worker':'failed_or_timed_out'}}
            coverage['windows']+=1;rows=page['rows'];coverage['observations']+=len(rows)
            for row in rows:take(row,source,q)      # keep what arrived even when the page also reports an error
            if page.get('errors'):
                coverage.update(state='source_error',errors=page['errors']);message=json.dumps(page['errors'])
                if re.search(r'429|rate.limit',message,re.I):
                    defer_source(state,source,phase,queries);source_deferred=True;checkpoint();continue
                if re.search(r'403|401|captcha|access denied',message,re.I):
                    coverage['state']='access_required'
                    for index in range(state['query_index']+1,len(queries)):state['board_coverage'][source+':'+str(index)]={'query':queries[index],'source':source,'state':'not_attempted_source_access_refused','windows':0,'observations':0,'seen':[]}
                    state['query_index']=len(queries)
                else:state['query_index']+=1
                state['offset']=0;checkpoint();continue
            ids={str(j.get('job_url','')) for j in rows};new=ids-set(coverage['seen']);coverage['seen']=sorted(set(coverage['seen'])|ids)
            if not rows:coverage['state']='empty_terminal_observed' if not page.get('warnings') else 'empty_or_throttled_unverified';done=True
            elif not new:coverage['state']='pagination_stalled';done=True
            elif source=='indeed' and len(rows)<PAGE:coverage['state']='empty_terminal_observed';done=True
            else:
                state['offset']+=PAGE;done=bool(page.get('native_cap') and state['offset']>=int(page['native_cap']));coverage['state']='platform_cap' if done else 'paging'
            if done:state['query_index']+=1;state['offset']=0
            checkpoint();print(f"{source} search {min(state['query_index']+1,len(queries))}/{len(queries)} offset={state['offset']} vp_director_jobs={len(state['items'])}",flush=True);time.sleep(2)
        if not source_deferred:
            state.setdefault('deferred_boards',{}).pop(source,None)
            if source not in state.setdefault('completed_boards',[]):state['completed_boards'].append(source)
        advance_source(state,phase);checkpoint()

def scan_employers(state,employers,client,take,checkpoint):
    print(f'PHASE employers: {len(employers)} career sites',flush=True)
    def visit(entry):
        result=state['employer_coverage'][entry['name']]=employer(entry,client,take)
        if any(i.startswith('rate_limited') for i in result['issues']) and entry['name'] not in state['employer_retry']:state['employer_retry'].append(entry['name'])
        print(f"EMPLOYER {entry['name']}: {result['returned_observations']} listings {result['issues'] or 'ok'}",flush=True);checkpoint()
    while state['employer_index']<len(employers):
        client.guard();visit(employers[state['employer_index']]);state['employer_index']+=1;checkpoint()
    # Sites that asked us to slow down get one more try after a rest. Stop early if they still refuse.
    retry=[e for e in employers if e['name'] in state['employer_retry']];refused=0
    if retry and client.limited:
        rest=max(client.limited.values())-time.monotonic()
        if 0<rest<client.deadline-time.monotonic():print(f'Resting {int(rest)}s before retrying {len(retry)} rate-limited sites',flush=True);time.sleep(rest)
    for entry in retry:
        client.guard();visit(entry);limited=any(i.startswith('rate_limited') for i in state['employer_coverage'][entry['name']]['issues'])
        if not limited:state['employer_retry'].remove(entry['name'])
        refused+=limited
        if refused>=4:break

def fill_descriptions(state,client,take,checkpoint):
    """Open the public page of jobs that arrived without a description, where the site's robots rules allow it."""
    print('PHASE descriptions',flush=True);now=datetime.now(timezone.utc)
    for url,item in list(state['items'].items()):
        if item.get('description_available') or item.get('detail_attempted') or item['site']=='linkedin':continue
        if fresh_verdict(item,now)['status']=='older_than_48h':continue
        client.guard()
        try:
            rows,_=structured(client.request(url).text,url,item.get('company',''))
            for row in rows[:1]:take(row,item['site'])
        except Paused:raise
        except Exception as exc:item['detail_error']=type(exc).__name__
        state['items'][url]['detail_attempted']=True
    checkpoint()

def main():
    employers=read_employers();names=[e['name'] for e in employers]
    fingerprint=hashlib.sha256(''.join(Path(p).read_text(encoding='utf-8') for p in RULES).encode()).hexdigest()
    prior=load(STATE,{})
    resume=prior.get('fingerprint')==fingerprint and not prior.get('pass_finished') and prior.get('started_at','')>=(datetime.now(timezone.utc)-timedelta(hours=24)).isoformat()
    state=prior if resume else new_campaign(prior,fingerprint)
    deadline=time.monotonic()+BUDGET_MINUTES*60
    client=Client([e[k] for e in employers for k in ['careers_url','listing_url'] if e.get(k)]+['https://in.indeed.com/'],deadline)
    profile=json.loads(os.getenv('CANDIDATE_PROFILE_JSON') or '{}')
    old=load(Path('site/jobs.json'),{});previous={j['job_url']:j for j in old.get('jobs',[])+old.get('leads',[])}
    checkpoint=lambda:save(STATE,state)
    take=lambda raw,source,query='':consume(state,raw,source,query,profile,previous)
    paused=False
    try:
        scan_boards(state,names,deadline,take,checkpoint,client)
        if state['phase']<3:scan_employers(state,employers,client,take,checkpoint);state['phase']=3;checkpoint()
        if state['phase']<4:fill_descriptions(state,client,take,checkpoint);state['phase']=4
        finish_recovery(state)
    except Paused:
        # Out of time: publish what is already verified and carry on from here next run.
        paused=True;state['paused_at']=datetime.now(timezone.utc).isoformat();print('PAUSED: time budget reached; the next run resumes here',flush=True)
    publish(state,employers,paused);checkpoint()
    return 0
if __name__=='__main__':sys.exit(main())
