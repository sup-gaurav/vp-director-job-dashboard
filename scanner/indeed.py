"""Indeed India, read with the open-source JobSpy library. It returns full descriptions, so the tool rule can be checked at once."""
from __future__ import annotations

import re

from .common import now_utc, parse_iso, stable_id
from .portals import day_bounds

PAGE = 50
STATES = {"KA": "Karnataka", "MH": "Maharashtra", "TN": "Tamil Nadu", "TS": "Telangana", "TG": "Telangana", "HR": "Haryana", "UP": "Uttar Pradesh", "DL": "Delhi", "GJ": "Gujarat",
          "WB": "West Bengal", "KL": "Kerala", "RJ": "Rajasthan", "AP": "Andhra Pradesh", "PB": "Punjab", "MP": "Madhya Pradesh", "OD": "Odisha", "CH": "Chandigarh", "GA": "Goa"}
CITIES = {"Karnataka": {"Bengaluru": "bengaluru|bangalore", "Mysuru": "mysuru|mysore"}, "Maharashtra": {"Mumbai": "mumbai", "Pune": "pune", "Nagpur": "nagpur"},
          "Tamil Nadu": {"Chennai": "chennai", "Coimbatore": "coimbatore"}, "Telangana": {"Hyderabad": "hyderabad"}, "Haryana": {"Gurugram": "gurugram|gurgaon", "Faridabad": "faridabad"},
          "Uttar Pradesh": {"Noida": "noida", "Lucknow": "lucknow"}, "West Bengal": {"Kolkata": "kolkata"}, "Gujarat": {"Ahmedabad": "ahmedabad", "Gandhinagar": "gandhinagar|gift city", "Vadodara": "vadodara"},
          "Kerala": {"Kochi": "kochi", "Thiruvananthapuram": "thiruvananthapuram|trivandrum"}}


def text(value) -> str:
    value = "" if value is None else str(value)
    return "" if value.lower() in ("nan", "nat", "none", "<na>") else value.strip()


def place(location: str, words: str) -> str:
    """Spell out state codes ("HR, India") and add the city when the posting names exactly one city in that state."""
    location = re.sub(r"(^|, )([A-Z]{2})(?=, (?:India|IN)\b)", lambda m: m[1] + STATES.get(m[2], m[2]), text(location))
    location = re.sub(r", IN$", ", India", location)
    state = re.fullmatch(r"([A-Z][A-Za-z ]+), India", location)
    named = [city for city, rx in CITIES.get(state[1], {}).items() if re.search(r"\b(?:" + rx + r")\b", words, re.I)] if state else []
    return f"{named[0]}, {location}" if len(named) == 1 else location


def salary(row) -> str:
    try:
        low, high = float(row.get("min_amount")), float(row.get("max_amount"))
    except (TypeError, ValueError):
        return ""
    if not (low > 0 and high > 0) or text(row.get("currency")).upper() != "INR" or text(row.get("interval")) not in ("yearly", "monthly"):
        return ""
    if row["interval"] == "monthly":
        low, high = low * 12, high * 12
    if high < 300000:                     # a mislabelled pay period, not a real annual figure
        return ""
    lakh = lambda v: f"{v / 100000:.0f}"
    return f"₹{lakh(low)}–{lakh(high)} lakh a year" if low != high else f"₹{lakh(low)} lakh a year"


def to_row(raw: dict) -> dict | None:
    title, url = text(raw.get("title")), text(raw.get("job_url"))
    if not title or not url.startswith("http"):
        return None
    description = text(raw.get("description"))
    direct = text(raw.get("job_url_direct"))
    return {"platform": "indeed", "job_id": text(raw.get("id")) or stable_id(url), "title": title, "company": text(raw.get("company")), "url": url,
            "location": place(raw.get("location"), title + " " + description), "description": description, "posted_date": text(raw.get("date_posted")),
            "apply_url": direct if direct.startswith("https://") else "", "salary": salary(raw)}


def run_query(query: str, hours: int, max_pages: int, budget, scrape=None):
    """Read one search page by page. Returns (rows, status)."""
    if scrape is None:
        from jobspy import scrape_jobs as scrape
    rows, seen, status = [], set(), {"state": "ok", "pages": 0, "returned": 0, "capped": False}
    for page in range(max_pages):
        if budget.spent:
            status["state"] = "budget_exhausted"
            break
        try:
            frame = scrape(site_name=["indeed"], search_term=query, location="India", country_indeed="india", hours_old=hours, results_wanted=PAGE, offset=page * PAGE, verbose=0)
        except Exception as exc:  # any failure is a coverage gap, never "no jobs"
            status.update(state="throttled" if "429" in str(exc) else "error", error=f"{type(exc).__name__}: {exc}"[:160])
            break
        errors = getattr(frame, "attrs", {}).get("errors") or {}
        found = [r for r in map(to_row, frame.to_dict("records")) if r]
        fresh = [r for r in found if r["job_id"] not in seen]
        seen.update(r["job_id"] for r in fresh)
        rows += fresh
        status["pages"] += 1
        if errors:
            status.update(state="error", error=str(errors)[:160])
            break
        if len(found) < PAGE or not fresh:
            break
        status["capped"] = page == max_pages - 1
    status["returned"] = len(rows)
    return rows, status


def posted(row, seen_at=None):
    return day_bounds(row.get("posted_date"), seen_at or now_utc()) if parse_iso(row.get("posted_date")) else None
