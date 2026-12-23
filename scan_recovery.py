"""What happens when a job board asks us to slow down: remember the place, move on, come back next run."""
from datetime import datetime, timezone, timedelta

def defer_source(state,source,phase,queries,now=None,reason='HTTP 429; source deferred without blocking other sources',wait=timedelta(hours=1)):
    now=now or datetime.now(timezone.utc)
    record={'phase':phase,'query_index':state['query_index'],'offset':state['offset'],'retry_not_before':(now+wait).isoformat(),'reason':reason}
    state.setdefault('deferred_boards',{})[source]=record
    mark_deferred(state,source,queries)
    state['query_index']=len(queries);state['offset']=0
    print('DEFERRED '+source+' until '+record['retry_not_before']+' ('+reason+'); continuing independent sources',flush=True)

def mark_deferred(state,source,queries):
    record=state.get('deferred_boards',{}).get(source)
    if not record:return
    for index in range(record['query_index'],len(queries)):
        key=source+':'+str(index)
        coverage=state.setdefault('board_coverage',{}).setdefault(key,{'query':queries[index],'source':source,'windows':0,'observations':0,'seen':[]})
        coverage.update(state='deferred_rate_limit',retry_not_before=record['retry_not_before'])

def ready(state,source,now=None):
    record=state.get('deferred_boards',{}).get(source)
    if record:
        now=now or datetime.now(timezone.utc)
        return datetime.fromisoformat(record['retry_not_before'])<=now
    return source not in state.get('completed_boards',[])

def advance(state,phase):
    next_source='indeed' if phase==0 else None
    resume=state.get('deferred_boards',{}).get(next_source,{})
    state.update(phase=phase+1,query_index=resume.get('query_index',0),offset=resume.get('offset',0))

def finish(state):
    """Every pass ends. A deferred board keeps its place for the next pass, but never holds up the other sources."""
    state['pass_finished']=True

def new_campaign(prior,fingerprint,keep_days=4,now=None):
    """Start a fresh pass over every source, carrying over recent jobs and any deferred board's place."""
    now=now or datetime.now(timezone.utc);same=prior.get('fingerprint')==fingerprint;items={};deferred={}
    if same:
        cutoff=(now-timedelta(days=keep_days)).isoformat()
        items={url:item for url,item in prior.get('items',{}).items() if item.get('last_seen','')>=cutoff}
        deferred=prior.get('deferred_boards',{})
    first=deferred.get('linkedin',{})
    return {'fingerprint':fingerprint,'started_at':now.isoformat(),'phase':0,'query_index':first.get('query_index',0),'offset':first.get('offset',0),'employer_index':0,'employer_retry':[],'items':items,'board_coverage':{},'employer_coverage':{},'observations':0,'deferred_boards':dict(deferred),'completed_boards':[],'pass_finished':False}
