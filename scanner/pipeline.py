"""One scan, start to finish.

  1 LinkedIn level × tool searches     5 Employer career sites
  2 LinkedIn employer searches         6 Merging, descriptions and ranking
  3 Indeed searches                    7 Publishing
  4 Naukri.com

On GitHub the slow collecting is split over several machines: each writes a "shard" file, and the last step reads them all.
"""
from __future__ import annotations

import argparse
import glob
import html
import json
import math
import os
import re
import time
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

from . import indeed, linkedin, naukri, portals, roles, rules
from .common import (CONFIG, DATA, STATE, Budget, Http, age_hours, clean_text, iso, load_json, norm, norm_company, norm_title,
                     norm_url, now_utc, parse_iso, posted_estimate, save_json, stable_id)
from .scoring import Scorer

ARCHIVE = STATE / "archive.json"
PRECISION = {"hour": 3, "day": 2, "coarse": 1, None: -1}
PLATFORM_OF = {"workday": "workday", "oracle": "oracle", "greenhouse": "greenhouse", "lever": "lever", "ashby": "ashby", "successfactors": "career_site", "own_site": "career_site"}
MIN_DESCRIPTION = 200


class Scan:
    def __init__(self, args):
        self.args = args
        self.employers = load_json(CONFIG / "employers.json")
        self.scoring = load_json(CONFIG / "scoring.json")
        self.search = load_json(CONFIG / "search.json")
        self.scorer = Scorer(self.scoring, self.employers)
        self.archive = {"jobs": {}, "learned": {}, "checked": {}, "history": [], **(load_json(ARCHIVE, {}) or {})}
        loc = self.scoring["location"]
        self.places = [norm(p) for p in [*loc["primary"]["cities"], *loc["secondary"]["cities"], "gurugram", "gurgaon", "noida", "bangalore", "delhi", "ahmedabad", *loc["state_only"]["states"]]]
        self.by_id = {e["id"]: e for e in self.employers["employers"] + self.employers["extra_boards"]}
        self.started = now_utc()
        self.phases, self.queries, self.portal_status, self.observations = [], [], {}, []
        self.sources, self.funnel, self.touched = {}, {}, set()
        self.windows = self.scoring["windows"]
        self.li_http = Http(min_gap=float(os.environ.get("LI_MIN_GAP") or 3.0), max_gap=float(os.environ.get("LI_MAX_GAP") or 5.0))
        self.guard = linkedin.ThrottleGuard()
        self.detail_guard = linkedin.ThrottleGuard(waits=(20, 60), cooloff=90, max_strikes=3)
        self.secondary_used = False
        self.details = {"read": 0, "failed": 0, "unread": 0}

    # ------------------------------------------------------------ bookkeeping
    def phase(self, number, name):
        entry = {"id": number, "name": name, "state": "running", "started": iso(now_utc()), "_t": time.monotonic()}
        self.phases.append(entry)
        print(f"\n== {number}. {name}", flush=True)
        return entry

    def close(self, entry, state, **detail):
        entry.update(state=state, seconds=round(time.monotonic() - entry.pop("_t"), 1), **detail)
        print(f"   -> {state} in {entry['seconds']}s {detail}", flush=True)

    @staticmethod
    def verdict(done, planned):
        return "ok" if done == planned else "partial" if done else "failed"

    def keep(self, row, seen_at, estimate, via, **extra):
        """Store a listing only if it could qualify; most search results are other grades."""
        self.funnel["observations"] = self.funnel.get("observations", 0) + 1
        title = html.unescape(row.get("title", "")).strip()
        if row.get("seen_only"):
            self.observations.append({**row, "seen_at": seen_at, "estimate": None, "via": via, **extra})
            return
        grade_unknown = bool(extra.pop("grade_unknown", False)) and not rules.NOT_SENIOR.search(title)
        if not rules.level_of(title, row.get("description", ""))[0] and not grade_unknown:
            if row.get("url"):
                self.archive["checked"][row["url"]] = iso(self.started)
            return
        self.observations.append({**row, "title": title, "company": html.unescape(row.get("company", "")), "seen_at": seen_at, "estimate": estimate, "via": via, "grade_unknown": grade_unknown, **extra})

    # ------------------------------------------------------------ 1-2 LinkedIn
    def linkedin_plan(self):
        """All level × tool searches, plus the employers whose turn it is (those searched longest ago go first)."""
        cfg = self.search["linkedin"]
        skill = [{"id": q["id"], "kind": "skill", "label": q["label"], "set": q["set"], "keywords": q["keywords"], "max_pages": cfg["max_pages_skill"]} for q in cfg["skill_queries"]]
        learned = self.archive["learned"]
        turn = sorted(self.employers["employers"], key=lambda e: (learned.get(e["id"], {}).get("searched_at") or "", e["n"]))
        if not self.args.full:
            turn = turn[: math.ceil(len(turn) / cfg["rotate"])]
        company = []
        for emp in turn:
            ids = learned.get(emp["id"], {}).get("linkedin_ids") or emp["linkedin_ids"]
            terms = cfg["company_terms"]
            q = {"id": f"C{emp['n']:03d}", "kind": "company", "label": emp["name"], "employer_id": emp["id"], "max_pages": cfg["max_pages_company"]}
            q.update({"mode": "company_filter", "company_ids": [h["id"] for h in ids], "keywords": linkedin.or_terms(terms)} if ids else {"mode": "keyword", "keywords": linkedin.company_keywords(emp["query"], terms)})
            company.append(q)
        if self.args.max_queries:
            skill, company = skill[: self.args.max_queries], company[: self.args.max_queries]
        return skill + company

    def run_linkedin(self, queries, hours, budget):
        for q in queries:
            record = {k: q[k] for k in ("id", "kind", "label", "set", "keywords", "mode", "employer_id") if k in q}
            record.update(window_hours=hours, returned=0)
            if self.guard.aborted or budget.spent:
                record["state"] = "skipped_throttled" if self.guard.aborted else "skipped_budget"
                self.queries.append(record)
                continue
            seen_at = now_utc()
            try:
                result = self.guard.run(lambda q=q: linkedin.search(self.li_http, q["keywords"], "India", int(hours * 3600), q["max_pages"], budget, q.get("company_ids")), budget)
            except ConnectionError as exc:
                result = [], {"state": "network_error", "error": str(exc)[:160], "returned": 0}
            if result is None:
                record["state"] = "throttled"
            else:
                cards, status = result
                record.update(status)
                emp = self.by_id.get(q.get("employer_id")) or {}
                for card in cards:
                    self.keep({**card, "platform": "linkedin"}, seen_at, posted_estimate(seen_at, linkedin.card_bounds(card), hours), q["id"], window=hours, assume_india=True,
                              grade_unknown=q.get("mode") == "company_filter" and emp.get("grade_in_description"))
                record["senior"] = sum(bool(rules.level_of(html.unescape(c["title"]))[0]) for c in cards)
            self.queries.append(record)
            print(f"   {record['id']} {record['label'][:34]:34} {hours}h -> {record['state']} {record['returned']} listings, {record.get('senior', 0)} VP/Director", flush=True)

    def refresh_company_ids(self, budget, limit=40):
        """Look up LinkedIn's id for employers that lack one, so later searches can be limited to that employer."""
        stats, stale = {"attempted": 0, "found": 0}, iso(self.started - timedelta(days=30))
        reject = re.compile(self.search["linkedin"]["company_name_reject"], re.I)
        waiting = [e for e in self.employers["employers"] if not e["linkedin_ids"] and not self.archive["learned"].get(e["id"], {}).get("linkedin_ids") and (self.archive["learned"].get(e["id"], {}).get("ids_at") or "") < stale]
        for emp in waiting[:limit]:
            if budget.spent or self.guard.aborted:
                break
            accept = lambda label, emp=emp: not reject.search(label or "") and (self.scorer.match_employer(label) or {}).get("id") == emp["id"]  # noqa: E731
            stats["attempted"] += 1
            try:
                hits = linkedin.resolve_company_ids(self.li_http, list(dict.fromkeys([emp["query"], emp["name"]])), accept)
            except (linkedin.Throttled, ConnectionError) as exc:
                stats["stopped"] = str(exc)[:120]
                break
            self.archive["learned"].setdefault(emp["id"], {}).update(linkedin_ids=hits, ids_at=iso(self.started))
            stats["found"] += bool(hits)
        return stats

    # ------------------------------------------------------------ 3 Indeed, 5 career sites
    def run_indeed(self, budget):
        cfg = self.search["indeed"]
        plan = cfg["queries"][: self.args.max_queries or None]
        for q in plan:
            seen_at = now_utc()
            rows, status = indeed.run_query(q["keywords"], self.windows["secondary_hours"], cfg["max_pages"], budget)
            for row in rows:
                self.keep(row, seen_at, indeed.posted(row, seen_at), q["id"], assume_india=True)
            record = {**q, "kind": "indeed", "window_hours": self.windows["secondary_hours"], "senior": sum(bool(rules.level_of(r["title"], r["description"])[0]) for r in rows), **status}
            self.queries.append(record)
            print(f"   {q['id']} {q['label'][:34]:34} -> {status['state']} {status['returned']} listings, {record['senior']} VP/Director {status.get('error', '')}", flush=True)

    def run_portals(self, minutes):
        urls = {norm_url(u) for u in [s["url"] for j in self.archive["jobs"].values() if j.get("facts") for s in j["sources"].values()] + list(self.archive["checked"])}
        employers = self.employers["employers"] + self.employers["extra_boards"]
        if self.args.max_queries:
            employers = [e for e in employers if e.get("portal_url")][: self.args.max_queries]
        rows, self.portal_status = portals.scan(employers, minutes, lambda url: norm_url(url) in urls)
        for row in rows:
            seen_at, emp = row.pop("seen_at"), self.by_id[row["employer_id"]]
            place = str(row.get("location") or "")
            row = {**row, "url": row.pop("job_url"), "platform": PLATFORM_OF[portals.system(emp)]}
            if not row.get("seen_only"):
                row.update(company=emp["name"], job_id=row.get("requisition_id") or stable_id(row["url"]), location=place if rules.in_india(place) or not place else place)
                if place and not self.scorer.locate(place)["india"]:
                    self.funnel["observations"] = self.funnel.get("observations", 0) + 1
                    continue
            self.keep(row, seen_at, None if row.get("seen_only") else portals.posted(row, seen_at), "site:" + emp["id"])

    # ------------------------------------------------------------ 6 merging
    def dedup_archive(self):
        """Join stored entries that are the same role: same listing number, same address, or same role_key (see roles.py).

        The entry seen first keeps its id and the others are listed in `alt_ids`, so a mark made on any of them still applies.
        """
        jobs, joined = self.archive["jobs"], 0
        while True:
            keys = roles.role_keys(jobs.values(), self.places)
            shared = roles.placeholder_urls((j["company_key"], s["url"], j["title"]) for j in jobs.values() for s in j["sources"].values())
            leader = {key: key for key in jobs}

            def find(key):
                while leader[key] != key:
                    key = leader[key]
                return key

            seen = {}
            for key in sorted(jobs, key=lambda k: (jobs[k]["first_seen"], k)):
                job = jobs[key]
                marks = [("id", roles.source_ref(job["company_key"], s["platform"], s["job_id"])) for s in job["sources"].values()]
                marks += [("url", u) for u in {(job["company_key"], norm_url(s["url"])) for s in job["sources"].values()} - shared]
                marks += [("role", keys[key][0])] if keys[key][1] else []
                for mark in marks:
                    a, b = sorted((find(seen.setdefault(mark, key)), find(key)), key=lambda k: (jobs[k]["first_seen"], k))
                    leader[b] = a
            extra = [key for key in jobs if find(key) != key]
            for key in sorted(extra, key=lambda k: (jobs[k]["first_seen"], k)):
                main = jobs[find(key)]
                roles.absorb(main, jobs[key])
                if key in self.touched:
                    self.touched.add(main["id"])
            for key in extra:
                del jobs[key]
                self.touched.discard(key)
            joined += len(extra)
            if not extra:
                break
        for key, job in jobs.items():
            job["role_key"] = keys[key][0]
            job.setdefault("alt_ids", [])
            job.setdefault("locations", roles.unique([job["location"]]))
            if len(job["locations"]) > 1:
                self.main_place(job)
        return joined

    def main_place(self, job):
        """The best-scoring city becomes the main one; the rest stay in `locations`."""
        spots = [(self.scorer.locate(text, job.get("assume_india", False)), text) for text in job["locations"]]
        place, text = max(spots, key=lambda s: (s[0]["india"], s[0]["exact"], s[0]["points"]))
        job.update(location=text, city=place["city"], exact=place["exact"])

    def merge(self):
        """One entry per role: same employer and same title, wherever and in however many cities it was seen."""
        self.funnel["duplicates_joined"] = self.funnel.get("duplicates_joined", 0) + self.dedup_archive()
        jobs, now = self.archive["jobs"], iso(self.started)
        rows = [o for o in self.observations if not o.get("seen_only")]
        for obs in rows:
            obs["url"] = norm_url(obs["url"])
            obs["employer"] = self.scorer.match_employer(obs["company"])
            obs["company_key"] = obs["employer"]["id"] if obs["employer"] else norm_company(obs["company"])
        shared = roles.placeholder_urls([(o["company_key"], o["url"], o["title"]) for o in rows] + [(j["company_key"], s["url"], j["title"]) for j in jobs.values() for s in j["sources"].values()])
        by_ref, by_url, by_role, any_url, taken = {}, {}, {}, {}, {a for j in jobs.values() for a in j["alt_ids"]}

        def index(key, job, src):
            by_ref[roles.source_ref(job["company_key"], src["platform"], src["job_id"])] = key
            any_url[norm_url(src["url"])] = key
            if (job["company_key"], norm_url(src["url"])) not in shared:
                by_url[job["company_key"], norm_url(src["url"])] = key

        for key, job in jobs.items():
            by_role.setdefault((job["company_key"], norm_title(job["title"])), []).append(key)
            for src in job["sources"].values():
                index(key, job, src)
        for obs in self.observations:
            if obs.get("seen_only"):
                url = norm_url(obs["url"])
                key = any_url.get(url)
                if key:
                    jobs[key]["last_seen"] = now
                    self.touched.add(key)
                    for src in jobs[key]["sources"].values():
                        if norm_url(src["url"]) == url:
                            src["last_seen"] = now
                continue
            emp, company_key, title = obs["employer"], obs["company_key"], norm_title(obs["title"])
            ref, text = roles.source_ref(company_key, obs["platform"], obs["job_id"]), clean_text(obs.get("description") or "")
            key = by_ref.get(ref) or by_url.get((company_key, obs["url"]))
            if not key and not rules.generic_title(title, self.places):
                # Same employer and title. Where that already covers different jobs, only the description can say which one this is.
                same = [k for k in by_role.get((company_key, title), []) if not roles.different(jobs[k], {"excerpt": text[:900]})]
                if len(same) == 1 and (len(by_role[company_key, title]) == 1 or len(roles.norm(text[:900])) >= roles.COMPARE_FROM):
                    key = same[0]
            job = jobs.get(key)
            if not job:
                key = stable_id(company_key, title)
                if key in jobs or key in taken or rules.generic_title(title, self.places):
                    key = stable_id(key, *ref)              # the title alone does not identify this one
                job = jobs[key] = {"id": key, "company_key": company_key, "title": obs["title"], "company": emp["name"] if emp else obs["company"], "company_raw": obs["company"],
                                   "location": obs["location"], "locations": [], "alt_ids": [], "first_seen": now, "sources": {}}
                by_role.setdefault((company_key, title), []).append(key)
            self.touched.add(key)
            job["assume_india"] = job.get("assume_india") or obs.get("assume_india", False)
            if obs["location"] not in job["locations"]:
                job["locations"].append(obs["location"])
            self.main_place(job)
            if obs.get("grade_unknown") and not rules.level_of(job["title"])[0]:
                job["grade_unknown"] = True
            job["last_seen"] = now
            slot = next((k for k, s in job["sources"].items() if roles.source_ref(company_key, s["platform"], s["job_id"]) == ref and (obs["platform"] in roles.BOARDS or norm_url(s["url"]) == obs["url"])), None)
            if slot is None:
                if obs["platform"] == "linkedin":
                    job.pop("closed", None)                  # listed again, so it is open again
                slot = f"{obs['platform']}:{obs['job_id']}"
                if slot in job["sources"]:
                    slot += "@" + stable_id(obs["url"])[:6]      # one vacancy number, advertised on two pages
                job["sources"][slot] = {"platform": obs["platform"], "job_id": obs["job_id"], "url": obs["url"], "first_seen": now, "via": []}
            src = job["sources"][slot]
            if src.get("via_run") != now:
                src["via"], src["via_run"] = [], now
            if obs.get("estimate"):
                self.update_posted(src, obs["estimate"])
            src.update(last_seen=now, url=obs["url"], posted_text=str(obs.get("posted_text") or obs.get("posted_date") or obs.get("date_posted") or "")[:40])
            index(key, job, src)
            if obs["via"] not in src["via"]:
                src["via"].append(obs["via"])
            for field in ("apply_url", "salary", "badge"):
                if obs.get(field):
                    job[field] = obs[field]
            if len(text) >= MIN_DESCRIPTION and len(text) > job.get("desc_chars", 0):
                before = job.get("facts")
                self.read(job, text)
                job["facts"] = roles.join_facts(job["facts"], before)
            elif len(text) >= roles.MIN_OPENING and not job.get("excerpt"):
                job["excerpt"] = text[:900]
        self.observations = []

    def read(self, job, text):
        """Keep what a description says, not the description itself."""
        job.update(facts=self.scorer.read(job["title"], text), desc_chars=len(text), excerpt=text[:900])

    @staticmethod
    def update_posted(src, estimate):
        posted, earliest, latest, precision = estimate
        old = parse_iso(src.get("posted_at"))
        if old:
            inside = (earliest is None or old >= earliest - timedelta(minutes=5)) and old <= latest + timedelta(minutes=5)
            if inside and PRECISION.get(src.get("precision"), -1) >= PRECISION.get(precision, -1):
                return  # the earlier, finer reading still agrees with what the source shows now
            if not inside and latest > old + timedelta(hours=12):
                src["reposted"] = True               # same listing, newer date: keep the first one
                src.setdefault("first_posted_at", src["posted_at"])
                src.setdefault("first_posted_text", src.get("posted_text"))
        src.update(posted_at=iso(posted), posted_earliest=iso(earliest), posted_latest=iso(latest), precision=precision)

    @staticmethod
    def best_posted(job):
        """The most exact posting time any source gave; LinkedIn wins ties because it states hours.

        A repost does not make a role new: when LinkedIn lists it again, the first listing's date counts.
        """
        dated = [s for s in job["sources"].values() if s.get("posted_at")]
        listed = [s for s in dated if s["platform"] == "linkedin"]
        if roles.linkedin_repost(job) or any(s.get("reposted") for s in listed):
            best = min(listed, key=roles.origin)
        else:
            best = max(dated, key=lambda s: (PRECISION.get(s.get("precision"), -1), s["platform"] == "linkedin", s["posted_at"]), default=None)
        if not best or not best.get("reposted"):
            return best
        return {**best, "posted_at": roles.origin(best), "posted_text": best.get("first_posted_text") or best.get("posted_text"), "precision": "day"}

    def listed_age(self, job):
        """Hours since the newest listing, which is what decides whether its page is still worth opening."""
        dates = [s["posted_at"] for s in job["sources"].values() if s.get("posted_at")]
        return age_hours(parse_iso(max(dates)), self.started) if dates else None

    def age(self, job, ref=None):
        best = self.best_posted(job)
        return age_hours(parse_iso(best["posted_at"]), ref or self.started) if best else None

    def scored(self, job, ref=None):
        return self.scorer.score(job, self.age(job, ref))

    # ------------------------------------------------------------ 6 descriptions
    def enrich(self, budget):
        """Open LinkedIn job pages for roles whose description no source has given yet; the tool rule needs it."""
        waiting = []
        for key, job in self.archive["jobs"].items():
            source = next((s for s in job["sources"].values() if s["platform"] == "linkedin"), None)
            age = self.listed_age(job)
            if job.get("facts") or not source or job.get("closed") or (age is not None and age > self.windows["secondary_hours"]):
                continue
            probe = self.scored(job)
            waiting.append((age is None or age > self.windows["primary_hours"], -(probe["score"] or {}).get("base", 40), key, source["job_id"]))
        waiting.sort()
        read = failed = 0
        for _, _, key, job_id in waiting[: max(0, self.args.max_details - self.details["read"])]:
            if budget.spent or self.detail_guard.aborted:
                break
            try:
                detail = self.detail_guard.run(lambda job_id=job_id: linkedin.fetch_detail(self.li_http, job_id), budget)
            except ConnectionError:
                detail = None
            if not detail:
                failed += 1
                continue
            job = self.archive["jobs"][key]
            for field in ("seniority_level", "employment_type", "industries", "applicants_text", "applicants_n", "apply_url", "closed"):
                if detail.get(field) not in (None, ""):
                    job[field] = detail[field]
            job["reposted"] = bool(job.get("reposted") or detail.get("reposted"))
            if len(detail.get("description") or "") >= MIN_DESCRIPTION:
                self.read(job, detail["description"])
            read += 1
            if read % 25 == 0:
                print(f"   {read} descriptions read, {len(waiting) - read} to go", flush=True)
        self.details["read"] += read
        self.details["failed"] += failed
        self.details["unread"] = max(0, len(waiting) - read)

    def tidy(self):
        """Drop roles that turned out not to be VP/Director level, and anything not seen for two weeks."""
        cutoff = iso(self.started - timedelta(days=self.windows["retain_days"]))
        for key, job in list(self.archive["jobs"].items()):
            wrong_level = job.get("facts") and not job["facts"]["level"]
            if wrong_level:
                self.archive["checked"].update({s["url"]: iso(self.started) for s in job["sources"].values()})
            if wrong_level or job["last_seen"] < cutoff:
                del self.archive["jobs"][key]
                self.touched.discard(key)
        self.archive["checked"] = {u: t for u, t in self.archive["checked"].items() if t >= cutoff}

    # ------------------------------------------------------------ 7 publishing
    def publish(self, finished=True):
        self.tidy()
        self.funnel["duplicates_joined"] = self.funnel.get("duplicates_joined", 0) + self.dedup_archive()
        now, jobs = now_utc(), self.archive["jobs"]
        out, dropped = [], Counter()
        for job in jobs.values():
            s, best = self.scored(job, now), self.best_posted(job)
            age = self.age(job, now)
            if not s["score"] or (s["excluded"] and (age is None or age > 168)):
                dropped[s["excluded"]] += 1
                continue
            platforms = sorted({x["platform"] for x in job["sources"].values()})
            out.append({
                "id": job["id"], "role_key": job["role_key"], "alt_ids": job["alt_ids"], "title": job["title"], "company": job["company"], "company_raw": job["company_raw"] if job["company_raw"] != job["company"] else None,
                **{k: s[k] for k in ("employer_id", "category", "tier", "city", "cities", "function", "level", "level_source", "tools", "evidence", "penalized", "exp_years", "work_mode", "read", "score", "excluded", "band")},
                "location": job["location"], "locations": job["locations"], "original_posted_at": roles.original_posted_at(job), "posted_at": best["posted_at"] if best else None, "precision": best.get("precision") if best else None,
                "posted_source": best["platform"] if best else None, "posted_text": best.get("posted_text") if best else None,
                "first_seen": job["first_seen"], "last_seen": job["last_seen"], "in_latest_scan": job["id"] in self.touched,
                "platforms": platforms, "portal_only": not roles.BOARDS & set(platforms),
                "reposted": roles.is_repost(job),
                "sources": [{"platform": x["platform"], "url": x["url"], "posted_text": x.get("posted_text"), "via": x["via"]} for x in job["sources"].values()],
                **{k: job.get(k) for k in ("apply_url", "salary", "applicants_text", "applicants_n", "badge", "seniority_level", "employment_type", "excerpt")},
                "desc_chars": job.get("desc_chars", 0), "closed": bool(job.get("closed")),
            })
        out.sort(key=lambda j: (j["excluded"] is not None, -j["score"]["total"], j["title"]))
        primary, secondary = self.windows["primary_hours"], self.windows["secondary_hours"]
        within = lambda j, h: j["posted_at"] and age_hours(parse_iso(j["posted_at"]), now) <= h  # noqa: E731
        live = [j for j in out if not j["excluded"] and not j["closed"]]
        q30, q72 = [j for j in live if within(j, primary)], [j for j in live if within(j, secondary)]
        self.funnel.update(roles_tracked=len(jobs), qualified_total=len(live), qualified_primary=len(q30), qualified_secondary=len(q72),
                           no_tool=sum(j["excluded"] == "no_tool" for j in out), tool_unconfirmed=sum(j["excluded"] == "tool_unconfirmed" for j in out),
                           new_this_scan=sum(j["first_seen"] == iso(self.started) for j in live), **{f"tier{i}": sum(j["band"] == f"Tier {i}" for j in q30) for i in (1, 2, 3)})
        if finished:
            li = [q for q in self.queries if q["kind"] in ("skill", "company")]
            ind = [q for q in self.queries if q["kind"] == "indeed"]
            ok = lambda qs: sum(q["state"] == "ok" for q in qs)  # noqa: E731
            state = lambda qs: "not_run" if not qs else self.verdict(ok(qs), len(qs))  # noqa: E731
            self.sources["linkedin"] = {**self.sources.get("linkedin", {}), "queries": len(li), "ok": ok(li), "state": state(li), "throttle_events": self.guard.events, "aborted": self.guard.aborted,
                                        "requests": self.li_http.requests, "details": self.details, "employers_total": len(self.employers["employers"]), "rotate": 1 if self.args.full else self.search["linkedin"]["rotate"]}
            self.sources["indeed"] = {"queries": len(ind), "ok": ok(ind), "returned": sum(q["returned"] for q in ind), "state": state(ind)}
            sites = self.portal_status.values()
            answered = sum(p["state"] in ("ok", "partial") for p in sites)
            self.sources["portals"] = {"configured": len(sites), "ok": answered, "returned": sum(p.get("returned") or 0 for p in sites), "state": "not_run" if not sites else self.verdict(answered, len(sites))}
        run_id, repo = os.environ.get("GITHUB_RUN_ID"), os.environ.get("GITHUB_REPOSITORY")
        status = {"schema": 2, "state": "complete", "started": iso(self.started), "finished": iso(now), "duration_seconds": round((now - self.started).total_seconds()),
                  "trigger": os.environ.get("SCAN_TRIGGER") or "local", "run_id": run_id, "run_url": f"https://github.com/{repo}/actions/runs/{run_id}" if run_id and repo else None,
                  "secondary_window_used": self.secondary_used, "phases": self.phases, "sources": self.sources, "funnel": self.funnel, "queries": self.queries, "portals": self.portal_status,
                  "coverage_note": "Counts show what public, logged-out pages returned to this scan. A failed, limited or refused source is a gap, not zero vacancies."}
        if finished:
            self.archive["history"] = (self.archive["history"] + [{
                "started": status["started"], "duration_seconds": status["duration_seconds"], "trigger": status["trigger"], "qualified_primary": len(q30), "qualified_secondary": len(q72), "qualified_total": len(live),
                "tier1": self.funnel["tier1"], "new": self.funnel["new_this_scan"], "linkedin_ok": self.sources["linkedin"]["ok"], "linkedin_queries": self.sources["linkedin"]["queries"],
                "indeed": self.sources["indeed"]["returned"], "portals_ok": self.sources["portals"]["ok"], "observations": self.funnel.get("observations", 0)}])[-60:]
        status["history"] = self.archive["history"]
        save_json(DATA / "jobs.json", {"generated_at": iso(now), "scan_started": iso(self.started), "jobs": out})
        save_json(DATA / "status.json", status, indent=1)
        save_json(DATA / "config.json", self.site_config())
        save_json(ARCHIVE, self.archive, indent=0)
        from .digest import write_digest
        write_digest(out, status, self.scoring, now)
        return status

    def site_config(self):
        learned, terms, employers = self.archive["learned"], self.search["linkedin"]["company_terms"], []
        for emp in self.employers["employers"]:
            ids = [h["id"] for h in learned.get(emp["id"], {}).get("linkedin_ids") or emp["linkedin_ids"]]
            employers.append({**{k: emp[k] for k in ("n", "id", "name", "category", "tier", "focus", "query", "careers_url", "portal_url")}, "system": portals.system(emp) if emp["portal_url"] or emp["read_careers"] else None,
                              "linkedin_ids": ids, "searched_at": learned.get(emp["id"], {}).get("searched_at"), "linkedin_keywords": linkedin.or_terms(terms) if ids else linkedin.company_keywords(emp["query"], terms)})
        return {"categories": self.employers["categories"], "tiers": self.employers["tiers"], "employers": employers, "extra_boards": self.employers["extra_boards"],
                "scoring": self.scoring, "search": self.search, "tools": [label for label, _ in rules.TOOLS], "levels": [label for label, _ in rules.LEVELS]}

    # ------------------------------------------------------------ shards
    def write_shard(self, path, kind):
        path.parent.mkdir(parents=True, exist_ok=True)
        guard = {k: getattr(self.guard, k) for k in ("aborted", "cooled", "strikes", "events")}
        path.write_text(json.dumps({"schema": 2, "kind": kind, "guard": guard, "requests": self.li_http.requests, "queries": self.queries, "portals": self.portal_status, "phases": self.phases,
                                    "observations": self.observations, "seen": self.funnel.get("observations", 0), "checked": self.archive["checked"]}, default=datetime.isoformat, ensure_ascii=False), encoding="utf-8")

    def read_shards(self, pattern):
        done = set()
        for path in sorted(glob.glob(pattern)):
            shard = json.loads(Path(path).read_text(encoding="utf-8"))
            if shard.get("schema") != 2:
                raise ValueError(f"Unsupported shard: {path}")
            done.add(shard["kind"])
            self.queries += shard["queries"]
            self.portal_status.update(shard["portals"])
            self.phases += [p for p in shard["phases"] if not p["name"].startswith("LinkedIn")]
            self.funnel["observations"] = self.funnel.get("observations", 0) + shard["seen"]
            self.archive["checked"].update(shard["checked"])
            self.li_http.requests += shard["requests"]
            self.guard.events += shard["guard"]["events"]
            self.guard.aborted |= shard["guard"]["aborted"]
            for row in shard["observations"]:
                row["seen_at"] = parse_iso(row["seen_at"])
                if row["estimate"]:
                    *dates, precision = row["estimate"]
                    row["estimate"] = (*map(parse_iso, dates), precision)
                self.observations.append(row)
        return done

    # ------------------------------------------------------------ run
    def collect_boards(self):
        """Indeed, Naukri and the employer career sites."""
        p = self.phase(3, "Indeed searches")
        with Budget(self.args.indeed_minutes * 60) as budget:
            self.run_indeed(budget)
        qs = [q for q in self.queries if q["kind"] == "indeed"]
        self.close(p, self.verdict(sum(q["state"] == "ok" for q in qs), len(qs)), searches=len(qs), listings=sum(q["returned"] for q in qs))
        p = self.phase(4, "Naukri.com")
        rows, nk = naukri.canary(Http(min_gap=1, max_gap=2), "vice president sql")
        for row in rows:
            seen_at = now_utc()
            self.keep(row, seen_at, posted_estimate(seen_at, row.pop("_bounds", None), 24), "naukri", assume_india=True)
        self.sources["naukri"] = nk
        self.close(p, "ok" if nk["state"] == "ok" else "manual", note=nk.get("note") or nk.get("error") or f"{len(rows)} listings")
        p = self.phase(5, "Employer career sites")
        self.run_portals(self.args.portal_minutes)
        good = sum(s["state"] in ("ok", "partial") for s in self.portal_status.values())
        self.close(p, self.verdict(good, len(self.portal_status)), sites=len(self.portal_status), answered=good, listings=sum(s.get("returned") or 0 for s in self.portal_status.values()))

    def run(self):
        args = self.args
        if args.rescore:
            return self.rescore()
        plan, primary = self.linkedin_plan(), self.windows["primary_hours"]
        li_budget, detail_budget = Budget(args.linkedin_minutes * 60), Budget(args.detail_minutes * 60)
        if args.linkedin_out:
            part, parts = map(int, args.slice.split("/"))
            prior = json.loads(os.environ.get("LINKEDIN_PRIOR_GUARD") or "{}")
            if prior.get("aborted"):
                self.guard.aborted = True      # LinkedIn already told an earlier slice to stop
            with li_budget:
                self.run_linkedin(plan[part - 1::parts], primary, li_budget)      # every part gets a fair mix of long and short searches
            return self.write_shard(args.linkedin_out, f"linkedin-{part}")
        if args.boards_out:
            self.collect_boards()
            return self.write_shard(args.boards_out, "boards")

        if args.shards_in:
            self.read_shards(args.shards_in)
            have = {q["id"] for q in self.queries}
            missing = [q for q in plan if q["id"] not in have]
            self.queries += [{**{k: q[k] for k in ("id", "kind", "label", "keywords")}, "window_hours": primary, "state": "not_collected", "returned": 0} for q in missing]
        else:
            with li_budget:
                self.run_linkedin(plan, primary, li_budget)
            self.collect_boards()
        for number, kind, name in ((1, "skill", "LinkedIn level × tool searches"), (2, "company", "LinkedIn employer searches")):
            qs = [q for q in self.queries if q["kind"] == kind]
            self.phases.append({"id": number, "name": name, "state": self.verdict(sum(q["state"] == "ok" for q in qs), len(qs)), "searches": len(qs), "answered": sum(q["state"] == "ok" for q in qs),
                                "vp_director_listings": sum(q.get("senior") or 0 for q in qs)})
        self.phases.sort(key=lambda p: p["id"])
        for q in self.queries:
            if q["kind"] == "company" and q["state"] == "ok":
                self.archive["learned"].setdefault(q["employer_id"], {})["searched_at"] = iso(self.started)

        p = self.phase(6, "Merging, descriptions and ranking")
        self.merge()
        with detail_budget:
            self.enrich(detail_budget)
        ready = sum(1 for k in self.touched for j in [self.scored(self.archive["jobs"][k])] if j["score"] and not j["excluded"] and (self.age(j) or 1e9) <= primary)
        self.funnel["qualified_before_extra_window"] = ready
        if ready < self.windows["secondary_trigger_below"] and not args.no_secondary and not self.guard.aborted:
            self.secondary_used = True
            with li_budget:
                self.run_linkedin([q for q in plan if q["kind"] == "skill"], self.windows["secondary_hours"], li_budget)
            self.merge()
            with detail_budget:
                self.enrich(detail_budget)
        with Budget(300) as lookup:
            self.sources["linkedin"] = {"id_lookup": self.refresh_company_ids(lookup)}
        self.close(p, "ok" if not self.details["failed"] and not self.details["unread"] else "partial", roles_seen=len(self.touched), descriptions=dict(self.details))
        self.close(self.phase(7, "Publishing"), "ok")
        status = self.publish()
        print("\nFunnel:", status["funnel"], flush=True)

    def rescore(self):
        """Apply the current settings to stored results without any network calls."""
        old = load_json(DATA / "status.json") or {}
        if old.get("state") != "complete":
            save_json(DATA / "config.json", self.site_config())
            if not old:
                save_json(DATA / "status.json", {"schema": 2, "state": "never_run", "history": []}, indent=1)
                save_json(DATA / "jobs.json", {"generated_at": None, "jobs": []})
            return
        self.phases, self.queries, self.portal_status = old["phases"], old["queries"], old["portals"]
        self.sources, self.funnel = old["sources"], old["funnel"]
        self.started = parse_iso(old["started"])
        self.touched = {j["id"] for j in (load_json(DATA / "jobs.json") or {}).get("jobs", []) if j.get("in_latest_scan")}
        status = self.publish(finished=False)
        status.update({k: old.get(k) for k in ("finished", "duration_seconds", "trigger", "run_id", "run_url", "secondary_window_used")}, rescored_at=iso(now_utc()))
        save_json(DATA / "status.json", status, indent=1)


def main():
    minutes = lambda name, default: float(os.environ.get(name) or default)  # noqa: E731
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--rescore", action="store_true", help="re-apply the settings to stored results, without network calls")
    p.add_argument("--full", action="store_true", default=os.environ.get("FULL_SCAN") == "true", help="search every employer on LinkedIn, not only those whose turn it is")
    p.add_argument("--max-queries", type=int, default=0, help="limit searches per phase, for a quick test")
    p.add_argument("--max-details", type=int, default=int(os.environ.get("MAX_DETAILS") or 600))
    p.add_argument("--no-secondary", action="store_true")
    p.add_argument("--linkedin-minutes", type=float, default=minutes("LINKEDIN_MINUTES", 40))
    p.add_argument("--detail-minutes", type=float, default=minutes("DETAIL_MINUTES", 40))
    p.add_argument("--portal-minutes", type=float, default=minutes("PORTAL_MINUTES", 50))
    p.add_argument("--indeed-minutes", type=float, default=minutes("INDEED_MINUTES", 10))
    p.add_argument("--slice", default="1/1", help="which part of the LinkedIn plan to run, such as 2/4")
    modes = p.add_mutually_exclusive_group()
    modes.add_argument("--linkedin-out", type=Path)
    modes.add_argument("--boards-out", type=Path)
    modes.add_argument("--shards-in", metavar="GLOB")
    Scan(p.parse_args()).run()


if __name__ == "__main__":
    main()
