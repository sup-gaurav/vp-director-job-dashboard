import unittest
from datetime import datetime,timedelta,timezone
from scan_recovery import defer_source,ready,advance,finish,new_campaign

class RecoveryTests(unittest.TestCase):
    now=datetime(2026,11,10,3,tzinfo=timezone.utc);queries=['vp python','vp sql','vp sas']
    def state(self):return {'fingerprint':'f','phase':0,'query_index':1,'offset':350,'items':{'new':{'last_seen':'2026-11-10T01:00:00+00:00'},'old':{'last_seen':'2026-11-01T01:00:00+00:00'}},'board_coverage':{}}
    def test_429_continues_other_sources(self):
        state=self.state();defer_source(state,'linkedin',0,self.queries,self.now)
        self.assertEqual(state['deferred_boards']['linkedin']['offset'],350);self.assertFalse(ready(state,'linkedin',self.now+timedelta(minutes=10)));self.assertTrue(ready(state,'indeed',self.now))
        self.assertEqual(state['board_coverage']['linkedin:2']['state'],'deferred_rate_limit');self.assertNotIn('linkedin:0',state['board_coverage'])
        advance(state,0);self.assertEqual((state['phase'],state['query_index']),(1,0))
    def test_deferred_board_never_blocks_the_next_full_pass(self):
        """The old scanner stayed on one pass for five weeks because LinkedIn was always deferred."""
        state=self.state();defer_source(state,'linkedin',0,self.queries,self.now);state.update(employer_index=100,completed_boards=['indeed']);finish(state);self.assertTrue(state['pass_finished'])
        fresh=new_campaign(state,'f',now=self.now)
        self.assertEqual((fresh['employer_index'],fresh['completed_boards'],fresh['phase']),(0,[],0));self.assertTrue(ready(fresh,'indeed',self.now))
        self.assertEqual((fresh['query_index'],fresh['offset']),(1,350));self.assertTrue(ready(fresh,'linkedin',self.now+timedelta(hours=2)));self.assertEqual(list(fresh['items']),['new'])
    def test_changed_rules_start_clean(self):
        state=self.state();defer_source(state,'linkedin',0,self.queries,self.now);fresh=new_campaign(state,'other',now=self.now);self.assertEqual((fresh['items'],fresh['query_index'],fresh['deferred_boards']),({},0,{}))
    def test_completed_source_skips(self):self.assertFalse(ready({'completed_boards':['indeed']},'indeed',self.now))
if __name__=='__main__':unittest.main()
