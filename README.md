# VP & Director Job Dashboard — Gaurav Singh

Finds VP and Director level jobs in India that ask for a data tool, and publishes them on GitHub Pages. Built on the framework of `credit-risk-dashboard`, without the credit-risk restriction.

## What gets shortlisted

A job must pass all four rules:

| Rule | Passes when |
|---|---|
| Level | The title says VP, AVP, SVP, EVP, Vice President, Director (any kind) or Head of. If a bank states the grade only in the description ("Corporate Title: Vice President"), that counts too. Assistants *to* a Director do not. |
| Tool | The title or description names at least one of: Python, SQL, SAS, Power BI, Tableau, dashboards, advanced Excel, VBA, R, Qlik, Looker, Alteryx, Snowflake, Databricks, Spark, BigQuery/Redshift/Synapse, SPSS/Stata/MATLAB, or another BI tool. Plain "MS Office" or "MS Excel" does not count. |
| Location | India |
| Freshness | Posted within 48 hours, using the same strict rule as the original dashboard |

Points (level, tools, job type, city, preferred company) only decide the order. They never remove a job.

**To change the rules, edit `quality.py`.** `TOOLS` and `LEVELS` are plain lists at the top. Ranking weights and search terms are in `scanner.py`, and employers are in `config/employers.csv`.

## Where it looks

1. **LinkedIn**: each seniority wording paired with each tool, then each employer by name. LinkedIn does not allow its job pages to be read automatically, so these jobs arrive without a description. They appear under **Tool not confirmed**, never in the shortlist.
2. **Indeed**: every VP/Director title in India, with full descriptions.
3. **Employer career sites**: read directly where the site uses Workday, Oracle Recruiting, SuccessFactors, Lever, Greenhouse or Ashby, or publishes standard job data. Other sites are listed as gaps in `site/coverage.json`, not counted as having no jobs.

The scanner follows each site's robots rules, makes one request at a time per vendor, and backs off when asked. It does not log in, use proxies, solve CAPTCHAs or apply to anything.

## Setting it up on GitHub

1. Create a **public** repository and push these files to its `main` branch.
2. In **Settings → Pages**, set the source to **GitHub Actions**.
3. In **Actions**, run **VP Director Dashboard** once. It then runs every six hours.

The page works out its own repository name from its address, so nothing needs editing.

## How a scan behaves

- Every run covers all sources again. If LinkedIn asks us to slow down, its place is saved and the next run continues from there, without holding up the others.
- If a run uses up its time (150 minutes), it publishes what it has and the next run carries on.
- **Mark applied** is saved in your browser only.
- The code and job data in a public repository are public. Do not commit a resume, passwords or private notes.

## Differences from credit-risk-dashboard

- The original stayed on one scan pass from 15 November because LinkedIn was always waiting to resume, so Indeed and the employers were never scanned again. Each run is now a full pass.
- Workday sites stopped after 40 jobs. Paging now works and is limited to India.
- Added readers for Oracle Recruiting and SuccessFactors.
- Left out `runner.py`, `free_scan.py`, `free_adapters.py` and `scan-batch.yml`, which the live workflow no longer used.

## Tests

```
python -m unittest discover -s tests -v
```
