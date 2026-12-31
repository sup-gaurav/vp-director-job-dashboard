# VP & Director Dashboard

Finds VP and Director level jobs in India that name a data tool, ranks them, and publishes them on GitHub Pages every 3 hours.

**Live dashboard: https://sup-gaurav.github.io/vp-director-job-dashboard/**

Built on the framework of `analytical-dashboard`, aimed at senior, tool-driven roles.

## What gets shortlisted

A job must meet all three conditions. The score only sets the order; it never hides a job that qualifies.

| Condition | Met when |
|---|---|
| Level | The title says AVP, VP, SVP, EVP, Managing / Executive / Associate Director, Director, Chief officer, Head or Principal, or the description states the grade ("Corporate Title: Vice President"). "Analytics Head", "V.P." and "Sr. Dir" count; "Branch Head", "Principal Engineer", "Executive Assistant to the Director" and similar titles do not. |
| Tool | The title or description names at least one of Python, SQL, SAS, Power BI, Tableau, dashboarding, advanced Excel, VBA, Qlik, Looker, Alteryx, Snowflake, Databricks, Spark, a cloud warehouse, SPSS/Stata or another BI tool. Plain "MS Excel" or "MS Office" does not count. |
| Location | The workplace is in India. |

Jobs at the right level that name no tool, or whose description has not been read yet, are kept under "Show filtered-out" so nothing disappears silently.

### One entry per role

The same employer and title is one entry, however many sites, cities or listing numbers it appears under. Its `role_key` is `employer|title`; the city is not part of it. All cities are shown and searchable, and the best-scoring one is used for the score.

- Titles that name only a grade ("Vice President", "Senior Manager") are joined only when their descriptions match. If an employer uses one title for clearly different jobs, those stay apart too.
- The entry seen first keeps its id. The ids joined into it are listed in `alt_ids`.
- **Reposts** keep their first date. A role is marked as a repost when LinkedIn lists it again more than a day later, or when the employer's own site has had it for over 14 days longer than a job board. `original_posted_at` holds the earliest known date.

### Score, out of 100

Tools 30 · Function 22 · Seniority 20 · Employer 12 · Location 6 · Freshness 10, minus 5 for each software-development skill named (at most 20). Tier 1 is 80 and above, Tier 2 is 65 to 79, Tier 3 is below 65. All weights are in `config/scoring.json`, and the Logic tab shows them.

## The dashboard

| Tab | What it does |
|---|---|
| Shortlist | Headline numbers, Top 10 to apply, all roles as a table or cards, filters, bulk marking, CSV, compare, saved views |
| Tracker | Board of Saved, Applied, Interview, Offer and Closed roles, with notes and follow-up dates |
| Insights | Which tools, employers, cities, functions, levels and years of experience the market asks for |
| Employers | 326 target employers, their open roles and one-click searches |
| Search launcher | Every search as a link, including the sites that must be opened by hand |
| Coverage | What each source answered in the last scan, what it did not, and senior-sounding titles that were left out |
| Logic | The rules and weights in use |

Select a role to see the sentences that name each tool, the score breakdown and similar roles. Press `?` for keyboard shortcuts.

The list opens with the newest roles first and hides reposts and roles you skipped or applied to; both can be switched on with a tick box. **Skip** on a Top 10 pick hides it in one click. A skipped role stays hidden in later scans, even when it comes back under another listing number or city, because the page remembers the employer and title and the listing addresses as well as the id. Set it to **New** in the Tracker to bring it back.

Tracking, notes, saved views and your profile stay in your browser. Use **Tracker → Back up** to move them to another device.

## Where it looks

- **LinkedIn**: public, logged-out search pages. 36 level and tool searches, plus the target employers. Each search looks back only to its own last answer. Quiet employers share a search; the ones LinkedIn can only find by name take turns over 3 scans. Searches left unanswered go first next time, then those that find the most new roles. Requests are spaced several seconds apart, slow down when asked, and stop when told to. The plan is made in `scanner/plan.py`.
- **Indeed**: 12 searches, through JobSpy.
- **Employer career sites**: their own job search or site map, and public feeds on Oracle, SuccessFactors, Phenom, Avature, SmartRecruiters, PeopleStrong, Greenhouse, Lever, Ashby and Workday. `portal_url` and `portal_type` in `config/employers.json` say where and how. `robots.txt` is followed, and Workday employers take turns because it answers only a few per scan.
- **Naukri, Foundit, IIMJobs and others**: opened by hand from the Search launcher. Naukri asks for an interactive check, which the scanner does not try to get around.

There are no logins, proxies or CAPTCHA workarounds. A source that does not answer is reported as a gap, not as zero jobs.

## Running it

- **Automatic**: every 3 hours, at 01:53, 04:53, 07:53, 10:53, 13:53, 16:53, 19:53 and 22:53 IST.
- **By hand**: Refresh on the dashboard, or Actions → *VP and Director job scan* → Run workflow. A scan takes one to three hours; the page keeps the previous results until it finishes.
- **Daily list**: the 07:53 IST scan opens an issue in this repository with the top 10, and GitHub emails it to the owner. To stop it, add a repository variable `DIGEST_ISSUE` with the value `off`.

## Changing it

| To change | Edit |
|---|---|
| Tools, levels, functions | `scanner/rules.py` |
| What counts as the same role, or a repost | `scanner/roles.py` |
| Points, tiers, cities, skills that cost points | `config/scoring.json` |
| Searches | `config/search.json` |
| Target employers and their career sites | `config/employers.json` |

Pushing a change runs the tests, re-applies the settings to the stored results and republishes the page within minutes. Changed tool or level rules reach each job when it is next scanned.

```
pip install -r requirements.txt
python -m unittest discover -s tests        # offline tests; the page is tested in Chrome or Edge
python tests/test_browser.py --serve        # watch the page tests in your own browser
python -m scanner.pipeline                  # one full scan from this computer
python -m http.server 8000 -d site          # open http://localhost:8000
```
