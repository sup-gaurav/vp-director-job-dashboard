"""Offline tests: no network. Run with `python -m unittest discover -s tests`."""
import json
import os
import re
import sys
import tempfile
import types
import unittest
import unittest.mock
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
_tmp = tempfile.mkdtemp(prefix="vpdir-test-")
os.environ["DASH_DATA_DIR"], os.environ["DASH_STATE_DIR"] = os.path.join(_tmp, "data"), os.path.join(_tmp, "state")

from bs4 import BeautifulSoup  # noqa: E402

from scanner import common, indeed, linkedin, pipeline, plan, portals, rules  # noqa: E402
from scanner.scoring import Scorer  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
SCORING, EMPLOYERS, SEARCH = (common.load_json(common.CONFIG / f"{n}.json") for n in ("scoring", "employers", "search"))
SCORER = Scorer(SCORING, EMPLOYERS)
NOW = datetime.now(timezone.utc)
LONG = " Leads a team and manages stakeholders across regions." * 8


class Reply:
    def __init__(self, data):
        self.data = data

    def json(self):
        return self.data


class LevelTests(unittest.TestCase):
    def level(self, title, description=""):
        return rules.level_of(title, description)[0]

    def test_wanted_titles(self):
        for title, level in [("Vice President - Data Science", "VP"), ("Data Analytics Lead, VP", "VP"), ("Lead Engineer_Vice President_Mumbai", "VP"), ("AVP, Regulatory Reporting", "AVP"),
                             ("Assistant Vice President", "AVP"), ("Associate Vice-President, MIS", "AVP"), ("Assitant Vice President, KYC", "AVP"), ("Deputy Vice President", "AVP"),
                             ("SVP Analytics", "SVP / EVP"), ("Senior Vice President", "SVP / EVP"), ("Director Analytics", "Director"), ("Sr Director, BI", "Director"),
                             ("Associate Director - Risk", "Associate Director"), ("Managing Director", "Managing / Executive Director"), ("Executive Director, Data", "Managing / Executive Director"),
                             ("Head of Analytics", "Head"), ("Global Head, Reporting", "Head"), ("Analytics Head", "Head"), ("Head Analytics", "Head"), ("National Head Risk Analytics", "Head"),
                             ("V.P. Analytics", "VP"), ("A.V.P. - MIS", "AVP"), ("Sr. V.P. Finance", "SVP / EVP"), ("VP2 Risk", "VP"), ("Sr. Dir. Analytics", "Director"), ("Assoc. Dir., Risk", "Associate Director"),
                             ("Principal - Data Science", "Principal"), ("Principal Data Scientist", "Principal"), ("Investment Team, Principal", "Principal"), ("Chief Data Officer", "Chief officer")]:
            self.assertEqual(self.level(title), level, title)

    def test_unwanted_titles(self):
        for title in ["Executive Assistant to Director", "EA to Vice President", "Secretary to the Managing Director", "Senior Manager Analytics", "Data Analyst", "Creative Director", "Branch Head",
                      "Headcount Analyst", "Internship - Office of the Director", "VPN Engineer", "Directory Services Engineer", "Relationship Officer", "Plant Head", "Head Office Analyst", "Finance Head Office Executive",
                      "Principal Engineer", "Principal Data Engineer", "Principal Consultant - SAP", "Vice Principal", "School Principal", "Active Dir Admin", "General Manager"]:
            self.assertEqual(self.level(title), "", title)

    def test_near_misses(self):
        for title, kind in [("DGM MIS", "General Manager, DGM, AGM"), ("Plant Head", "Head"), ("Principal Engineer", "Principal"), ("Chief Data Scientist", "Chief or C-level"), ("Analytics Head", ""), ("EA to CFO", ""),
                            ("Data Analyst", ""), ("Head Office Analyst", "")]:
            self.assertEqual(rules.near_miss(title), kind, title)

    def test_grade_stated_in_description(self):
        self.assertEqual(rules.level_of("Credit Officer", "Corporate Title: Vice President. Location: Pune"), ("VP", "description"))
        self.assertEqual(rules.level_of("Model Lead", "Assistant Vice President Expectations"), ("AVP", "description"))
        self.assertEqual(self.level("Analyst", "You will report to the Vice President and support the Director."), "")


class ToolTests(unittest.TestCase):
    def test_each_tool(self):
        for text, tool in [("Python required", "Python"), ("PL/SQL", "SQL"), ("Python, SQL, and Tableau", "SQL"), ("SQL and Python", "SQL"), ("SQL/PLSQL", "SQL"), ("SAS programming", "SAS"), ("PowerBI", "Power BI"), ("Tableau", "Tableau"), ("build dashboards", "Dashboarding"), ("dashboarding experience", "Dashboarding"),
                           ("advanced MS Excel", "Advanced Excel"), ("Excel (Advanced)", "Advanced Excel"), ("pivot tables", "Advanced Excel"), ("financial models in Excel", "Advanced Excel"), ("Excel macros and VBA", "VBA"), ("Alteryx", "Alteryx"), ("QlikView", "Qlik")]:
            self.assertIn(tool, rules.tools_in(text), text)

    def test_lookalikes_do_not_count(self):
        for text in ["Excel in a fast-paced environment", "You will excel at advanced negotiation", "MS Office (Word, Excel, PowerPoint)", "SaaS products", "R&D budget", "SAS 70 audit", "Sparkling personality", "pythonic", "lead generation (MQL, SQL, BANT-qualified leads)", "sales qualified leads (SQL)", "MQL to SQL conversion"]:
            self.assertEqual(rules.tools_in(text), [], text)

    def test_evidence_quotes_the_posting(self):
        quotes = rules.tool_evidence("Leads reporting. " * 20 + "Hands-on SQL and Tableau needed. " + "Travel is limited. " * 20)
        self.assertIn("Hands-on SQL", quotes[0]["text"])
        self.assertLess(len(quotes[0]["text"]), 180)

    def test_country(self):
        for place in ["MH, IN", "Mumbai, India", "Bengaluru", "Hyderabad, Telangana, India", "1401-G-India: Hyderabad"]:
            self.assertTrue(rules.in_india(place), place)
        for place in ["Hyderabad, Texas, USA", "London, GB", "Indianapolis, IN, USA", "Dublin", ""]:
            self.assertFalse(rules.in_india(place), place)


class ScoreTests(unittest.TestCase):
    def job(self, title="Vice President, Data Analytics", company="Barclays", text="Python, SQL, SAS and Power BI." + LONG, location="Mumbai, India", age=5, **extra):
        return SCORER.score({"title": title, "company": company, "location": location, "facts": SCORER.read(title, text) if text else None, **extra}, age)

    def test_three_rules(self):
        self.assertIsNone(self.job()["excluded"])
        self.assertEqual(self.job(text="No tools here." + LONG)["excluded"], "no_tool")
        self.assertEqual(self.job(text=None)["excluded"], "tool_unconfirmed")
        self.assertIsNone(self.job(title="VP, SQL Reporting", text=None)["excluded"])
        self.assertEqual(self.job(title="Manager")["excluded"], "not_senior")
        self.assertEqual(self.job(location="London, UK")["excluded"], "non_india")

    def test_low_score_never_hides_a_qualifying_job(self):
        low = self.job("VP Marketing", "Tiny Co", "Uses dashboards. Java, PHP, Ruby and Kotlin." + LONG, "Goa, India", 400)
        self.assertIsNone(low["excluded"])
        self.assertEqual(low["band"], "Tier 3")

    def test_best_match_reaches_tier_one(self):
        self.assertEqual(self.job()["band"], "Tier 1")
        self.assertLessEqual(self.job()["score"]["total"], 100)

    def test_other_languages_cost_points(self):
        self.assertLess(self.job(text="Python, SQL, SAS and Power BI. Also Java and Scala." + LONG)["score"]["total"], self.job()["score"]["total"])
        self.assertIn("R", self.job(text="Python, R and SQL")["penalized"])
        self.assertEqual(self.job(text="R&D team, Go to market, swift response")["penalized"], [])

    def test_weights_match_the_tables(self):
        self.assertEqual(sum(SCORING["weights"].values()), 100)
        self.assertEqual(max(SCORING["function"].values()), SCORING["weights"]["function"])
        self.assertEqual(max(SCORING["seniority"].values()), SCORING["weights"]["seniority"])
        self.assertEqual(set(SCORING["tools"]), {name for name, _ in rules.TOOLS})
        self.assertEqual(set(SCORING["seniority"]), {name for name, _ in rules.LEVELS})
        self.assertEqual(set(SCORING["function"]) - {"Other"}, {name for name, _ in rules.FUNCTIONS})

    def test_experience(self):
        for text, low in [("8-12 years of experience", 8), ("minimum 10 years", 10), ("15+ years in banking", 15), ("Our 150 years of history", None), ("over the past 10 years we grew", None)]:
            found = SCORER.experience(text)
            self.assertEqual(found and found["min"], low, text)


class RegistryTests(unittest.TestCase):
    def test_employers(self):
        rows = EMPLOYERS["employers"]
        self.assertGreaterEqual(len(rows), 300)
        self.assertEqual(len({r["id"] for r in rows}), len(rows))
        for r in rows:
            self.assertTrue(r["careers_url"].startswith("https://"), r["name"])
            self.assertTrue(not r["portal_url"] or r["portal_url"].startswith("https://"), r["name"])
            self.assertIn(r["tier"], SCORING["employer"]["tier_points"])
            self.assertEqual(SCORER.match_employer(r["name"])["id"], r["id"])

    def test_names_as_boards_print_them(self):
        for shown, name in [("JPMorganChase", "JPMorgan Chase"), ("BA Continuum India Pvt Ltd", "Bank of America"), ("Barclays Bank Plc", "Barclays"), ("EXL Service", "EXL"), ("Citi India", "Citi")]:
            self.assertEqual((SCORER.match_employer(shown) or {}).get("name"), name, shown)
        self.assertIsNone(SCORER.match_employer("Target Hospitality Recruiters Mumbai"))

    def test_search_plan(self):
        ids = [q["id"] for q in SEARCH["linkedin"]["skill_queries"] + SEARCH["indeed"]["queries"]]
        self.assertEqual(len(set(ids)), len(ids))
        crons = SEARCH["schedule"]["hours_utc"]
        text = (ROOT / ".github/workflows/scan.yml").read_text(encoding="utf-8")
        self.assertIn(f'"{SEARCH["schedule"]["minute_utc"]} {crons[0]} * * *"', text)
        self.assertIn(f'"{SEARCH["schedule"]["minute_utc"]} {",".join(map(str, crons[1:]))} * * *"', text)


class LinkedInTests(unittest.TestCase):
    def test_cards(self):
        cards = linkedin.parse_cards((FIX / "linkedin_search.html").read_text(encoding="utf-8"))
        self.assertEqual([c["job_id"] for c in cards], ["4470000001", "4470000002"])
        self.assertEqual((cards[0]["title"], cards[0]["company"], cards[0]["posted_text"]), ("AVP - Credit Risk Modelling", "Barclays", "3 hours ago"))

    def test_detail(self):
        detail = linkedin.parse_detail((FIX / "linkedin_detail.html").read_text(encoding="utf-8"))
        self.assertEqual((detail["applicants_n"], detail["seniority_level"], detail["reposted"]), (24, "Mid-Senior level", True))
        self.assertEqual(detail["apply_url"], "https://search.jobs.barclays/job/noida/avp/13015/1")

    def test_blocked_page_is_not_an_empty_result(self):
        self.assertTrue(linkedin.looks_blocked("<html><body class='authwall'>Sign in to LinkedIn</body></html>"))

    def test_time_window_tightens_a_day_reading(self):
        self.assertEqual(common.posted_estimate(NOW, common.relative_bounds("1 day ago"), 30)[1], NOW - timedelta(hours=30))


class IndeedTests(unittest.TestCase):
    def frame(self, rows, errors=None):
        return types.SimpleNamespace(attrs={"errors": errors or {}}, to_dict=lambda _: rows)

    def row(self, n):
        return {"id": f"in-{n}", "title": "AVP", "company": "X", "job_url": f"https://in.indeed.com/viewjob?jk={n}", "location": "KA, India", "description": "Based in Bangalore", "date_posted": NOW.date(), "job_url_direct": float("nan")}

    def test_pages_until_short_page(self):
        calls = []

        def scrape(**kw):
            calls.append(kw["offset"])
            return self.frame([self.row(kw["offset"] + i) for i in range(50 if kw["offset"] < 100 else 10)])
        rows, status = indeed.run_query("x", 72, 4, common.Budget(60), scrape)
        self.assertEqual((calls, len(rows), status["state"]), ([0, 50, 100], 110, "ok"))
        self.assertEqual((rows[0]["location"], rows[0]["apply_url"]), ("Bengaluru, Karnataka, India", ""))

    def test_failure_is_a_gap_not_zero_jobs(self):
        self.assertEqual(indeed.run_query("x", 72, 4, common.Budget(60), lambda **kw: self.frame([], {"indeed": "HTTP 429"}))[1]["state"], "error")

        def broken(**kw):
            raise RuntimeError("HTTP 429")
        self.assertEqual(indeed.run_query("x", 72, 4, common.Budget(60), broken)[1]["state"], "throttled")

    def test_city_only_when_certain(self):
        self.assertEqual(indeed.place("Maharashtra, India", "Mumbai or Pune"), "Maharashtra, India")
        self.assertEqual(indeed.place("HR, India", ""), "Haryana, India")
        self.assertEqual(indeed.place("Pune, MH, IN", ""), "Pune, Maharashtra, India")

    def test_salary(self):
        pay = {"min_amount": 4000000, "max_amount": 5500000, "currency": "INR", "interval": "yearly"}
        self.assertEqual(indeed.salary(pay), "₹40–55 lakh a year")
        self.assertEqual(indeed.salary({**pay, "min_amount": 20000, "max_amount": 30000}), "")
        self.assertEqual(indeed.salary({"min_amount": float("nan"), "max_amount": float("nan")}), "")


class PortalTests(unittest.TestCase):
    known = staticmethod(lambda url: False)

    def test_structured_data(self):
        page = '<script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"VP Analytics","url":"/job/1","datePosted":"2026-11-10T01:00:00Z","jobLocation":{"address":{"addressCountry":"India"}}}]}</script>'
        rows, _ = portals.structured(page, "https://example.org/careers", "Example")
        self.assertEqual((rows[0]["date_posted"], rows[0]["job_url"]), ("2026-11-10T01:00:00Z", "https://example.org/job/1"))

    def test_microdata_keeps_only_the_day(self):
        page = '<span itemprop="title">AVP</span><meta itemprop="datePosted" content="Wed Dec 23 02:00:00 UTC 2026"><meta itemprop="addressCountry" content="IN"><span itemprop="description">SQL</span>'
        rows, _ = portals.structured(page, "https://example.org/job/1/", "HSBC")
        self.assertEqual((rows[0]["date_posted"], rows[0]["location"]), ("2026-12-23", "IN"))

    def test_india_filter(self):
        nested = [{"facetParameter": "g", "values": [{"facetParameter": "locations", "values": [{"descriptor": "1401-G-India: Pune", "id": "a"}, {"descriptor": "Beijing", "id": "b"}]}, {"facetParameter": "locationCountry", "values": [{"descriptor": "India", "id": "c"}]}]}]
        self.assertEqual(portals.india_facets(nested), {"locationCountry": ["c"]})
        self.assertEqual(portals.india_facets(nested[0]["values"][:1]), {"locations": ["a"]})

    def feed(self, ages, known=()):
        jobs = [{"title": "Vice President" if i % 10 == 0 else "Analyst", "externalPath": f"/job/{i}", "locationsText": "Pune", "postedOn": a} for i, a in enumerate(ages)]
        calls = []

        class Fake:
            def known(self, url):
                return url in known

            def request(self, url, payload=None):
                calls.append((url, payload))
                if payload is None:
                    return Reply({"jobPostingInfo": {"title": "Vice President", "jobDescription": "<p>SQL</p>", "location": "Pune", "country": {"descriptor": "India"}, "startDate": NOW.date().isoformat(), "externalUrl": url}})
                o = payload["offset"]
                return Reply({"jobPostings": jobs[o:o + 20], "total": len(jobs) if o == 0 else 0, "facets": [{"facetParameter": "locationCountry", "values": [{"descriptor": "India", "id": "x"}]}]})
        out = []
        rows = portals.Sink(out.append)
        return portals.workday("https://t.wd1.myworkdayjobs.com/Careers", "T", Fake(), rows, False), out, rows, calls

    def test_workday_reads_past_page_two(self):
        status, out, rows, _ = self.feed(["Posted Today"] * 130)
        self.assertEqual((status, len(out), len(out) + rows.seen), ("exhausted_published_feed", 13, 130))
        self.assertEqual(out[0]["location"], "Pune, India")

    def test_workday_stops_once_postings_are_old(self):
        status, out, rows, _ = self.feed(["Posted Today"] * 20 + ["Posted 9 Days Ago"] * 400)
        self.assertEqual((status, len(out)), ("recent_postings_complete", 2))
        self.assertLess(rows.seen, 80)

    def test_known_job_pages_are_not_opened_again(self):
        _, out, _, calls = self.feed(["Posted Today"] * 20, {"https://t.wd1.myworkdayjobs.com/Careers/job/0"})
        self.assertTrue(out[0]["seen_only"])
        self.assertEqual(sum(payload is None for _, payload in calls), 1)

    def test_workday_date_must_agree_with_its_label(self):
        self.assertEqual(self.feed(["Posted 2 Days Ago"] * 20)[1][0]["date_posted"], "")

    def test_listed_place(self):
        soup = BeautifulSoup('<table><tr><td><a class="jobTitle-link">x</a></td><td><span class="jobLocation">Mumbai, IN</span></td></tr></table>', "html.parser")
        self.assertEqual(portals.listed_place(soup.a), "Mumbai, IN")

    def test_one_refused_link_does_not_drop_the_employer(self):
        page = '<a href="https://t.wd1.myworkdayjobs.com/Careers">all jobs</a><a href="/job/7">Vice President, Analytics</a>'
        job = '<script type="application/ld+json">{"@type":"JobPosting","title":"Vice President, Analytics","description":"SQL"}</script>'

        class Fake:
            known = staticmethod(lambda url: False)

            def guard(self):
                pass

            def allowed(self, url):
                return url

            def request(self, url, payload=None):
                if "myworkdayjobs" in url:
                    raise portals.RateLimited(url)
                return types.SimpleNamespace(text=job if "/job/7" in url else page)
        rows = []
        status = portals.read_employer({"name": "T", "careers_url": "https://t.example/careers", "read_careers": True}, Fake(), rows.append)
        self.assertEqual([r["title"] for r in rows], ["Vice President, Analytics"])
        self.assertEqual(status["state"], "partial")

    def test_day_only_dates(self):
        seen = datetime(2026, 12, 23, 6, 0, tzinfo=timezone.utc)            # 11:30 in India
        posted, earliest, latest, precision = portals.posted({"date_posted": "2026-12-23"}, seen)
        self.assertEqual((earliest, latest, precision), (datetime(2026, 12, 22, 18, 30, tzinfo=timezone.utc), seen, "day"))
        self.assertEqual(portals.posted({"date_posted": "2026-12-23T01:15:00Z"}, seen)[3], "hour")
        self.assertIsNone(portals.posted({"date_posted": ""}, seen))

    def test_unsafe_addresses_are_refused(self):
        client = portals.Client(["https://example.org/x"], 1e18)
        for url in ["http://example.org/a", "https://user:pw@example.org/", "https://evil.example.com/"]:
            with self.assertRaises(ValueError):
                client.allowed(url)


def scan():
    sys.argv = ["pipeline"]
    args = types.SimpleNamespace(full=False, max_queries=0, max_details=5, no_secondary=True, rescore=False)
    for f in (common.DATA, common.STATE):
        if f.exists():
            for p in f.iterdir():
                p.unlink()
    return pipeline.Scan(args)


def listing(platform, n, title="Vice President, Data Analytics", company="Barclays", location="Pune, Maharashtra, India", text="Python and SQL." + LONG, **extra):
    return {"platform": platform, "job_id": str(n), "title": title, "company": company, "location": location, "url": f"https://{platform}.example/{n}", "description": text, **extra}


class PipelineTests(unittest.TestCase):
    def published(self, s, *rows):
        for row in rows:
            s.keep(dict(row), s.started, (s.started - timedelta(hours=3), s.started - timedelta(hours=4), s.started - timedelta(hours=2), "hour"), "S01", assume_india=True)
        s.merge()
        s.publish()
        return common.load_json(common.DATA / "jobs.json")["jobs"]

    def test_same_role_on_two_sites_is_one_entry(self):
        jobs = self.published(scan(), listing("linkedin", 1), listing("indeed", 2, company="Barclays Bank Plc", title="Vice President - Data Analytics"))
        self.assertEqual((len(jobs), jobs[0]["platforms"], jobs[0]["company"]), (1, ["indeed", "linkedin"], "Barclays"))

    def test_state_only_location_joins_the_same_role(self):
        jobs = self.published(scan(), listing("indeed", 2, location="Maharashtra, India"), listing("linkedin", 1))
        self.assertEqual([(j["city"], len(j["sources"])) for j in jobs], [("Pune", 2)])

    def test_one_role_in_several_cities_is_one_entry(self):
        jobs = self.published(scan(), listing("linkedin", 1), listing("linkedin", 2, location="Mumbai, India"), listing("indeed", 3, location="Coimbatore, Tamil Nadu, India"))
        self.assertEqual((len(jobs), sorted(jobs[0]["cities"])), (1, ["Coimbatore", "Mumbai", "Pune"]))
        self.assertEqual((jobs[0]["role_key"], len(jobs[0]["sources"]), jobs[0]["reposted"]), (f"{SCORER.match_employer('Barclays')['id']}|vp data analytics", 3, False))

    def test_later_listing_without_text_keeps_the_tools(self):
        jobs = self.published(scan(), listing("indeed", 1), listing("linkedin", 2, text=""))
        self.assertEqual((jobs[0]["tools"], jobs[0]["excluded"]), (["Python", "SQL"], None))

    def test_junior_jobs_are_not_stored(self):
        s = scan()
        self.assertEqual(self.published(s, listing("linkedin", 1, title="Senior Analyst")), [])
        self.assertEqual(s.archive["jobs"], {})

    def test_grade_found_in_the_description(self):
        s = scan()
        s.keep(listing("linkedin", 1, title="Credit Officer", text=""), s.started, None, "C001", assume_india=True, grade_unknown=True)
        s.merge()
        job = next(iter(s.archive["jobs"].values()))
        s.read(job, "Corporate Title: Vice President. SQL." + LONG)
        s.publish()
        self.assertEqual(common.load_json(common.DATA / "jobs.json")["jobs"][0]["level"], "VP")
        s.read(job, "Corporate Title: Analyst. SQL." + LONG)
        s.publish()
        self.assertEqual(common.load_json(common.DATA / "jobs.json")["jobs"], [])

    def test_shard_round_trip(self):
        a, b = scan(), pipeline.Scan(types.SimpleNamespace(full=False, max_queries=0, max_details=5))
        a.keep(listing("linkedin", 1), a.started, (a.started, a.started, a.started, "hour"), "S01", assume_india=True)
        a.queries = [{"id": "S01", "kind": "skill", "state": "ok"}]
        path = Path(_tmp) / "shard.json"
        a.write_shard(path, "linkedin-1")
        self.assertEqual(b.read_shards(str(path)), {"linkedin-1"})
        b.merge()
        self.assertEqual(len(b.archive["jobs"]), 1)

    def test_rescore_before_the_first_scan(self):
        s = scan()
        s.rescore()
        self.assertEqual(common.load_json(common.DATA / "status.json")["state"], "never_run")
        self.assertTrue(common.load_json(common.DATA / "config.json")["employers"])

    def test_digest_puts_the_last_30_hours_first(self):
        s = scan()
        self.published(s, listing("linkedin", 1))
        text = (common.DATA / "digest.md").read_text(encoding="utf-8")
        self.assertIn("1. **Vice President, Data Analytics** · Barclays · Pune", text)


def stored(key, title="Vice President, Data Analytics", company_key="barclays", location="Pune, Maharashtra, India", first_seen="2026-12-01T00:00:00Z", excerpt="", tools=("SQL",), sources=(), **extra):
    """An archive entry as earlier versions saved it: one per city, without role_key."""
    facts = {"level": "VP", "level_source": "title", "tools": list(tools), "evidence": [], "penalized": [], "exp_years": None, "work_mode": None}
    job = {"id": key, "company_key": company_key, "title": title, "company": "Barclays", "company_raw": "Barclays", "location": location, "city": "Pune", "exact": True, "first_seen": first_seen,
           "last_seen": common.iso(NOW), "excerpt": excerpt, "desc_chars": len(excerpt), "sources": {f"{x['platform']}:{x['job_id']}": x for x in sources}, **extra}
    return {**job, "facts": facts} if excerpt else job


def source(platform, n, posted=None, url=None, **extra):
    at = common.iso(posted) if posted else None
    return {"platform": platform, "job_id": str(n), "url": url or f"https://{platform}.example/{n}", "first_seen": "2026-12-01T00:00:00Z", "last_seen": common.iso(NOW), "via": ["S01"],
            **({"posted_at": at, "posted_earliest": at, "posted_latest": at, "precision": "hour", "posted_text": "x"} if at else {}), **extra}


DATA_JOB = "The data analytics lead owns reporting for the retail bank, builds dashboards in Tableau, writes SQL and Python, and presents weekly findings to senior stakeholders across the business and to finance partners in London and Pune."
AUDIT_JOB = "Runs internal audit reviews of treasury controls, tests samples in SAS, drafts issues for the audit committee, tracks remediation with process owners and coaches a small group of auditors on methodology, planning and evidence standards."


class RoleTests(unittest.TestCase):
    def dedup(self, *jobs, touched=()):
        s = scan()
        s.archive["jobs"] = {j["id"]: json.loads(json.dumps(j)) for j in jobs}
        s.touched = set(touched)
        s.dedup_archive()
        return s

    def publish(self, s):
        s.publish()
        return common.load_json(common.DATA / "jobs.json")["jobs"]

    def test_listing_addresses(self):
        for raw, clean in [("https://www.linkedin.com/jobs/view/123?refId=a&trackingId=b#x", "https://www.linkedin.com/jobs/view/123"), ("https://a.example/j?utm_source=x&id=7&source=li&pageNum=2&trk=z&position=3", "https://a.example/j?id=7"),
                           ("https://in.indeed.com/viewjob?jk=9f&currentPage=1#top", "https://in.indeed.com/viewjob?jk=9f"), ("https://a.example/apply?position=128841", "https://a.example/apply?position=128841")]:
            self.assertEqual(common.norm_url(raw), clean)

    def test_grade_only_titles(self):
        for title in ("Manager", "Senior Analyst", "Lead Expert", "Vice President", "Assistant Vice President - Mumbai", "Associate Director (Hybrid)"):
            self.assertTrue(rules.generic_title(common.norm_title(title), scan().places), title)
        for title in ("Vice President, Data Analytics", "Director Finance", "Head of Risk"):
            self.assertFalse(rules.generic_title(common.norm_title(title), scan().places), title)

    # (a) several cities and repeated addresses
    def test_cities_join_and_every_id_is_kept(self):
        s = self.dedup(stored("new", location="Mumbai, India", first_seen="2026-12-05T00:00:00Z", excerpt=DATA_JOB, tools=["SQL", "Python"], sources=[source("linkedin", 2)]),
                       stored("old", excerpt=DATA_JOB[:210], tools=["SQL", "Tableau"], sources=[source("linkedin", 1)]),
                       stored("mid", location="Chennai, India", first_seen="2026-12-03T00:00:00Z", sources=[source("indeed", 3)], alt_ids=["older"]), touched=["new"])
        job, = s.archive["jobs"].values()
        self.assertEqual((job["id"], sorted(job["alt_ids"]), s.touched), ("old", ["mid", "new", "older"], {"old"}))
        self.assertEqual((job["first_seen"], job["excerpt"], len(job["sources"])), ("2026-12-01T00:00:00Z", DATA_JOB, 3))
        self.assertEqual(sorted(job["facts"]["tools"]), ["Python", "SQL", "Tableau"])
        out, = self.publish(s)
        self.assertEqual((sorted(out["cities"]), len(out["locations"])), (["Chennai", "Mumbai", "Pune"], 3))
        self.assertEqual((sorted(out["alt_ids"]), out["role_key"]), (["mid", "new", "older"], "barclays|vp data analytics"))
        self.assertIn("original_posted_at", out)

    def test_the_best_city_becomes_the_main_one(self):
        s = self.dedup(stored("a", location="Indore, Madhya Pradesh, India", sources=[source("linkedin", 1)]), stored("b", location="Bengaluru, India", sources=[source("linkedin", 2)]))
        self.assertEqual(next(iter(s.archive["jobs"].values()))["city"], "Bengaluru")

    def test_same_address_or_number_joins(self):
        url = "https://jobs.example.com/view/88421"
        s = self.dedup(stored("a", sources=[source("workday", 1, url=url + "?utm_source=x")]), stored("b", title="VP Data Analytics and Reporting", sources=[source("career_site", 2, url=url + "#apply")]))
        self.assertEqual([(j["id"], j["alt_ids"]) for j in s.archive["jobs"].values()], [("a", ["b"])])
        s = self.dedup(stored("a", sources=[source("linkedin", 5)]), stored("b", title="Analytics VP", company_key="barclays bank", sources=[source("linkedin", 5, url="https://in.linkedin.example/5")]))
        self.assertEqual(len(s.archive["jobs"]), 1)

    def test_shared_address_or_number_does_not_join_other_jobs(self):
        page = "https://barclays.example/careers"
        s = self.dedup(stored("a", sources=[source("career_site", 1, url=page)]), stored("b", title="Director Audit", sources=[source("career_site", 2, url=page)]),
                       stored("c", title="Head of Risk", company_key="hsbc", sources=[source("career_site", 1, url="https://hsbc.example/1")]))
        self.assertEqual(len(s.archive["jobs"]), 3)

    def test_a_second_pass_changes_nothing(self):
        s = self.dedup(stored("a", sources=[source("linkedin", 1)]), stored("b", location="Mumbai, India", sources=[source("linkedin", 2)]))
        before = json.dumps(s.archive["jobs"], sort_keys=True)
        self.assertEqual((s.dedup_archive(), json.dumps(s.archive["jobs"], sort_keys=True)), (0, before))

    def test_next_scan_finds_the_joined_entry(self):
        s = self.dedup(stored("a", excerpt=DATA_JOB, sources=[source("linkedin", 1)]), stored("b", location="Mumbai, India", excerpt=DATA_JOB, sources=[source("linkedin", 2)]))
        for n, city in ((2, "Mumbai, India"), (9, "Hyderabad, India")):
            s.keep(listing("linkedin", n, location=city, text=""), s.started, None, "S01", assume_india=True)
        s.merge()
        job, = s.archive["jobs"].values()
        self.assertEqual((job["id"], len(job["sources"]), len(job["locations"])), ("a", 3, 3))

    # (b) titles that name only a grade
    def test_grade_only_titles_need_the_same_description(self):
        s = self.dedup(stored("a", title="Vice President", excerpt=DATA_JOB, sources=[source("linkedin", 1)]), stored("b", title="Vice President", location="Mumbai, India", excerpt=DATA_JOB, sources=[source("linkedin", 2)]),
                       stored("c", title="Vice President", excerpt=AUDIT_JOB, sources=[source("linkedin", 3)]), stored("d", title="Vice President", sources=[source("linkedin", 4)]), stored("e", title="Vice President", sources=[source("linkedin", 5)]))
        jobs = s.archive["jobs"]
        self.assertEqual((sorted(jobs), jobs["a"]["alt_ids"], len({j["role_key"] for j in jobs.values()})), (["a", "c", "d", "e"], ["b"], 4))
        self.assertTrue(jobs["a"]["role_key"].startswith("barclays|generic|"))

    def test_standard_opening_paragraph_does_not_join_different_jobs(self):
        opening = "Some careers open more doors than others. If you are looking for a career that will unlock new opportunities, join us and experience the possibilities, wherever you want to go next in your working life. "
        s = self.dedup(stored("a", title="Vice President", excerpt=opening + DATA_JOB, sources=[source("linkedin", 1)]), stored("b", title="Vice President", excerpt=opening + AUDIT_JOB, sources=[source("linkedin", 2)]),
                       stored("c", title="Head of Risk", excerpt=opening + "Leads risk.", sources=[source("linkedin", 3)]))
        self.assertEqual(len(s.archive["jobs"]), 3)

    def test_same_title_with_a_different_job_stays_apart(self):
        s = self.dedup(stored("a", excerpt=DATA_JOB, sources=[source("linkedin", 1)]), stored("b", excerpt=AUDIT_JOB, sources=[source("linkedin", 2)]))
        self.assertEqual(len({j["role_key"] for j in s.archive["jobs"].values()}), 2)
        s.keep(listing("indeed", 7, text=AUDIT_JOB), s.started, None, "I01", assume_india=True)
        s.merge()
        self.assertEqual([len(j["sources"]) for j in s.archive["jobs"].values()], [1, 2])

    # (c) LinkedIn reposts
    def test_linkedin_repost_keeps_the_first_date(self):
        first, again = NOW - timedelta(days=6), NOW - timedelta(hours=2)
        s = self.dedup(stored("a", excerpt=DATA_JOB, sources=[source("linkedin", 1, first)]), stored("b", location="Mumbai, India", excerpt=DATA_JOB, sources=[source("linkedin", 2, again)]))
        out, = self.publish(s)
        self.assertEqual((out["reposted"], out["posted_at"], out["original_posted_at"]), (True, common.iso(first), common.iso(first)))

    def test_one_listing_with_a_newer_date_keeps_the_first_date(self):
        s = scan()
        old, new = s.started - timedelta(days=5), s.started - timedelta(hours=1)
        for at in (old, new):
            s.keep(listing("linkedin", 1), s.started, (at, at, at, "hour"), "S01", assume_india=True)
            s.merge()
        out, = self.publish(s)
        self.assertEqual((out["reposted"], out["posted_at"]), (True, common.iso(old)))

    def test_listings_from_the_same_day_are_not_a_repost(self):
        s = self.dedup(stored("a", sources=[source("linkedin", 1, NOW - timedelta(hours=20))]), stored("b", location="Mumbai, India", sources=[source("linkedin", 2, NOW - timedelta(hours=3))]))
        self.assertFalse(pipeline.roles.is_repost(next(iter(s.archive["jobs"].values()))))
        # "1 week ago" against "6 days ago": the possible dates overlap
        vague = source("linkedin", 1, NOW - timedelta(days=10), posted_latest=common.iso(NOW - timedelta(days=6)))
        self.assertFalse(pipeline.roles.linkedin_repost({"sources": {"1": vague, "2": source("linkedin", 2, NOW - timedelta(days=6, hours=2))}}))

    # (d) an old role on the employer's own site
    def test_old_ats_job_listed_again_is_a_repost(self):
        first = NOW - timedelta(days=40)
        s = self.dedup(stored("a", excerpt=DATA_JOB, sources=[source("workday", "R1", first), source("linkedin", 1, NOW - timedelta(hours=5))]))
        out, = self.publish(s)
        self.assertEqual((out["reposted"], out["original_posted_at"]), (True, common.iso(first)))
        s = self.dedup(stored("a", excerpt=DATA_JOB, sources=[source("workday", "R1", NOW - timedelta(days=10)), source("linkedin", 1, NOW - timedelta(hours=5))]))
        self.assertFalse(self.publish(s)[0]["reposted"])

    def test_digest_puts_reposts_last_and_names_a_role_once(self):
        s = self.dedup(stored("a", title="Vice President, Python Analytics", excerpt=DATA_JOB, tools=["Python", "SQL", "SAS", "Tableau"], sources=[source("workday", "R1", NOW - timedelta(days=40)), source("linkedin", 1, NOW - timedelta(hours=5))]),
                       stored("b", title="Director Audit", company_key="x", excerpt=AUDIT_JOB, sources=[source("linkedin", 2, NOW - timedelta(hours=9))]))
        jobs = self.publish(s)
        self.assertEqual([j["id"] for j in jobs], ["a", "b"])                     # by score alone the repost would lead
        self.assertEqual(common.load_json(common.DATA / "digest.json")["ids"], ["b", "a"])
        from scanner.digest import write_digest
        twin = {**jobs[1], "id": "c"}
        write_digest([*jobs, twin], common.load_json(common.DATA / "status.json"), SCORING, NOW)
        self.assertEqual(len(common.load_json(common.DATA / "digest.json")["ids"]), 2)

    def test_linkedin_url_canonicalization(self):
        expected = "https://www.linkedin.com/jobs/view/4498910774"
        for raw in (
            "https://in.linkedin.com/jobs/view/vp-analytics-at-citi-4498910774/?trk=abc",
            "https://www.linkedin.com/jobs/view/4498910774?refId=x&trackingId=y#top",
            "https://uk.linkedin.com/jobs/view/4498910774/",
        ):
            self.assertEqual(common.norm_url(raw), expected, raw)

    def test_alt_role_keys_preserved_on_mutation_and_absorb(self):
        # Generic job first stored without excerpt gets role_key barclays|generic|g1; enriching it must keep the old role_key.
        s = self.dedup(stored("g1", title="Vice President", excerpt="", sources=[source("linkedin", 10)]))
        self.assertEqual(s.archive["jobs"]["g1"]["role_key"], "barclays|generic|g1")
        s.archive["jobs"]["g1"]["excerpt"] = DATA_JOB
        s.dedup_archive()
        rk_after = s.archive["jobs"]["g1"]["role_key"]
        self.assertNotEqual(rk_after, "barclays|generic|g1")
        self.assertIn("barclays|generic|g1", s.archive["jobs"]["g1"]["alt_role_keys"])
        # Merging another job with its own role_key keeps that absorbed role_key too, and second pass is idempotent.
        s.archive["jobs"]["g2"] = stored("g2", title="Vice President", first_seen="2026-12-02T00:00:00Z", excerpt=DATA_JOB, sources=[source("indeed", 11)], role_key="barclays|generic|oldhash")
        s.dedup_archive()
        job = s.archive["jobs"]["g1"]
        self.assertIn("barclays|generic|g1", job["alt_role_keys"])
        self.assertIn("barclays|generic|oldhash", job["alt_role_keys"])
        before = json.dumps(s.archive["jobs"], sort_keys=True)
        self.assertEqual((s.dedup_archive(), json.dumps(s.archive["jobs"], sort_keys=True)), (0, before))
        out, = self.publish(s)
        self.assertIn("barclays|generic|g1", out["alt_role_keys"])
        self.assertIn("barclays|generic|oldhash", out["alt_role_keys"])


class FakeLinkedIn:
    """Answers like the logged-out search: newest first, ten to a page, and a refusal once `limit` requests were made.

    Jobs are (id, hours old, title, employer LinkedIn id or None, company).
    """
    def __init__(self, jobs, limit=10**9):
        self.jobs, self.limit, self.requests, self.asked = sorted(jobs, key=lambda j: j[1]), limit, 0, []

    def get(self, url, params=None, **kw):
        self.requests += 1
        if self.requests > self.limit:
            raise common.Throttled("HTTP 429")
        self.asked.append(params)
        ids = set(params["f_C"].split(",")) if params.get("f_C") else None
        hits = [j for j in self.jobs if j[1] * 3600 <= int(params["f_TPR"][1:]) and (ids is None or j[3] in ids)]
        page = hits[params["start"]: params["start"] + 10]
        card = '<li><div data-entity-urn="urn:li:jobPosting:{}"><h3 class="base-search-card__title">{}</h3><h4 class="base-search-card__subtitle">{}</h4><span class="job-search-card__location">Pune, India</span><time>{} hours ago</time></div></li>'
        return types.SimpleNamespace(status_code=200, text="".join(card.format(j[0], j[2], j[4], int(j[1])) for j in page))


class PlanTests(unittest.TestCase):
    def setUp(self):
        waits = unittest.mock.patch("time.sleep")
        waits.start()
        self.addCleanup(waits.stop)

    def scan(self, jobs=(), limit=10**9, **archive):
        s = scan()
        s.archive.update(archive)
        s.li_http = FakeLinkedIn(jobs, limit)
        return s

    @staticmethod
    def run_all(s, queries):
        with common.Budget(3600) as budget:
            s.run_linkedin(queries, budget)
        plan.remember(s.archive, s.queries, s.started)

    def test_every_search_and_employer_is_planned_once(self):
        s = self.scan()
        found = s.linkedin_plan()
        self.assertEqual(len({q["id"] for q in found}), len(found))
        self.assertEqual({q["id"] for q in found if q["kind"] == "skill"}, {q["id"] for q in SEARCH["linkedin"]["skill_queries"]})
        members = [m for q in found for m in q.get("employer_ids", [])]
        self.assertEqual(len(set(members)), len(members))
        self.assertTrue({e["id"] for e in EMPLOYERS["employers"] if e["linkedin_ids"]} <= set(members))
        for q in found:
            self.assertEqual(len(q.get("company_ids", [])), len(set(q.get("company_ids", []))))
            self.assertLessEqual(len(q.get("employer_ids", [])), SEARCH["linkedin"]["group_size"])

    def test_employers_without_an_id_take_turns(self):
        s, seen = self.scan(), set()
        for turn in range(SEARCH["linkedin"]["rotate"]):
            found = s.linkedin_plan()
            seen |= {m for q in found for m in q.get("employer_ids", [])}
            plan.remember(s.archive, [{**q, "state": "ok", "window_hours": 30, "at": f"2026-12-2{turn}T00:00:00Z"} for q in found], s.started)
        self.assertEqual(len(seen), len(EMPLOYERS["employers"]))

    def test_parts_cover_the_plan_in_order(self):
        found = self.scan().linkedin_plan()
        parts = [plan.part(found, n, 4) for n in (1, 2, 3, 4)]
        self.assertEqual([q["id"] for p in parts for q in p], [q["id"] for q in found])
        cost = [sum(q["max_pages"] for q in p) for p in parts]
        self.assertLess(max(cost) - min(cost), 13)

    def test_window_reaches_back_to_the_last_answer(self):
        at = lambda h: common.iso(NOW - timedelta(hours=h - 0.1))  # noqa: E731
        self.assertEqual([plan.hours_back(x, NOW, 30, 72) for x in (None, at(4), at(20), at(400))], [30, 7, 23, 72])

    def test_missed_searches_go_first_then_the_productive_ones(self):
        ok = common.iso(NOW - timedelta(hours=4))
        memory = {q["id"]: {"ok_at": ok, "missed": 0, "yield": 0.1} for q in SEARCH["linkedin"]["skill_queries"]}
        memory["S20"]["missed"], memory["S30"]["missed"], memory["S11"]["yield"] = 2, 1, 5
        order = [q["id"] for q in self.scan(searches=memory).linkedin_plan() if q["kind"] == "skill"]
        self.assertEqual(order[:3], ["S20", "S30", "S11"])

    def test_busy_employers_search_alone_and_shared_windows_fit_the_oldest(self):
        named = [e for e in EMPLOYERS["employers"] if e["linkedin_ids"]]
        busy, late = named[0], named[5]
        learned = {e["id"]: {"per_day": 0.2, "searched_at": common.iso(NOW - timedelta(hours=3.9))} for e in named}
        learned[busy["id"]]["per_day"], learned[late["id"]]["searched_at"] = 9, common.iso(NOW - timedelta(hours=19.9))
        found = self.scan(learned=learned).linkedin_plan()
        of = lambda e: next(q for q in found if e["id"] in q.get("employer_ids", []))  # noqa: E731
        self.assertEqual((of(busy)["employer_ids"], of(busy)["hours"]), ([busy["id"]], 7))
        self.assertGreater(len(of(late)["employer_ids"]), 1)
        self.assertEqual(of(late)["hours"], 23)

    def test_shared_search_credits_each_employer(self):
        a, b = [e for e in EMPLOYERS["employers"] if e["linkedin_ids"]][:2]
        jobs = [(1, 1, "Vice President, SQL", a["linkedin_ids"][0]["id"], a["name"]), (2, 2, "Data Analyst", a["linkedin_ids"][0]["id"], a["name"]), (3, 3, "Director, Risk", b["linkedin_ids"][0]["id"], b["name"])]
        s = self.scan(jobs)
        q = next(q for q in s.linkedin_plan() if a["id"] in q.get("employer_ids", []))
        self.assertIn(b["id"], q["employer_ids"])
        self.run_all(s, [q])
        self.assertEqual(s.queries[0]["per_employer"], {a["id"]: {"returned": 2, "fresh": 1}, b["id"]: {"returned": 1, "fresh": 1}})
        self.assertGreater(s.archive["learned"][a["id"]]["per_day"], s.archive["learned"][b["id"]]["per_day"])
        self.assertEqual({o["via"] for o in s.observations}, {f"C{e['n']:03d}" for e in (a, b)})
        self.assertEqual(s.li_http.requests, 1)                       # a short page is the last one

    def test_a_busy_employer_does_not_hide_the_others(self):
        busy, quiet = [e for e in EMPLOYERS["employers"] if e["linkedin_ids"]][:2]
        jobs = [(n, n / 10, "Vice President, SQL", busy["linkedin_ids"][0]["id"], busy["name"]) for n in range(1, 200)] + [(900, 25, "Director, Risk", quiet["linkedin_ids"][0]["id"], quiet["name"])]
        s = self.scan(jobs)
        of = lambda e: next(q for q in s.linkedin_plan() if e["id"] in q.get("employer_ids", []))  # noqa: E731
        self.run_all(s, [of(busy)])
        self.assertTrue(s.queries[0]["capped"])
        self.assertNotIn("900", {o["job_id"] for o in s.observations})
        self.assertEqual((of(busy)["employer_ids"], busy["id"] in of(quiet)["employer_ids"], of(quiet)["hours"]), ([busy["id"]], False, 30))
        self.run_all(s, [of(quiet)])
        self.assertIn("900", {o["job_id"] for o in s.observations})

    def skill(self, s, name="S01"):
        return next(q for q in s.linkedin_plan() if q["id"] == name)

    def test_stops_when_a_page_holds_nothing_new(self):
        jobs = [(n, n / 10, "Vice President, SQL", None, f"Firm {n}") for n in range(1, 300)]           # ten an hour
        ok = {"S01": {"ok_at": common.iso(NOW - timedelta(hours=1))}}
        s = self.scan(jobs, searches=ok)
        s.archive["checked"] = {f"https://www.linkedin.com/jobs/view/{n}": common.iso(NOW) for n in range(10, 300)}
        self.run_all(s, [self.skill(s)])
        self.assertLessEqual(s.li_http.requests, 4)                   # it could have read four hours of listings, six pages at most
        self.assertTrue(set(range(1, 10)) <= {int(o["job_id"]) for o in s.observations})
        s = self.scan(jobs, searches=ok)                              # the same, but nothing was stored before: read on
        self.run_all(s, [self.skill(s)])
        self.assertGreaterEqual(s.li_http.requests, 4)

    def test_rate_limit_keeps_the_pages_already_read(self):
        jobs = [(n, n / 10, "Vice President, SQL", None, f"Firm {n}") for n in range(1, 100)]
        s = self.scan(jobs, limit=3)
        self.run_all(s, [self.skill(s)])
        self.assertEqual((s.queries[0]["state"], s.queries[0]["returned"], len(s.observations)), ("throttled", 30, 30))
        self.assertEqual([p["start"] for p in s.li_http.asked], [0, 10, 20])                             # page one was asked for once
        self.assertEqual(s.archive["searches"]["S01"], {"missed": 1})
        s.li_http = FakeLinkedIn(jobs)                                # it goes first, and further back, next time
        self.assertEqual((s.linkedin_plan()[0]["id"], s.linkedin_plan()[0]["hours"]), ("S01", 30))

    def test_left_out_titles_travel_to_the_status_page(self):
        a, b = scan(), pipeline.Scan(types.SimpleNamespace(full=False, max_queries=0, max_details=5))
        a.keep(listing("indeed", 1, title="DGM - MIS"), a.started, None, "I01")
        a.keep(listing("indeed", 2, title="Data Analyst"), a.started, None, "I01")
        path = Path(_tmp) / "left.json"
        a.write_shard(path, "boards")
        b.read_shards(str(path))
        b.publish()
        group, = common.load_json(common.DATA / "status.json")["left_out"]
        self.assertEqual((group["kind"], group["count"], group["with_tool"], group["examples"][0]["title"]), ("General Manager, DGM, AGM", 1, 1, "DGM - MIS"))


class FakeSite:
    """Stands in for portals.Client: answers from a dictionary of address -> text, or a function of the address."""
    date_order = ""

    def __init__(self, pages, known=()):
        self.pages, self.asked, self._known = pages, [], set(known)

    def known(self, url):
        return url in self._known

    def request(self, url, payload=None):
        self.asked.append(url)
        text = self.pages(url) if callable(self.pages) else self.pages[url]
        return types.SimpleNamespace(text=text, json=lambda: json.loads(text))


class ReaderTests(unittest.TestCase):
    TODAY = portals.now_utc().date().isoformat()
    OLD = (portals.now_utc() - timedelta(days=20)).date().isoformat()

    def read(self, kind, url, site):
        rows = []
        _, status = portals.vendor(url, "Acme", site, rows.append, kind=kind)
        return status, [r for r in rows if not r.get("left_out")], [r for r in rows if r.get("left_out")]

    @staticmethod
    def posting(title, city, country, day):
        data = {"@type": "JobPosting", "title": title, "datePosted": day, "description": "SQL and Python. " * 20, "jobLocation": {"address": [{"addressLocality": city, "addressCountry": {"name": country}}]}}
        return f'<script type="application/ld+json">{json.dumps(data)}</script>'

    def test_phenom_reads_newest_first_and_stops_at_old_jobs(self):
        def job(n, title, day, country="India"):
            return {"jobSeqNo": f"J{n}", "title": title, "country": country, "cityStateCountry": f"Pune, {country}", "postedDate": day + "T00:00:00.000+0000", "jobId": n}
        listing = [job(1, "Vice President, Risk", self.TODAY), job(2, "Data Analyst", self.TODAY), job(3, "Director, Data", self.TODAY, "France"), job(4, "Plant Head", self.TODAY)] + [job(n, "Director, Old", self.OLD) for n in range(5, 40)]

        def answer(url):
            if "/job/" in url:
                return 'x phApp.ddo = ' + json.dumps({"jobDetail": {"data": {"job": {"description": "<p>Python</p>"}}}}) + "; phApp.y = 1"
            at = int(re.search(r"from=(\d+)", url)[1])
            self.assertNotIn("&s=", url)                  # that parameter switches the sort order off
            return 'phApp.ddo = ' + json.dumps({"eagerLoadRefineSearch": {"status": 200, "totalHits": len(listing), "data": {"jobs": listing[at: at + 10]}}}) + ";"
        site = FakeSite(answer)
        status, rows, left = self.read("phenom", "https://careers.acme.com/global/en", site)
        self.assertEqual((status, [r["title"] for r in rows], [r["title"] for r in left]), ("recent_postings_complete", ["Vice President, Risk"], ["Plant Head"]))
        self.assertEqual((rows[0]["description"], rows[0]["location"], len(site.asked)), ("Python", "Pune, India", 3))

    def test_sitemap_opens_only_senior_jobs_that_may_be_in_india(self):
        root = "https://jobs.acme.com"
        paths = ["/job/mumbai/vice-president-risk/12/34", "/job/new-york/vice-president-risk/12/35", "/job/pune/analyst/12/36", "/en/about-us/our-story"]
        pages = {f"{root}/sitemap.xml": "<sitemapindex><loc>https://jobs.acme.com/jobs.xml</loc></sitemapindex>",
                 f"{root}/jobs.xml": "<urlset>" + "".join(f"<url><loc>{root}{p}</loc></url>" for p in paths) + "</urlset>",
                 root + paths[0]: self.posting("Vice President, Risk", "Mumbai", "India", self.TODAY)}
        status, rows, _ = self.read("sitemap", f"{root}/sitemap.xml", FakeSite(pages))
        self.assertEqual((status, [(r["title"], r["location"]) for r in rows]), ("exhausted_published_feed", [("Vice President, Risk", "Mumbai, India")]))

    def test_sitemap_reads_one_language_and_works_through_a_backlog(self):
        root = "https://jobs.acme.com"
        locs = [f"{root}/{lang}/jobs/r-{n}/director-data-{n}/" for lang in ("fr-ca", "india-en", "en") for n in range(5)]
        pages = {f"{root}/sitemap.xml": "".join(f"<url><loc>{u}</loc><lastmod>2026-12-0{i % 5 + 1}</lastmod></url>" for i, u in enumerate(locs))}
        pages.update({u: self.posting("Director, Data", "Paris", "France", self.TODAY) for u in locs})
        with unittest.mock.patch.object(portals, "MAX_NEW_PAGES", 2):
            site = FakeSite(pages)
            status, _, _ = self.read("sitemap", f"{root}/sitemap.xml", site)
            self.assertEqual((status, site.asked[1:]), ("backlog_continues_next_scan", [f"{root}/en/jobs/r-{n}/director-data-{n}/" for n in (4, 3)]))
            site = FakeSite(pages, known=[u for u in locs if not u.endswith("-0/")])
            self.assertEqual((self.read("sitemap", f"{root}/sitemap.xml", site)[0], len(site.asked)), ("exhausted_published_feed", 2))

    def test_sitemap_passes_over_a_few_broken_pages(self):
        root = "https://jobs.acme.com"
        locs = [f"{root}/job/mumbai/director-data/1/{n}" for n in range(9)]

        def answer(broken, code):
            def respond(url):
                if url.endswith("sitemap.xml"):
                    return "".join(f"<url><loc>{u}</loc></url>" for u in locs)
                if locs.index(url) < broken:
                    raise portals.requests.HTTPError(response=types.SimpleNamespace(status_code=code))
                return self.posting("Director, Data", "Mumbai", "India", self.TODAY)
            return respond
        for broken, code, expected in ((2, 500, ("2 job pages failed", 7)), (2, 404, ("exhausted_published_feed", 7))):
            status, rows, _ = self.read("sitemap", f"{root}/sitemap.xml", FakeSite(answer(broken, code)))
            self.assertEqual((status, len(rows)), expected)
        for broken, code in ((6, 500), (1, 403)):
            self.assertRaises(portals.requests.HTTPError, self.read, "sitemap", f"{root}/sitemap.xml", FakeSite(answer(broken, code)))

    def test_page_without_structured_data(self):
        page = '<h1>Director - Credit</h1><b>Job Location:</b><i>Mumbai, IND</i><b>Posting Start Date:</b><i>10/12/2026</i><main>' + "Uses SQL daily. " * 30 + "</main>"
        site, rows = FakeSite({"https://a.com/job/1": page}), []
        site.date_order = "dmy"
        portals.read_page("https://a.com/job/1", "Acme", site, rows)
        self.assertEqual([rows[0][k] for k in ("title", "location", "date_posted")], ["Director - Credit", "Mumbai, IND", "2026-12-10"])
        self.assertIn("SQL", rows[0]["description"])
        self.assertEqual([portals.day_from(x, o) for x, o in (("12/27/26", "mdy"), ("27/12/2026", "dmy"), ("10/12/2026", ""), ("soon", "dmy"))], ["2026-12-27", "2026-12-27", "", ""])

    def test_avature_follows_pages(self):
        base = "https://careers.acme.com/en/careers/SearchJobs/India"
        card = '<article class="article--result"><a href="https://careers.acme.com/en/careers/JobDetail?jobId={}">{}</a><p>{}</p></article>'
        pages = {base: card.format(1, "Associate Director, Data", "Gurugram Office") + card.format(2, "Director, Data", "London") + f'<a href="{base}/?jobOffset=2">2</a>', f"{base}/?jobOffset=2": card.format(3, "Analyst", "Pune"),
                 "https://careers.acme.com/en/careers/JobDetail?jobId=1": '<h1>Join us</h1><div class="article__content">' + "Tableau. " * 40 + "</div>"}
        status, rows, _ = self.read("avature", base, FakeSite(pages))
        self.assertEqual((status, [(r["title"], r["location"]) for r in rows]), ("exhausted_published_feed", [("Associate Director, Data", "Gurugram Office")]))

    def test_smartrecruiters_keeps_india(self):
        def job(n, title, country, day):
            return {"name": title, "releasedDate": day + "T09:15:00.000Z", "location": {"country": country}, "shortLocation": "Pune, India", "applyUrl": f"https://jobs.smartrecruiters.com/Acme/{n}?x=1"}
        found = {"totalFound": 3, "content": [job(1, "Director, Data", "in", self.TODAY), job(2, "Director, Data", "fr", self.TODAY), job(3, "Director, Data", "in", self.OLD)]}
        site = FakeSite(lambda url: json.dumps(found) if "/sr-jobs/search" in url else self.posting("Director, Data", "Pune", "India", self.OLD))
        status, rows, _ = self.read("smartrecruiters", "https://jobs.smartrecruiters.com/?company=Acme", site)
        self.assertEqual((status, [r["job_url"] for r in rows], rows[0]["date_posted"][:10]), ("exhausted_published_feed", ["https://jobs.smartrecruiters.com/Acme/1"], self.TODAY))

    def test_peoplestrong_reads_one_unit_of_a_group(self):
        def job(n, title, unit):
            return {"jobTitle": title, "jobPostedDate": self.TODAY, "locationHierarchyComplete": "India>West>Mumbai", "organizationUnitComplete": unit, "jobDetailUrl": f"https://acme.peoplestrong.com/job/detail/A{n}", "jobCode": f"A/{n}"}
        found = {"totalRecords": 3, "response": [job(1, "Vice President, Risk", "Financial Services>Risk"), job(2, "Vice President, Kilns", "Cement"), job(3, "Clerk", "Financial Services")]}
        site = FakeSite(lambda url: json.dumps({"response": {"jobDescription": "<p>SAS</p>"}} if "/cp/job/A1/" in url else found))
        status, rows, _ = self.read("peoplestrong", "https://acme.peoplestrong.com/job/joblist?unit=Financial+Services", site)
        self.assertEqual((status, [(r["title"], r["description"], r["location"]) for r in rows]), ("exhausted_published_feed", [("Vice President, Risk", "SAS", "Mumbai, West, India")]))

    def test_deutsche_bank(self):
        item = {"MatchedObjectDescriptor": {"PositionID": "77", "PositionTitle": "Risk Lead, AVP", "PositionLocation": [{"CityName": "Pune"}], "PublicationStartDate": self.TODAY}}
        site = FakeSite(lambda url: json.dumps({"html": "<b>Python</b>"} if "jobhtml" in url else {"SearchResult": {"SearchResultCountAll": 1, "SearchResultItems": [item]}}))
        status, rows, _ = self.read("deutsche", "https://careers.db.com/", site)
        self.assertEqual((status, rows[0]["location"], rows[0]["description"]), ("exhausted_published_feed", "Pune, India", "Python"))
        self.assertIn("77", common.norm_url(rows[0]["job_url"]))      # the part after # is dropped, so the number must also stand before it

    def client(self, answers, **kw):
        """A real Client whose session answers from {address: (status, text, headers)}."""
        c = portals.Client(["https://a.com", "https://b.com"], portals.time.monotonic() + 600, **kw)
        asked = []

        def respond(method, url, **_):
            asked.append(url)
            status, text, headers = answers.get(url, (404, "", {}))
            r = portals.requests.Response()
            r.status_code, r._content, r.url = status, text.encode(), url
            r.headers.update(headers)
            return r
        c.session.request, c.allowed = respond, lambda url: portals.urlparse(url).hostname
        return c, asked

    def test_robots_answers(self):
        with unittest.mock.patch("time.sleep"):
            c, _ = self.client({"https://a.com/robots.txt": (301, "", {"Location": "https://b.com/robots.txt"}), "https://b.com/robots.txt": (200, "User-agent: *\nDisallow: /x", {}), "https://a.com/y": (200, "ok", {}),
                                "https://api.ashbyhq.com/robots.txt": (401, "Unauthorized", {}), "https://api.ashbyhq.com/posting-api/job-board/z": (200, "{}", {}), "https://c.com/robots.txt": (401, "", {})})
            self.assertEqual(c.request("https://a.com/y").text, "ok")
            self.assertRaises(PermissionError, c.request, "https://a.com/x")
            self.assertEqual(c.request("https://api.ashbyhq.com/posting-api/job-board/z").status_code, 200)
            self.assertRaises(PermissionError, c.request, "https://c.com/jobs")

    def test_a_vendor_that_refuses_everyone_is_not_asked_again_and_again(self):
        hosts = [f"t{n}.wd1.myworkdayjobs.com" for n in range(6)]
        with unittest.mock.patch("time.sleep"):
            c, asked = self.client({f"https://{h}/robots.txt": (429, "", {}) for h in hosts})
            for h in hosts:
                self.assertRaises(portals.RateLimited, c.request, f"https://{h}/jobs")
        self.assertEqual([sum(h in u for u in asked) for h in hosts], [3, 3, 3, 1, 1, 1])

    def test_employers_of_one_vendor_take_turns_and_shared_sites_are_split(self):
        site = "https://{}.wd1.myworkdayjobs.com/Jobs"
        employers = [{"id": x, "name": x, "portal_url": site.format(x), **extra} for x, extra in (("a", {}), ("b", {"title_has": "Wyman"}), ("c", {"title_lacks": "Wyman"}))]
        order = []

        def read(entry, client, emit):
            order.append(entry["id"])
            emit({"title": "Oliver Wyman - Director", "job_url": "x"})
            emit({"title": "Director", "job_url": "y"})
            return {"state": "ok", "returned": 2}
        with unittest.mock.patch.object(portals, "read_employer", read):
            rows, _ = portals.scan(employers, 1, lambda u: False, log=lambda *a, **k: None, last_read={"a": "2026-12-27", "b": "2026-12-20"})
        self.assertEqual(order, ["c", "b", "a"])
        self.assertEqual([(r["employer_id"], r["job_url"]) for r in rows], [("c", "y"), ("b", "x"), ("a", "x"), ("a", "y")])

    def test_an_empty_failed_feed_is_a_gap(self):
        entry = {"id": "a", "name": "A", "portal_url": "https://a.com/sitemap.xml", "portal_type": "sitemap"}
        site = FakeSite({"https://a.com/sitemap.xml": "<html>moved</html>"})
        site.guard = lambda: None
        self.assertEqual(portals.read_employer(entry, site, print)["state"], "error")

    def test_a_job_abroad_is_opened_once(self):
        for kind, remembered in (("sitemap", ["https://a.com/job/1"]), ("greenhouse", [])):      # only site maps hide the place until the page is opened
            s = scan()
            row = {"job_url": "https://a.com/job/1", "title": "Director, Data", "location": "Paris, France", "employer_id": EMPLOYERS["employers"][0]["id"], "seen_at": s.started}
            with unittest.mock.patch.object(portals, "scan", lambda *a, **k: ([row], {})), unittest.mock.patch.object(portals, "system", lambda e: kind):
                s.run_portals(1)
            self.assertEqual((s.observations, list(s.archive["checked"])), ([], remembered))

    def test_every_employer_has_a_feed_or_a_reason(self):
        for e in EMPLOYERS["employers"]:
            self.assertNotEqual(bool(e["portal_url"] or e["read_careers"]), bool(e.get("feed_note")), e["name"])
            self.assertIn(e.get("portal_type", "phenom"), portals.READERS)
            self.assertIn(portals.system(e), pipeline.PLATFORM_OF)


class SiteTests(unittest.TestCase):
    def test_page_points_at_this_repository(self):
        page = (ROOT / "site/index.html").read_text(encoding="utf-8")
        for name in ("core.js", "views.js", "app.js", "styles.css"):
            self.assertIn(name, page)
            self.assertTrue((ROOT / "site" / name).exists())
        self.assertIn('content="vp-director-job-dashboard"', page)


class LinkedInResilienceTests(unittest.TestCase):
    def setUp(self):
        waits = unittest.mock.patch("time.sleep")
        waits.start()
        self.addCleanup(waits.stop)

    def test_intermittent_throttle_with_progress_completes_ok(self):
        # Hits 429 before page 1, after page 1, and after page 2, then finishes all 40 jobs cleanly.
        jobs = [(n, n / 10, "Vice President, SQL", None, f"Firm {n}") for n in range(1, 41)]
        base = FakeLinkedIn(jobs)
        fail_on = {1, 3, 5}
        calls = {"n": 0}

        class FlakyLinkedIn:
            def get(self, url, params=None, **kw):
                calls["n"] += 1
                if calls["n"] in fail_on:
                    raise common.Throttled("HTTP 429")
                return base.get(url, params=params, **kw)

        s = scan()
        s.li_http = FlakyLinkedIn()
        q = next(x for x in s.linkedin_plan() if x["id"] == "S01")
        with common.Budget(3600) as budget:
            s.run_linkedin([q], budget)
        self.assertEqual(s.queries[0]["state"], "ok")
        self.assertEqual(s.queries[0]["returned"], 40)
        self.assertEqual(s.guard.strikes, 0)
        self.assertFalse(s.guard.aborted)
        self.assertEqual(s.guard.events, 3)

    def test_partial_progress_does_not_strike_but_zero_progress_aborts(self):
        guard = linkedin.ThrottleGuard(waits=(1,), cooloff=10, max_strikes=2, max_retries=1)
        budget = common.Budget(600).start()
        # Partial progress never increments strikes or aborts.
        for _ in range(4):
            count = [0]

            def partial():
                if count[0] == 0:
                    count[0] += 10
                raise common.Throttled("HTTP 429")

            self.assertIsNone(guard.run(partial, budget, progress=lambda c=count: c[0]))
            self.assertEqual(guard.strikes, 0)
            self.assertFalse(guard.aborted)

        # Consecutive zero-progress failures cool off once, then abort after max_strikes more.
        def always_blocked():
            raise common.Throttled("HTTP 429")

        self.assertIsNone(guard.run(always_blocked, budget, progress=lambda: 0))
        self.assertEqual((guard.strikes, guard.cooled, guard.aborted), (1, False, False))
        self.assertIsNone(guard.run(always_blocked, budget, progress=lambda: 0))
        self.assertEqual((guard.strikes, guard.cooled, guard.aborted), (0, True, False))
        self.assertIsNone(guard.run(always_blocked, budget, progress=lambda: 0))
        self.assertEqual((guard.strikes, guard.cooled, guard.aborted), (1, True, False))
        self.assertIsNone(guard.run(always_blocked, budget, progress=lambda: 0))
        self.assertTrue(guard.aborted)

    def test_http_accept_header_stateless_and_adaptive_pacing(self):
        http = common.Http(min_gap=4.5, max_gap=7.5, stateless=True)
        self.assertIn("text/html", http.session.headers["Accept"])
        http.session.cookies.set("li_at", "dummy", domain="www.linkedin.com")
        resp = types.SimpleNamespace(status_code=200, headers={}, text="ok")
        seen_cookies = []

        def fake_request(method, url, timeout=25, **kwargs):
            seen_cookies.append(len(http.session.cookies))
            return resp

        with unittest.mock.patch.object(http.session, "request", side_effect=fake_request):
            http.get("https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search")
        self.assertEqual(seen_cookies, [0])

        # slow_down clears cookies and widens up to cap.
        http.session.cookies.set("bcookie", "v1", domain="www.linkedin.com")
        for _ in range(20):
            http.slow_down()
        self.assertEqual(len(http.session.cookies), 0)
        self.assertEqual((http.min_gap, http.max_gap), (8.0, 13.0))

        # ease_up returns gently toward baseline floor.
        for _ in range(30):
            http.ease_up()
        self.assertEqual((http.min_gap, http.max_gap), (4.5, 7.5))

        # set_floor raises the floor and prevents ease_up from dropping below it.
        http.set_floor(6.5, 10.5)
        self.assertEqual((http.min_gap, http.max_gap), (6.5, 10.5))
        http.ease_up()
        self.assertEqual((http.min_gap, http.max_gap), (6.5, 10.5))

    def test_prior_guard_aborted_starts_shard_in_cautious_mode(self):
        out = Path(_tmp) / "cautious-shard.json"
        args = types.SimpleNamespace(
            rescore=False, full=False, max_queries=2, max_details=0, no_secondary=True,
            linkedin_minutes=10, detail_minutes=1, portal_minutes=1, indeed_minutes=1,
            slice="1/1", linkedin_out=out, boards_out=None, shards_in=None,
        )
        # Fresh VM answers: cautious mode still runs and succeeds.
        s = pipeline.Scan(args)
        jobs = [(1, 1, "Vice President, SQL", None, "Firm 1")]
        real_http = s.li_http
        fake = FakeLinkedIn(jobs)

        class AnsweringHttp:
            def __init__(self, wrapped):
                self.wrapped = wrapped
                self.requests = 0

            def __getattr__(self, name):
                return getattr(self.wrapped, name)

            def get(self, url, params=None, **kw):
                self.requests += 1
                return fake.get(url, params=params, **kw)

        s.li_http = AnsweringHttp(real_http)
        with unittest.mock.patch.dict(os.environ, {"LINKEDIN_PRIOR_GUARD": json.dumps({"aborted": True})}):
            s.run()
        self.assertGreaterEqual(s.li_http.min_gap, 6.5)
        self.assertTrue(s.guard.cooled)
        self.assertEqual(s.guard.max_strikes, 2)
        self.assertFalse(s.guard.aborted)
        self.assertEqual(sum(q["state"] == "ok" for q in s.queries), 4)

        # Fresh VM also blocked: cautious mode aborts after 2 zero-progress queries.
        args2 = types.SimpleNamespace(**{**vars(args), "max_queries": 2, "linkedin_out": Path(_tmp) / "cautious-blocked.json"})
        s2 = pipeline.Scan(args2)
        s2.li_http = FakeLinkedIn([], limit=0)
        with unittest.mock.patch.dict(os.environ, {"LINKEDIN_PRIOR_GUARD": json.dumps({"aborted": True})}):
            s2.run()
        self.assertTrue(s2.guard.aborted)
        self.assertEqual(sum(q["state"] == "throttled" for q in s2.queries), 2)
        self.assertEqual(sum(q["state"] == "skipped_throttled" for q in s2.queries), 2)

    def test_refresh_company_ids_ignores_shard1_guard_abort(self):
        s = scan()
        s.guard.aborted = True
        s.detail_guard.aborted = False
        with unittest.mock.patch.object(linkedin, "resolve_company_ids", return_value=[{"id": "999", "name": "Test Co"}]) as mock_res:
            stats = s.refresh_company_ids(common.Budget(60).start(), limit=1)
        self.assertEqual(stats["attempted"], 1)
        self.assertEqual(mock_res.call_count, 1)

    def test_public_search_single_request_and_authwall_checks(self):
        card = '<li><div data-entity-urn="urn:li:jobPosting:{0}"><h3 class="base-search-card__title">VP Data</h3><h4 class="base-search-card__subtitle">Bank {0}</h4><span class="job-search-card__location">Mumbai, India</span><time>2 hours ago</time></div></li>'

        class StubHttp:
            def __init__(self, responses):
                self.responses = list(responses)
                self.calls = []

            def get(self, url, params=None, **kw):
                self.calls.append((url, params))
                return self.responses.pop(0)

        budget = common.Budget(60).start()
        # 60 cards in 1 request sets capped=True and never hits SEARCH_API.
        html60 = '<ul class="jobs-search__results-list">' + "".join(card.format(i) for i in range(1, 61)) + '</ul>'
        h60 = StubHttp([types.SimpleNamespace(status_code=200, text=html60, url=linkedin.PUBLIC_SEARCH)])
        cards, st = linkedin.search(h60, "VP Python", "India", 86400, 4, budget)
        self.assertEqual((len(h60.calls), h60.calls[0][0], len(cards), st["state"], st["capped"]), (1, linkedin.PUBLIC_SEARCH, 60, "ok", True))

        # 12 cards on PUBLIC_SEARCH completes in 1 request with capped=False.
        html12 = '<ul class="jobs-search__results-list">' + "".join(card.format(i) for i in range(1, 13)) + '</ul>'
        h12 = StubHttp([types.SimpleNamespace(status_code=200, text=html12, url=linkedin.PUBLIC_SEARCH)])
        cards12, st12 = linkedin.search(h12, "VP", "India", 86400, 4, budget)
        self.assertEqual((len(h12.calls), len(cards12), st12["state"], st12["capped"]), (1, 12, "ok", False))

        # Genuine 0-result public search page containing navbar "Sign in to LinkedIn" is ok, not Throttled.
        empty = '<div class="jobs-search-no-results">Sign in to LinkedIn to save</div>'
        h0 = StubHttp([types.SimpleNamespace(status_code=200, text=empty, url=linkedin.PUBLIC_SEARCH)])
        cards0, st0 = linkedin.search(h0, "rare", "India", 86400, 4, budget)
        self.assertEqual((cards0, st0["state"], st0["returned"]), ([], "ok", 0))

        # Redirect to /authwall raises Throttled.
        hr = StubHttp([types.SimpleNamespace(status_code=200, text=html12, url="https://www.linkedin.com/authwall?trk=foo")])
        with self.assertRaises(common.Throttled):
            linkedin.search(hr, "VP", "India", 86400, 4, budget)

        # Authwall-only HTML without search results markers raises Throttled.
        ha = StubHttp([types.SimpleNamespace(status_code=200, text="<html>Sign in to LinkedIn</html>", url=linkedin.PUBLIC_SEARCH)])
        with self.assertRaises(common.Throttled):
            linkedin.search(ha, "VP", "India", 86400, 4, budget)

    def test_portal_covered_employers_skip_linkedin_company_search(self):
        self.assertEqual(plan.part([], 1, 3), [])
        fresh_emp = next(e for e in EMPLOYERS["employers"] if not e.get("grade_in_description"))
        grade_emp = next(e for e in EMPLOYERS["employers"] if e.get("grade_in_description"))
        stale_emp = next(e for e in EMPLOYERS["employers"] if e["id"] != fresh_emp["id"] and not e.get("grade_in_description"))
        archive = {
            "jobs": {},
            "learned": {},
            "searches": {},
            "sites": {
                fresh_emp["id"]: common.iso(NOW),
                grade_emp["id"]: common.iso(NOW),
                stale_emp["id"]: common.iso(NOW - timedelta(hours=60)),
            },
        }
        covered = plan.portal_covered_ids(archive, NOW)
        self.assertIn(fresh_emp["id"], covered)
        self.assertNotIn(stale_emp["id"], covered)
        planned = plan.build(SEARCH, EMPLOYERS["employers"], archive, NOW, SCORING["windows"], full=False)
        members = {m for q in planned for m in q.get("employer_ids", [])}
        self.assertNotIn(fresh_emp["id"], members)
        self.assertIn(grade_emp["id"], members)
        self.assertIn(stale_emp["id"], members)
        full_plan = plan.build(SEARCH, EMPLOYERS["employers"], archive, NOW, SCORING["windows"], full=True)
        full_members = {m for q in full_plan for m in q.get("employer_ids", [])}
        self.assertIn(fresh_emp["id"], full_members)
        # Archive older than PORTAL_ARCHIVE_MAX_AGE_DAYS falls back to empty covered set.
        self.assertEqual(plan.portal_covered_ids(archive, NOW + timedelta(days=8)), set())

    def test_retry_shards_and_read_shards_deduplication(self):
        shard_dir = Path(_tmp) / "retry-test"
        shard_dir.mkdir(parents=True, exist_ok=True)
        prior_path = shard_dir / "linkedin-1.json"
        catchup_path = shard_dir / "catchup-1.json"
        args = types.SimpleNamespace(
            rescore=False, full=False, max_queries=2, max_details=0, no_secondary=True,
            linkedin_minutes=10, detail_minutes=1, portal_minutes=1, indeed_minutes=1,
            slice="1/1", linkedin_out=prior_path, boards_out=None, shards_in=None, retry_shards=None,
        )
        # Initial shard gets 2 ok, then hits 429 on queries 3 and 4 (remaining skipped_throttled).
        s1 = pipeline.Scan(args)
        jobs = [(1, 1, "Vice President, SQL", None, "Firm 1")]
        s1.li_http = FakeLinkedIn(jobs, limit=2)
        s1.run()
        self.assertEqual(sum(q["state"] == "ok" for q in s1.queries), 2)
        ok_initial = {q["id"] for q in s1.queries if q["state"] == "ok"}

        # Catch-up shard retries ONLY the 2 missed queries and succeeds.
        retry_args = types.SimpleNamespace(**{**vars(args), "linkedin_out": catchup_path, "retry_shards": str(shard_dir / "linkedin-*.json")})
        s2 = pipeline.Scan(retry_args)
        s2.li_http = FakeLinkedIn(jobs)
        s2.run()
        retried_ids = {q["id"] for q in s2.queries}
        self.assertEqual(len(retried_ids), 2)
        self.assertTrue(retried_ids.isdisjoint(ok_initial))
        self.assertTrue(all(q["state"] == "ok" for q in s2.queries))

        # Merging both shards keeps unique ok records and clears aborted.
        merged = pipeline.Scan(types.SimpleNamespace(**{**vars(args), "linkedin_out": None, "shards_in": str(shard_dir / "*.json")}))
        merged.read_shards(str(shard_dir / "*.json"))
        self.assertEqual(len(merged.queries), 4)
        self.assertTrue(all(q["state"] == "ok" for q in merged.queries))
        self.assertFalse(merged.guard.aborted)

        # If a skipped_throttled query remains unrecovered, aborted stays True.
        leftover_dir = Path(_tmp) / "retry-leftover"
        leftover_dir.mkdir(parents=True, exist_ok=True)
        leftover = leftover_dir / "linkedin-1.json"
        leftover.write_text(json.dumps({
            "schema": 2, "kind": "linkedin-1", "guard": {"aborted": True, "cooled": True, "strikes": 3, "events": 9},
            "requests": 3, "queries": [{"id": "S01", "kind": "skill", "state": "ok", "returned": 10}, {"id": "S02", "kind": "skill", "state": "skipped_throttled", "returned": 0}],
            "portals": {}, "phases": [], "observations": [], "seen": 0, "checked": {}, "left_out": {},
        }), encoding="utf-8")
        still = pipeline.Scan(types.SimpleNamespace(**{**vars(args), "linkedin_out": None, "shards_in": str(leftover_dir / "*.json")}))
        still.read_shards(str(leftover_dir / "*.json"))
        self.assertTrue(still.guard.aborted)

    def test_prep_retry_and_retry_ok_file_round_trip(self):
        prep_dir = Path(_tmp) / "prep-test"
        prep_dir.mkdir(parents=True, exist_ok=True)
        p1 = prep_dir / "p1-1.json"
        p2 = prep_dir / "p2-1.json"
        state1 = prep_dir / "catchup-p1.json"
        state2 = prep_dir / "catchup-p2.json"
        p3 = prep_dir / "p3-1.json"

        base_args = dict(
            rescore=False, full=False, max_queries=2, max_details=0, no_secondary=True,
            linkedin_minutes=10, detail_minutes=1, portal_minutes=1, indeed_minutes=1,
            slice="1/1", linkedin_out=None, boards_out=None, shards_in=None,
            retry_shards=None, prep_retry_in=None, prep_retry_out=None, prior_ok_file=None, retry_ok_file=None,
        )
        # Pass 1 gets 2 ok out of 4 planned queries.
        s1 = pipeline.Scan(types.SimpleNamespace(**{**base_args, "linkedin_out": p1}))
        jobs = [(1, 1, "Vice President, SQL", None, "Firm 1")]
        s1.li_http = FakeLinkedIn(jobs, limit=2)
        s1.run()
        ok1 = {q["id"] for q in s1.queries if q["state"] == "ok"}
        self.assertEqual(len(ok1), 2)

        # Prep 1 aggregates p1 into a compact ok_ids JSON.
        pipeline.Scan(types.SimpleNamespace(**{**base_args, "prep_retry_in": str(prep_dir / "p1-*.json"), "prep_retry_out": state1})).run()
        st1 = json.loads(state1.read_text(encoding="utf-8"))
        self.assertEqual(set(st1["ok_ids"]), ok1)
        self.assertEqual((st1["missed_count"], st1["planned_count"]), (2, 4))

        # Pass 2 retries only missed queries using retry_ok_file and answers 1 more.
        s2 = pipeline.Scan(types.SimpleNamespace(**{**base_args, "linkedin_out": p2, "retry_ok_file": state1}))
        s2.li_http = FakeLinkedIn(jobs, limit=1)
        s2.run()
        self.assertTrue({q["id"] for q in s2.queries}.isdisjoint(ok1))
        self.assertEqual(sum(q["state"] == "ok" for q in s2.queries), 1)

        # Prep 2 unions prior state1 + p2 into state2.
        pipeline.Scan(types.SimpleNamespace(**{**base_args, "prior_ok_file": state1, "prep_retry_in": str(prep_dir / "p2-*.json"), "prep_retry_out": state2})).run()
        st2 = json.loads(state2.read_text(encoding="utf-8"))
        self.assertEqual((len(st2["ok_ids"]), st2["missed_count"]), (3, 1))

        # Pass 3 sweeps the final 1 missed query.
        s3 = pipeline.Scan(types.SimpleNamespace(**{**base_args, "linkedin_out": p3, "retry_ok_file": state2}))
        s3.li_http = FakeLinkedIn(jobs)
        s3.run()
        self.assertEqual(len(s3.queries), 1)
        self.assertEqual(s3.queries[0]["state"], "ok")

    def test_skill_query_location_propagates_to_search(self):
        cfg = json.loads(json.dumps(SEARCH))
        cfg["linkedin"]["skill_queries"] = [
            {"id": "S01", "set": "City", "label": "Bengaluru Python", "keywords": '"VP" AND "Python"', "location": "Bengaluru, Karnataka, India"},
            {"id": "S02", "set": "India", "label": "India SQL", "keywords": '"VP" AND "SQL"'},
        ]
        planned = plan.build(cfg, [], {"jobs": {}, "learned": {}, "searches": {}, "sites": {}}, NOW, SCORING["windows"])
        by_id = {q["id"]: q for q in planned}
        self.assertEqual(by_id["S01"].get("location"), "Bengaluru, Karnataka, India")
        self.assertNotIn("location", by_id["S02"])

        seen_locs = {}

        def fake_search(http, kw, loc, *rest):
            seen_locs[kw] = loc
            return [], {"state": "ok", "pages": 1, "returned": 0, "capped": False}

        s = scan()
        with unittest.mock.patch.object(linkedin, "search", side_effect=fake_search):
            with common.Budget(60) as budget:
                s.run_linkedin(planned, budget)
        self.assertEqual(seen_locs['"VP" AND "Python"'], "Bengaluru, Karnataka, India")
        self.assertEqual(seen_locs['"VP" AND "SQL"'], "India")
        rec_by_id = {q["id"]: q for q in s.queries}
        self.assertEqual(rec_by_id["S01"].get("location"), "Bengaluru, Karnataka, India")

    def test_expanded_catalog_and_500_plus_plan_denominator(self):
        self.assertGreaterEqual(len(EMPLOYERS["employers"]), 850)
        self.assertGreaterEqual(len(SEARCH["linkedin"]["skill_queries"]), 280)
        archive = {"jobs": {}, "learned": {}, "searches": {}, "sites": {}}
        planned = plan.build(SEARCH, EMPLOYERS["employers"], archive, NOW, SCORING["windows"], full=False)
        self.assertGreaterEqual(len(planned), 500)


if __name__ == "__main__":
    unittest.main()
