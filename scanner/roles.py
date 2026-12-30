"""Which listings are the same role, and which of them are reposts of an older one.

A role is an employer plus a title. The city is not part of it, so one job advertised in five cities is one role.
Two kinds of title need the description as well:
  * grade-only titles ("Vice President", "Senior Manager"), which one employer uses for many different jobs;
  * titles that an employer is already using for two clearly different jobs.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import timedelta
from difflib import SequenceMatcher

from . import rules
from .common import norm, norm_title, norm_url, parse_iso, stable_id

OPENING, MIN_OPENING = 180, 60          # characters of the description that identify a grade-only title
COMPARE_FROM, SAME_JOB = 200, 0.5       # descriptions less alike than this are different jobs
BOARDS = {"linkedin", "indeed", "naukri"}       # their job numbers are unique; an employer's own numbers are not
REPOST_GAP, STALE_ATS = timedelta(hours=24), timedelta(days=14)


def unique(items):
    return list(dict.fromkeys(i for i in items if i))


# ---------------------------------------------------------------- identity
def source_ref(company_key, platform, job_id):
    return (platform, str(job_id)) if platform in BOARDS else (company_key, platform, str(job_id))


def placeholder_urls(rows):
    """Addresses that stand for no single job, such as a careers home page given for every opening. Rows are (company_key, url, title)."""
    titles = defaultdict(set)
    for company, url, title in rows:
        titles[company, norm_url(url)].add(norm_title(title))
    return {key for key, names in titles.items() if len(names) > (1 if re.search(r"\d", key[1].split("//")[-1].partition("/")[2]) is None else 2)}


def different(a, b):
    """True when both descriptions are known and they describe different work."""
    a, b = norm(a.get("excerpt")), norm(b.get("excerpt"))
    if a == b or min(len(a), len(b)) < COMPARE_FROM:
        return False
    return SequenceMatcher(None, a.split(), b.split(), autojunk=False).ratio() < SAME_JOB


def role_keys(jobs, places=()):
    """{job id: (role_key, whether another job with this key is the same role)}"""
    groups, openings, out = defaultdict(list), defaultdict(set), {}
    for job in sorted(jobs, key=lambda j: (j["first_seen"], j["id"])):
        title = norm_title(job["title"])
        groups[job["company_key"], title].append(job)
        openings[job["company_key"], norm(job.get("excerpt"))[:OPENING]].add(title)
    for (company, title), members in groups.items():
        if rules.generic_title(title, places):
            for job in members:
                text = norm(job.get("excerpt"))
                if len(text) < MIN_OPENING:
                    out[job["id"]] = f"{company}|generic|{job['id']}", False
                    continue
                # Some employers open every advert with the same paragraph; then only the whole excerpt tells jobs apart.
                standard = len(openings[company, text[:OPENING]]) > 1
                out[job["id"]] = f"{company}|generic|{stable_id(text if standard else text[:OPENING])}", True
            continue
        kinds = []                      # the first job seen of each clearly different kind
        for job in members:
            if all(different(job, kind) for kind in kinds):
                kinds.append(job)
        for job in members:
            if len(kinds) > 1 and len(norm(job.get("excerpt"))) < COMPARE_FROM:
                out[job["id"]] = f"{company}|{title}|{job['id']}", False      # which one it is shows once its description is read
                continue
            n = next(i for i, kind in enumerate(kinds) if not different(job, kind))
            out[job["id"]] = f"{company}|{title}" + (f"|{stable_id(norm(kinds[n].get('excerpt')))}" if n else ""), True
    return out


# ---------------------------------------------------------------- joining two entries
def add_source(sources, key, src):
    """Add a listing, or combine it with the entry already kept for the same listing."""
    twin = next((k for k, s in sources.items() if s["platform"] == src["platform"] and norm_url(s["url"]) == norm_url(src["url"])), None)
    if twin is None and key in sources:
        if src["platform"] in BOARDS:
            twin = key
        else:
            key = f"{key}@{stable_id(norm_url(src['url']))[:6]}"      # one vacancy number, advertised on two pages
    if twin is None or twin not in sources:
        sources[key] = src
        return
    old, new = sorted((sources[twin], src), key=lambda s: s.get("last_seen") or "")
    known = [s for s in (old, new) if s.get("posted_at")]
    joined = {**old, **{k: v for k, v in new.items() if v not in (None, "")}, "first_seen": min(old["first_seen"], new["first_seen"]), "via": unique([*old.get("via", []), *new.get("via", [])])}
    if any(s.get("reposted") for s in (old, new)):
        joined["reposted"] = True
        first = min(known, key=origin, default=None)
        if first:
            joined.update(first_posted_at=origin(first), first_posted_text=first.get("first_posted_text") or first.get("posted_text"))
    sources[twin] = joined


def join_facts(best, rest):
    """The longer description's reading, plus any tool only the other one names."""
    if not best or not rest:
        return best or rest
    extra = [q for q in rest.get("evidence", []) if not set(q["tools"]) & set(best["tools"])]
    return {**best, "level": best["level"] or rest["level"], "level_source": best["level_source"] if best["level"] else rest["level_source"],
            "tools": [t for t, _ in rules.TOOLS if t in best["tools"] or t in rest["tools"]], "evidence": (best.get("evidence", []) + extra)[:4],
            "exp_years": best.get("exp_years") or rest.get("exp_years"), "work_mode": best.get("work_mode") or rest.get("work_mode")}


def absorb(job, other):
    """Fold `other` into `job`, which was seen first and keeps its id."""
    job["alt_ids"] = [i for i in unique([*job.get("alt_ids", []), other["id"], *other.get("alt_ids", [])]) if i != job["id"]]
    job["alt_role_keys"] = [r for r in unique([*job.get("alt_role_keys", []), other.get("role_key"), *other.get("alt_role_keys", [])]) if r and r != job.get("role_key")][-20:]
    job["locations"] = unique([*(job.get("locations") or [job["location"]]), *(other.get("locations") or [other["location"]])])
    for key, src in other["sources"].items():
        add_source(job["sources"], key, src)
    best, rest = (job, other) if job.get("desc_chars", 0) >= other.get("desc_chars", 0) else (other, job)
    facts = join_facts(best.get("facts"), rest.get("facts"))
    text = {k: best[k] for k in ("desc_chars", "excerpt") if best.get(k)} or {k: rest[k] for k in ("desc_chars", "excerpt") if rest.get(k)}
    older, newer = sorted((job, other), key=lambda j: j["last_seen"])
    for field in ("apply_url", "salary", "badge", "applicants_text", "applicants_n", "seniority_level", "employment_type", "industries"):
        value = newer.get(field) if newer.get(field) not in (None, "") else older.get(field)
        if value not in (None, ""):
            job[field] = value
    closed, last = bool(job.get("closed") and other.get("closed")), max(job["last_seen"], other["last_seen"])
    job.update(text, first_seen=min(job["first_seen"], other["first_seen"]), last_seen=last, closed=closed, reposted=bool(job.get("reposted") or other.get("reposted")),
               assume_india=bool(job.get("assume_india") or other.get("assume_india")))
    if facts:
        job["facts"] = facts
    if other.get("grade_unknown"):
        job["grade_unknown"] = True


# ---------------------------------------------------------------- dates
def origin(src):
    """The earliest posting date known for one listing. A re-dated listing already existed when it was first seen."""
    dates = [src.get("posted_at"), src.get("first_posted_at"), src.get("first_seen") if src.get("reposted") and src.get("posted_at") else None]
    return min((d for d in dates if d), default=None)


def linkedin_repost(job):
    """LinkedIn shows the role under several listings posted more than a day apart."""
    dated = sorted((s for s in job["sources"].values() if s["platform"] == "linkedin" and s.get("posted_at")), key=lambda s: s["posted_at"])
    if len(dated) < 2:
        return False
    first, last = dated[0], dated[-1]
    gap = parse_iso(last["posted_at"]) - parse_iso(first["posted_at"])
    # "1 week ago" is a range. Listings whose possible dates overlap may be from the same day.
    return gap > REPOST_GAP and (last.get("posted_earliest") or last["posted_at"]) > (first.get("posted_latest") or first["posted_at"])


def ats_repost(job):
    """The employer's own site has had the role for more than two weeks longer than LinkedIn or Indeed."""
    own = [origin(s) for s in job["sources"].values() if s["platform"] not in BOARDS and s.get("posted_at")]
    listed = [s["posted_at"] for s in job["sources"].values() if s["platform"] in BOARDS and s.get("posted_at")]
    return bool(own and listed) and parse_iso(max(listed)) - parse_iso(min(own)) > STALE_ATS


def is_repost(job):
    return bool(job.get("reposted") or any(s.get("reposted") for s in job["sources"].values()) or linkedin_repost(job) or ats_repost(job))


def original_posted_at(job):
    return min((d for d in map(origin, job["sources"].values()) if d), default=None)
