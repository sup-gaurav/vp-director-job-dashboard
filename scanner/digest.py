"""The daily top-10 list with direct apply links, as Markdown and JSON."""
from __future__ import annotations

from datetime import timedelta, timezone

from .common import DATA, age_hours, parse_iso, save_json

IST = timezone(timedelta(hours=5, minutes=30))


def age_text(hours, precision=None):
    if (precision == "day" and hours >= 20) or hours >= 48:
        return f"{max(1, int(hours // 24))}d ago"      # day-level sources are quoted in days, as they state it
    return f"{round(hours)}h ago"


def write_digest(jobs, status, scoring, now):
    w = scoring["windows"]
    primary_h, secondary_h = w["primary_hours"], w["secondary_hours"]
    live = [(age_hours(parse_iso(j["posted_at"]), now), j) for j in jobs if not j["excluded"] and not j["closed"] and j["posted_at"]]
    primary = [p for p in live if p[0] <= primary_h]
    window = primary_h
    picks = primary
    if len(primary) < w["secondary_trigger_below"]:
        picks, window = [p for p in live if p[0] <= secondary_h], secondary_h
    # New roles come before reposts. Within each, the last 30 hours come first and older roles only fill the remaining places.
    ranked = sorted(picks, key=lambda p: (bool(p[1].get("reposted")), p[0] > primary_h, -p[1]["score"]["total"], p[0]))
    best = {}
    for pick in ranked:                 # one place per role
        best.setdefault(pick[1].get("role_key") or pick[1]["id"], pick)
    picks = list(best.values())[:10]
    lines = [f"# Top {len(picks)} VP and Director roles", "",
             f"Scan finished {now.astimezone(IST).strftime('%d %b %Y, %H:%M IST')}. {len(primary)} qualifying roles were posted in the last {primary_h} hours.", ""]
    if not picks:
        lines.append("No qualifying role was found in this window. Check source coverage on the dashboard before treating this as a quiet day.")
    for rank, (age, job) in enumerate(picks, 1):
        listing = next((s["url"] for s in job["sources"] if s["platform"] == "linkedin"), job["sources"][0]["url"])
        facts = [f"Score {job['score']['total']} ({job['band']})", ", ".join(job["tools"][:5]), age_text(age, job.get("precision")), job.get("applicants_text")]
        lines += [f"{rank}. **{job['title']}** · {job['company']} · {job['city']}", "   " + " · ".join(f for f in facts if f),
                  f"   [Apply]({job.get('apply_url') or listing}) · [Listing]({listing})"]
    s = status["sources"]
    get = lambda name, key, default=0: s.get(name, {}).get(key, default)  # noqa: E731
    lines += ["", f"Coverage: LinkedIn {get('linkedin', 'ok')}/{get('linkedin', 'queries')} searches answered, Indeed {get('indeed', 'ok')}/{get('indeed', 'queries')}, "
              f"career sites {get('portals', 'ok')}/{get('portals', 'configured')}, Naukri {str(get('naukri', 'state', 'not run')).replace('_', ' ')}."]
    (DATA / "digest.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    save_json(DATA / "digest.json", {"generated_at": status.get("finished"), "window_hours": window, "ids": [j["id"] for _, j in picks]})
