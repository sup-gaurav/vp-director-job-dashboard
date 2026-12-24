"""Points, tiers and filters. Every number comes from config/scoring.json, so the Logic tab shows exactly what was applied."""
from __future__ import annotations

import re

from . import rules
from .common import norm, norm_company


def _rx(pattern: str):
    return re.compile(pattern, re.I)


class Scorer:
    def __init__(self, scoring: dict, employers: dict):
        self.cfg = scoring
        self.employers = {e["id"]: e for e in employers["employers"]}
        self.single, self.multi = {}, []
        for emp in employers["employers"]:
            for alias in emp["aliases"]:
                key = norm(alias)
                if " " in key:
                    self.multi.append((re.compile(r"\b" + re.escape(key) + r"\b"), emp))
                    self.single.setdefault(norm_company(alias) if " " in norm_company(alias) else key, emp)
                else:
                    self.single[key] = emp
        self.multi.sort(key=lambda pair: -len(pair[0].pattern))  # "Bank of America" before "America"
        pen = scoring["penalties"]
        self.penalty_each, self.penalty_cap = pen["each"], pen["cap"]
        self.languages = [(label, _rx(p)) for label, p in pen["languages"].items()]
        loc = scoring["location"]
        self.cities = [(city, loc[g]["points"], _rx(p)) for g in ("primary", "secondary") for city, p in loc[g]["cities"].items()]
        self.remote_rx, self.india_rx = _rx(loc["remote"]["pattern"]), _rx(loc["other_india"]["pattern"])
        self.fin_rx = _rx(scoring["employer"]["financial_hint"])

    # ------------------------------------------------------------ employer and place
    def match_employer(self, company: str):
        full = norm(company)
        if not full:
            return None
        hit = self.single.get(full) or self.single.get(norm_company(company))
        if hit:
            return hit
        return next((emp for rx, emp in self.multi if rx.search(full)), None)

    def locate(self, location: str, assume_india: bool = False):
        text = str(location or "")
        found = [(city, pts) for city, pts, rx in self.cities if rx.search(text)]
        if found:
            return {"city": max(found, key=lambda f: f[1])[0], "cities": [f[0] for f in found], "points": max(f[1] for f in found), "india": True, "exact": True}
        loc, india = self.cfg["location"], rules.in_india(text) or bool(self.india_rx.search(text))
        if self.remote_rx.search(text) and (india or assume_india):
            return {"city": "Remote", "cities": ["Remote"], "points": loc["remote"]["points"], "india": True, "exact": True}
        state = next((s for s in loc["state_only"]["states"] if re.fullmatch(s + r"(?:, India)?", text.strip(), re.I)), None)
        if state:                       # Indeed often gives only the state
            return {"city": state, "cities": [state], "points": loc["state_only"]["points"], "india": True, "exact": False}
        if india or (assume_india and not text.strip()):
            town = re.fullmatch(r"([A-Z][A-Za-z .()-]{2,28}), [^,]+, India", text.strip())
            return {"city": town[1] if town else "Elsewhere in India", "cities": ["Elsewhere in India"], "points": loc["other_india"]["points"], "india": True, "exact": bool(town)}
        return {"city": "Outside India", "cities": [], "points": 0, "india": False, "exact": False}

    def locate_all(self, locations, assume_india: bool = False):
        """One role, every place it is open in. The best-scoring place is the main one; `cities` names them all."""
        found = [p for p in (self.locate(text, assume_india) for text in locations) if p["india"]]
        if len(found) < 2:
            return found[0] if found else self.locate(locations[0] if locations else "", assume_india)
        named = [p for p in found if p["exact"]] or found         # "Karnataka" or "India" adds nothing next to a city
        best = max(named, key=lambda p: p["points"])
        names = [best["city"]] + [c for p in named for c in (p["cities"] if p["cities"] != ["Elsewhere in India"] else [p["city"]])]
        return {**best, "cities": list(dict.fromkeys(names)) if len(set(names)) > 1 else best["cities"]}

    # ------------------------------------------------------------ experience
    _RANGE = re.compile(r"\b(\d{1,2})\s*(?:\+|plus)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?\.?)\b", re.I)
    _PLUS = re.compile(r"\b(\d{1,2})\s*(?:\+|plus)\s*(?:years?|yrs?\.?)\b", re.I)
    _PREFIX = re.compile(r"\b(?:minimum|min\.?|at least|over|more than|requir(?:ing|es|ed)|experience\s*(?:of|is|:|-|—)?\s*(?:at least|minimum|min\.?|over)?)\s*(?:of\s+)?(\d{1,2})\s*\+?\s*(?:years?|yrs?\.?)\b", re.I)
    _WORDS = re.compile(r"\b(\d{1,2})\s*(?:years?|yrs?\.?)['’]?\s*(?:\+\s*)?(?:of\s+)?(?:[\w/&,-]+\s+){0,4}?(?:experience|exp\.?)\b", re.I)
    _CONTEXT = re.compile(r"\b(?:exp(?:erience)?|minimum|min\.?|at least|requir(?:ed|es|ing)|hands[- ]on|relevant|total|overall|professional|prior|proven)\b", re.I)
    _NOT_BEFORE = re.compile(r"(?:\bpast|\blast|\bprevious|\bover the|\bnext|\bwithin|\bheritage|\bhistory|\bfounded|\blegacy|\bfor over|\bcelebrat\w*|\bserving|\bfiscal)\s*$", re.I)
    _NOT_AFTER = re.compile(r"^\s*(?:of\s+)?(?:[\w-]+\s+){0,2}(?:heritage|history|legacy|roadmap|strategy|plan|vision|bond|term|period|warranty|lease|anniversary|old|track record|excellence|innovation)\b", re.I)

    def experience(self, text: str):
        """The main experience requirement ({min, max, text}), ignoring phrases such as "150 years of history"."""
        found = []

        def consider(lo, hi, start, end, need_context):
            if not 0 < lo <= 30 or (hi is not None and not lo <= hi <= 35):
                return
            if self._NOT_BEFORE.search(text[max(0, start - 32):start]) or self._NOT_AFTER.search(text[end:end + 36]):
                return
            if need_context and not self._CONTEXT.search(text[max(0, start - 45):end + 45]):
                return
            found.append((lo, hi))

        tail = lambda m: re.search(r"(?:-|–|—|\bto\b)\s*$", text[max(0, m.start() - 6):m.start()], re.I)
        for m in self._RANGE.finditer(text):
            consider(int(m[1]), int(m[2]), m.start(), m.end(), True)
        for rx in (self._PLUS, self._PREFIX, self._WORDS):
            for m in rx.finditer(text):
                if not tail(m):
                    consider(int(m[1]), None, m.start(), m.end(), False)
        if not found:
            return None
        lo, hi = max(found, key=lambda f: (f[0], f[1] or 0))
        return {"min": lo, "max": hi, "text": f"{lo}–{hi} yrs" if hi else f"{lo}+ yrs"}

    # ------------------------------------------------------------ reading a description
    def read(self, title: str, description: str) -> dict:
        """Everything the scanner keeps from a description, so the full text need not be stored."""
        text = title + "\n" + description
        level, source = rules.level_of(title, description)
        return {"level": level, "level_source": source, "tools": rules.tools_in(text), "evidence": rules.tool_evidence(text),
                "penalized": [label for label, rx in self.languages if rx.search(text)], "exp_years": self.experience(description),
                "work_mode": rules.work_mode(text)}

    # ------------------------------------------------------------ points
    def freshness(self, age_hours, applicants):
        cfg = self.cfg["freshness"]
        points = cfg["unknown_age_points"]
        if age_hours is not None:
            points = next((b["points"] for b in cfg["age_points"] if age_hours <= b["max_hours"]), 0)
        bonus = cfg["unknown_applicant_points"]
        if applicants is not None:
            bonus = next((b["points"] for b in cfg["applicant_points"] if applicants <= b["max"]), 0)
        return min(self.cfg["weights"]["freshness"], points + bonus)

    def band(self, total):
        return next((b["label"] for b in self.cfg["bands"] if total >= b["min"]), None)

    def score(self, job: dict, age_hours=None) -> dict:
        """Return job plus employer, place, points and the reason it is left out, if any.

        `job["facts"]` holds what read() found; it is missing until a description has been read.
        """
        cfg, facts = self.cfg, job.get("facts")
        title = job.get("title", "")
        known = facts or {"level": rules.level_of(title)[0], "level_source": "title", "tools": rules.tools_in(title), "evidence": [], "penalized": [], "exp_years": None, "work_mode": rules.work_mode(title)}
        emp = self.match_employer(job.get("company", ""))
        place = self.locate_all(job.get("locations") or [job.get("location", "")], job.get("assume_india", False))
        function = rules.function_of(title)
        job = {**job, "employer_id": emp["id"] if emp else None, "category": emp["category"] if emp else None, "tier": emp["tier"] if emp else None,
               "city": place["city"], "cities": place["cities"], "function": function, "level": known["level"], "level_source": known["level_source"],
               "tools": known["tools"], "evidence": known["evidence"], "penalized": known["penalized"], "exp_years": known["exp_years"], "read": bool(facts),
               "work_mode": job.get("work_mode") or known["work_mode"] or rules.work_mode(job.get("location"))}
        if not known["level"] or not place["india"]:
            return {**job, "score": None, "band": None, "excluded": "pending_description" if place["india"] and not facts and job.get("grade_unknown") else "not_senior" if not known["level"] else "non_india"}
        w = cfg["weights"]
        tools = min(w["tools"], sum(cfg["tools"].get(t, 0) for t in known["tools"]))
        if emp:
            employer = cfg["employer"]["tier_points"][emp["tier"]]
        else:
            employer = cfg["employer"]["non_target_financial" if self.fin_rx.search(job.get("company", "") + " " + (job.get("industries") or "")) else "non_target_other"]
        parts = {"tools": tools, "function": cfg["function"][function], "seniority": cfg["seniority"][known["level"]], "employer": employer, "location": place["points"]}
        penalty = min(self.penalty_cap, len(known["penalized"]) * self.penalty_each)
        base, fresh = max(0, sum(parts.values()) - penalty), self.freshness(age_hours, job.get("applicants_n"))
        total = max(0, min(100, base + fresh))
        excluded = None if known["tools"] else "no_tool" if facts else "tool_unconfirmed"
        return {**job, "score": {**parts, "penalty": penalty, "base": base, "fresh": fresh, "total": total}, "excluded": excluded, "band": None if excluded else self.band(total)}
