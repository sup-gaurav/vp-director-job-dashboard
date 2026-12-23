# VP & Director Dashboard

Finds VP and Director level jobs in India that name a data tool, ranks them, and publishes them on GitHub Pages every 4 hours.

**Live dashboard: https://sup-gaurav.github.io/vp-director-job-dashboard/**

Built on the framework of `analytical-dashboard`, aimed at senior, tool-driven roles.

## What gets shortlisted

A job must meet all three conditions. The score only sets the order; it never hides a job that qualifies.

| Condition | Met when |
|---|---|
| Level | The title says AVP, VP, SVP, EVP, Managing / Executive / Associate Director, Director, Chief officer or Head, or the description states the grade ("Corporate Title: Vice President"). "Executive Assistant to the Director" and similar titles do not count. |
| Tool | The title or description names at least one of Python, SQL, SAS, Power BI, Tableau, dashboarding, advanced Excel, VBA, Qlik, Looker, Alteryx, Snowflake, Databricks, Spark, a cloud warehouse, SPSS/Stata or another BI tool. Plain "MS Excel" or "MS Office" does not count. |
| Location | The workplace is in India. |

Jobs at the right level that name no tool, or whose description has not been read yet, are kept under "Show filtered-out" so nothing disappears silently.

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
| Coverage | What each source answered in the last scan, and what it did not |
| Logic | The rules and weights in use |

Select a role to see the sentences that name each tool, the score breakdown and similar roles. Press `?` for keyboard shortcuts.

Tracking, notes, saved views and your profile stay in your browser. Use **Tracker → Back up** to move them to another device.

## Where it looks

- **LinkedIn**: public, logged-out search pages. 36 level and tool searches in every scan, plus a search for each target employer once every 3 scans. Requests are spaced several seconds apart, slow down when asked, and stop when told to.
- **Indeed**: 12 searches, through JobSpy.
- **Employer career sites**: public job feeds on Workday, Oracle, SuccessFactors, Greenhouse, Lever and Ashby. `robots.txt` is followed.
- **Naukri, Foundit, IIMJobs and others**: opened by hand from the Search launcher. Naukri asks for an interactive check, which the scanner does not try to get around.

There are no logins, proxies or CAPTCHA workarounds. A source that does not answer is reported as a gap, not as zero jobs.

## Running it

- **Automatic**: every 4 hours, first at 07:45 IST.
- **By hand**: Refresh on the dashboard, or Actions → *VP and Director job scan* → Run workflow. A scan takes one to three hours; the page keeps the previous results until it finishes.
- **Daily list**: the 07:45 IST scan opens an issue in this repository with the top 10, and GitHub emails it to the owner. To stop it, add a repository variable `DIGEST_ISSUE` with the value `off`.

## Changing it

| To change | Edit |
|---|---|
| Tools, levels, functions | `scanner/rules.py` |
| Points, tiers, cities, skills that cost points | `config/scoring.json` |
| Searches | `config/search.json` |
| Target employers and their career sites | `config/employers.json` |

Pushing a change runs the tests, re-applies the settings to the stored results and republishes the page within minutes. Changed tool or level rules reach each job when it is next scanned.

```
pip install -r requirements.txt
python -m unittest discover -s tests        # offline tests
python -m scanner.pipeline                  # one full scan from this computer
python -m http.server 8000 -d site          # open http://localhost:8000
```
