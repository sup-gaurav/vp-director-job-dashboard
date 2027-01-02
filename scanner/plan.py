"""Which LinkedIn searches to run, in what order, and how far back each one looks.

LinkedIn answers a limited number of requests before it asks us to stop, so every request should have a chance of finding something new:
  * each search looks back only to its own last answer, not a fixed 30 hours;
  * searches that went unanswered last time go first, then the ones that find the most new roles per request;
  * employers that seldom post share one search, so all of them are covered in every scan.
What each search did last time is kept in the archive: `searches` by search id, `learned` by employer id.
"""
from __future__ import annotations

import math
from collections import Counter

from . import linkedin
from .common import iso, parse_iso

OVERLAP_HOURS = 3           # LinkedIn can list a job some time after its posting time
UNKNOWN_PER_DAY = 1.0       # assumed listings a day from an employer not searched on its own yet
KEEP = 0.6                  # weight of the past when a new measurement comes in
PORTAL_FRESH_HOURS = 48     # employers read directly within this window of the latest portal scan skip LinkedIn company searches
PORTAL_ARCHIVE_MAX_AGE_DAYS = 7


def portal_covered_ids(archive, now) -> set[str]:
    """Employer ids whose direct career portal succeeded within PORTAL_FRESH_HOURS of the latest portal read.

    Uses the deterministic latest timestamp in archive["sites"] so every shard computes the exact same plan.
    """
    sites = archive.get("sites") or {}
    parsed = {eid: ts for eid, raw in sites.items() if (ts := parse_iso(raw)) is not None}
    if not parsed:
        return set()
    latest = max(parsed.values())
    if (now - latest).total_seconds() > PORTAL_ARCHIVE_MAX_AGE_DAYS * 86400:
        return set()
    return {eid for eid, ts in parsed.items() if (latest - ts).total_seconds() <= PORTAL_FRESH_HOURS * 3600}


def hours_back(last, now, first, longest):
    """How far back a search must look: to its last answer plus an overlap. A search with no answer yet looks back `first` hours."""
    last = parse_iso(last)
    return first if not last else max(OVERLAP_HOURS, min(longest, math.ceil((now - last).total_seconds() / 3600) + OVERLAP_HOURS))


def blend(old, new):
    return round(new if old is None else KEEP * old + (1 - KEEP) * new, 3)


def chunks(employers, per_day, size, listings):
    """Put quiet employers together, up to `size` of them or about `listings` listings a day."""
    group, load = [], 0.0
    for emp in employers:
        rate = per_day(emp)
        if group and (len(group) >= size or load + rate > listings):
            yield group
            group, load = [], 0.0
        group.append(emp)
        load += rate
    if group:
        yield group


def build(search, employers, archive, now, windows, full=False):
    """The LinkedIn searches of one scan, most useful first. The same archive always gives the same plan."""
    cfg, learned, memory = search["linkedin"], archive["learned"], archive["searches"]
    first, longest = windows["primary_hours"], windows["secondary_hours"]
    via = Counter(v for job in archive["jobs"].values() for s in job["sources"].values() for v in s.get("via", []))      # a first guess for searches without a record
    know = lambda e: learned.get(e["id"], {})  # noqa: E731
    ids = lambda e: know(e).get("linkedin_ids") or e["linkedin_ids"]  # noqa: E731
    per_day = lambda e: know(e).get("per_day", UNKNOWN_PER_DAY)  # noqa: E731
    plan = []

    def add(q, records, guess):
        """`records` is what is known about the search, or about each employer in it."""
        last = [r.get("ok_at") or r.get("searched_at") or "" for r in records]
        q["hours"] = max(hours_back(x, now, first, longest) for x in last)
        q["last_ok"] = min(last) or None
        found = sum(r["yield"] if r.get("yield") is not None else g for r, g in zip(records, guess))
        plan.append((-max(r.get("missed", 0) for r in records), -found, len(plan), q))

    for q in cfg["skill_queries"]:
        item = {"id": q["id"], "kind": "skill", "label": q["label"], "set": q["set"], "keywords": q["keywords"], "max_pages": cfg["max_pages_skill"]}
        if q.get("location"):
            item["location"] = q["location"]
        add(item, [memory.get(q["id"], {})], [via[q["id"]] / cfg["max_pages_skill"]])

    covered = set() if full else portal_covered_ids(archive, now)
    li_employers = [e for e in employers if e["id"] not in covered or e.get("grade_in_description")]
    waiting = sorted(li_employers, key=lambda e: (-know(e).get("missed", 0), know(e).get("searched_at") or "", e["n"]))
    named, unnamed = [e for e in waiting if ids(e)], [e for e in waiting if not ids(e)]
    busy = [e for e in named if per_day(e) >= cfg["busy_per_day"]]
    quiet = [e for e in named if per_day(e) < cfg["busy_per_day"]]
    groups = [[e] for e in busy] + list(chunks(quiet, per_day, cfg["group_size"], cfg["group_listings"]))
    code = lambda e: f"C{e['n']:03d}"  # noqa: E731
    for group in groups:
        # A shared search is named after its first employer, so its id does not depend on how many groups there are.
        add({"id": code(group[0]), "kind": "company", "mode": "company_filter", "label": group[0]["name"] if len(group) == 1 else f"{group[0]['name']} and {len(group) - 1} more",
             "employer_ids": [e["id"] for e in group], "employers": [e["name"] for e in group], "company_ids": [h["id"] for e in group for h in ids(e)],
             "keywords": linkedin.or_terms(cfg["company_terms"]), "max_pages": cfg["max_pages_group"] if len(group) > 1 else cfg["max_pages_company"]},
            [know(e) for e in group], [via[code(e)] / 2 for e in group])
    # Without LinkedIn's id an employer can only be searched by name, which mostly returns other employers. These take turns.
    for e in unnamed if full else unnamed[: math.ceil(len(unnamed) / cfg["rotate"])]:
        add({"id": code(e), "kind": "company", "mode": "keyword", "label": e["name"], "employer_ids": [e["id"]], "keywords": linkedin.company_keywords(e["query"], cfg["company_terms"]), "max_pages": cfg["max_pages_company"]},
            [know(e)], [via[code(e)] / 2])
    return [q for *_, q in sorted(plan, key=lambda p: p[:3])]


def part(plan, number, parts):
    """One of `parts` consecutive pieces with about the same number of requests, so the first machine runs the most useful searches."""
    total, done, out = sum(q["max_pages"] for q in plan), 0, []
    if not plan or not total:
        return []
    for q in plan:
        if min(parts, int(done * parts / total) + 1) == number:
            out.append(q)
        done += q["max_pages"]
    return out


def remember(archive, queries, started):
    """Note what each LinkedIn search did, for the next scan's plan."""
    for q in queries:
        if q["kind"] not in ("skill", "company"):
            continue
        members = q.get("employer_ids") or ([q["employer_id"]] if q.get("employer_id") else [])
        records = [archive["learned"].setdefault(m, {}) for m in members] if q["kind"] == "company" else [archive["searches"].setdefault(q["id"], {})]
        if q["state"] != "ok":
            for r in records:
                r["missed"] = r.get("missed", 0) + 1
            continue
        at, pages, days = q.get("at") or iso(started), max(1, q.get("pages") or 1), max(q["window_hours"], 1) / 24
        for member, r in zip(members or [q["id"]], records):
            r["missed"] = 0
            # A shared search that ran out of pages may have hidden its quiet employers behind a busy one. The busy one is now known
            # and gets its own search next time; the others are searched again from where they were.
            if not (q.get("capped") and len(members) > 1):
                r["searched_at" if q["kind"] == "company" else "ok_at"] = at
            count = q.get("per_employer", {}).get(member, {}) if q["kind"] == "company" else q
            if q.get("mode") == "company_filter":
                r["per_day"] = blend(r.get("per_day"), count.get("returned", 0) / days)
            r["yield"] = blend(r.get("yield"), count.get("fresh", 0) / pages)
