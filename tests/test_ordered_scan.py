import csv,io,unittest
from datetime import datetime,timedelta,timezone
from pathlib import Path
from bs4 import BeautifulSoup
from employer_sources import structured,Sink,vendor,workday,india_facets,workday_age,created,listed_place,recent,employer,RateLimited
from ordered_scan import consume,location,with_city,shortlist,read_employers

NOW=datetime.now(timezone.utc)
def stamp(hours):return (NOW-timedelta(hours=hours)).isoformat()
class Reply:
    def __init__(self,data):self.data=data
    def json(self):return self.data

class RegistryTests(unittest.TestCase):
    def test_registry(self):
        rows=read_employers();self.assertGreaterEqual(len(rows),100)
        for row in rows:
            for key in ['careers_url','listing_url']:self.assertTrue(not row[key] or row[key].startswith('https://'),row)
            self.assertIn(row['grade_in_description'],('','yes'))
    def test_location(self):
        self.assertEqual(location('HR, India'),'Haryana, India');self.assertEqual(location('Pune, MH, IN'),'Pune, Maharashtra, India')
        self.assertEqual(location({'city':'Mumbai','country':'India'}),'Mumbai, India');self.assertEqual(location('Zurich, CH'),'Zurich, CH')
    def test_city_added_only_when_certain(self):
        self.assertEqual(with_city('Karnataka, India','Based in Bangalore'),'Bengaluru, Karnataka, India')
        self.assertEqual(with_city('Maharashtra, India','Mumbai or Pune'),'Maharashtra, India');self.assertEqual(with_city('Karnataka, India','Pune office'),'Karnataka, India');self.assertEqual(with_city('Pune, Maharashtra, India','Mumbai'),'Pune, Maharashtra, India')

class AdapterTests(unittest.TestCase):
    def test_structured(self):
        text='<script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"VP Analytics","url":"/job/1","datePosted":"2026-11-10T01:00:00Z","jobLocation":{"address":{"addressCountry":"India"}}}]}</script>'
        rows,_=structured(text,'https://example.org/careers','Example')
        self.assertEqual((rows[0]['date_posted'],rows[0]['job_url']),('2026-11-10T01:00:00Z','https://example.org/job/1'))
    def test_microdata_keeps_only_the_day(self):
        text='<span itemprop="title">AVP</span><meta itemprop="datePosted" content="Wed Dec 23 02:00:00 UTC 2026"><meta itemprop="addressCountry" content="IN"><span itemprop="description">SQL</span>'
        rows,_=structured(text,'https://example.org/job/1/','HSBC');self.assertEqual((rows[0]['date_posted'],rows[0]['location'],rows[0]['description']),('2026-12-23','IN','SQL'))
    def test_employer_name_and_tidy_location(self):
        rows,_=structured('<script type="application/ld+json">{"@type":"JobPosting","title":"AVP","hiringOrganization":{"name":"1203 Barclays Global"},"jobLocation":{"address":{"addressLocality":"Noida","addressRegion":"","addressCountry":"India"}}}</script>','https://example.org/1','Barclays')
        self.assertEqual((rows[0]['company'],rows[0]['location']),('Barclays','Noida, India'))
    def test_listed_place(self):
        soup=BeautifulSoup('<table><tr><td><a class="jobTitle-link">x</a></td><td><span class="jobLocation">Mumbai, IN</span></td></tr></table>','html.parser')
        self.assertEqual(listed_place(soup.a),'Mumbai, IN')
    def test_update_is_not_posting(self):
        class Fake:
            def request(self,url):return Reply({'jobs':[{'id':1,'title':'VP Analytics','absolute_url':'https://example.org/job/1','updated_at':stamp(1),'content':'sql','location':{'name':'India'}}]} if 'content=true' in url else {'updated_at':stamp(1)})
        rows=[];vendor('https://boards.greenhouse.io/example','Example',Fake(),rows.append);self.assertEqual(rows[0]['date_posted'],'')
    def test_dates(self):
        self.assertEqual([workday_age(t) for t in ['Posted Today','Posted Yesterday','Posted 2 Days Ago','Posted 30+ Days Ago','']],[0,1,2,30,None])
        self.assertEqual(created(0)[:10],'1970-01-01');self.assertEqual(created(None),'');self.assertTrue(recent('unknown'));self.assertFalse(recent('2020-01-01'))
    def test_india_filter(self):
        nested=[{'facetParameter':'locationMainGroup','values':[{'facetParameter':'locations','values':[{'descriptor':'1401-G-India: Pune','id':'a'},{'descriptor':'Beijing','id':'b'}]},{'facetParameter':'locationCountry','values':[{'descriptor':'India','id':'c'}]}]}]
        self.assertEqual(india_facets(nested),{'locationCountry':['c']});self.assertEqual(india_facets(nested[0]['values'][:1]),{'locations':['a']});self.assertEqual(india_facets([]),{})

class WorkdayTests(unittest.TestCase):
    """The old code stopped after 40 jobs because Workday reports total=0 from page two onwards."""
    def run_feed(self,ages,grade=False):
        jobs=[{'title':'Vice President' if i%10==0 else 'Analyst','externalPath':f'/job/{i}','locationsText':'Pune','postedOn':a} for i,a in enumerate(ages)];calls=[]
        class Fake:
            def request(self,url,payload=None):
                calls.append((url,payload))
                if payload is None:return Reply({'jobPostingInfo':{'title':'Vice President','jobDescription':'<p>SQL</p>','location':'Pune','country':{'descriptor':'India'},'startDate':NOW.date().isoformat(),'externalUrl':url}})
                o=payload['offset'];return Reply({'jobPostings':jobs[o:o+20],'total':len(jobs) if o==0 else 0,'facets':[{'facetParameter':'locationCountry','values':[{'descriptor':'India','id':'x'}]}]})
        out=[];rows=Sink(out.append);status=workday('https://t.wd1.myworkdayjobs.com/Careers','T',Fake(),rows,grade);return status,out,rows,calls
    def test_reads_past_page_two(self):
        status,out,rows,calls=self.run_feed(['Posted Today']*130)
        self.assertEqual((status,len(out),len(out)+rows.seen),('exhausted_published_feed',13,130));self.assertEqual(calls[1][1]['appliedFacets'],{'locationCountry':['x']});self.assertEqual(out[0]['location'],'Pune, India')
    def test_stops_once_postings_are_old(self):
        status,out,rows,_=self.run_feed(['Posted Today']*20+['Posted 9 Days Ago']*400)
        self.assertEqual((status,len(out)),('recent_postings_complete',2));self.assertLess(rows.seen,80)
    def test_disagreeing_date_is_not_used(self):
        _,out,_,_=self.run_feed(['Posted 2 Days Ago']*20);self.assertEqual(out[0]['date_posted'],'')

class EmployerTests(unittest.TestCase):
    def test_one_refused_link_does_not_drop_the_employer(self):
        page='<a href="https://t.wd1.myworkdayjobs.com/Careers">all jobs</a><a href="/job/7">Vice President, Analytics</a>'
        job='<script type="application/ld+json">{"@type":"JobPosting","title":"Vice President, Analytics","description":"SQL"}</script>'
        class Fake:
            def guard(self):pass
            def allowed(self,url):return url
            def request(self,url,payload=None):
                if 'myworkdayjobs' in url:raise RateLimited('t.wd1.myworkdayjobs.com')
                class R:text=job if '/job/7' in url else page
                return R()
        rows=[];result=employer({'name':'T','careers_url':'https://t.example/careers','listing_url':''},Fake(),lambda row,source:rows.append(row))
        self.assertEqual([r['title'] for r in rows],['Vice President, Analytics']);self.assertIn('rate_limited:t.wd1.myworkdayjobs.com',result['issues'])

class PipelineTests(unittest.TestCase):
    def setUp(self):self.state={'items':{},'observations':0}
    def add(self,n=1,site='indeed',**job):
        base={'title':'Vice President, Analytics','company':'Citi','location':'Mumbai, India','job_url':f'https://example.org/{site}/{n}','description':'Python and SQL. '+'Lead the team. '*40,'date_posted':stamp(5)};base.update(job)
        return consume(self.state,base,site,'q')
    def test_shortlist_needs_level_tool_india_and_freshness(self):
        self.add(1);self.add(2,title='Data Analyst');self.add(3,description='People leadership. '*40,title='VP Sales');self.add(4,location='London, UK',title='VP Data');self.add(5,date_posted=stamp(60),title='VP Risk')
        jobs,leads,counts=shortlist(self.state,NOW);self.assertEqual([j['title'] for j in jobs],['Vice President, Analytics']);self.assertEqual(leads,[]);self.assertEqual(counts[('eligible','older_than_48h')],1);self.assertNotIn('https://example.org/indeed/2',self.state['items'])
    def test_missing_description_is_a_lead_not_a_match(self):
        self.add(1,site='linkedin',description='');jobs,leads,_=shortlist(self.state,NOW);self.assertEqual((len(jobs),len(leads)),(0,1))
    def test_lead_dropped_once_checked_elsewhere(self):
        self.add(1,site='linkedin',description='',title='VP Sales');self.add(2,description='People leadership. '*40,title='VP Sales')
        jobs,leads,_=shortlist(self.state,NOW);self.assertEqual((jobs,leads),([],[]))
    def test_same_job_on_two_sites_is_one_card(self):
        self.add(1);self.add(1,site='employer:Citi',company='Citi Bank');jobs,_,_=shortlist(self.state,NOW)
        self.assertEqual(len(jobs),1);self.assertIn('employer',jobs[0]['job_url']);self.assertIn('indeed',jobs[0]['other_url'])
    def test_identical_openings_stack_and_different_ones_do_not(self):
        same='Python and SQL. '+'Lead the team. '*40
        self.add(1,description='Requisition 1001. '+same);self.add(2,description='Requisition 1002. '+same);self.add(3,location='Pune, India');jobs,_,_=shortlist(self.state,NOW)
        self.assertEqual(sorted(len(j.get('more_openings',[])) for j in jobs),[0,1])
    def test_later_row_without_description_keeps_evidence(self):
        self.add(1);self.add(1,description='');self.assertEqual(self.state['items']['https://example.org/indeed/1']['eligibility'],'eligible')
if __name__=='__main__':unittest.main()
