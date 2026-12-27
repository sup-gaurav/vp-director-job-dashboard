"""Real-browser tests of the page, with made-up jobs and no network.

    python -m unittest discover -s tests          runs them in Chrome or Edge, without a window; skipped when neither is installed
    python tests/test_browser.py --serve          opens the same tests at a local address, to watch them in any browser

The checks are in tests/browser/: page.js covers every tab, marks.js covers skipping, reposts and scans that change a job's id.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_scanner as base  # noqa: E402  (also points the scanner's data folders at a temporary place)

ROOT, HERE = base.ROOT, base.ROOT / "tests" / "browser"
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json"}
BROWSERS = ["google-chrome", "google-chrome-stable", "chromium", "chrome", "msedge", r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]


def fixture():
    """48 jobs that went through the real scanner code, so the page gets exactly the fields a scan publishes."""
    s = base.scan()
    companies = ["Citi", "Barclays", "HSBC", "Goldman Sachs", "Deutsche Bank", "Morgan Stanley", "Nomura", "Acme Analytics"]
    topics = ["Data Analytics", "Credit Risk", "Regulatory Reporting", "Finance Transformation", "Model Validation", "Fraud Strategy"]
    grades, cities = ["Vice President", "Assistant Vice President", "Director", "Associate Director"], ["Pune", "Mumbai", "Bengaluru", "Gurugram", "Chennai", "Hyderabad"]
    tools = ["Python and SQL", "SQL and Tableau", "Python, SQL and SAS", "Power BI dashboards", "stakeholder management"]

    def add(platform, n, hours, **row):
        at = s.started - timedelta(hours=hours)
        s.keep(base.listing(platform, n, **row), s.started, (at, at, at, "hour"), "S01", assume_india=True)

    for i in range(48):
        text = f"{topics[i % 6]} lead number {i}. Needs {10 + i % 7}+ years of experience with {tools[i % 5]}." + base.LONG
        add(["linkedin", "indeed"][i % 2], 1000 + i, 1 + i * 1.4, title=f"{grades[i % 4]} - {topics[i % 6]} {i}", company=companies[i % 8], location=f"{cities[i % 6]}, India", text=text)
    for n, (city, hours) in enumerate([("Pune", 5), ("Mumbai", 5), ("Coimbatore", 6)]):
        add("linkedin", 2000 + n, hours, title="Vice President - Multi City SQL", location=f"{city}, Maharashtra, India")
    for n, hours in ((2100, 200), (2101, 2)):
        add("linkedin", n, hours, title="Vice President - Listed Again SQL", company="Citi")
    add("workday", 2200, 24 * 60, title="Director - Old Posting SQL", company="Nomura")
    add("linkedin", 2201, 3, title="Director - Old Posting SQL", company="Nomura")
    s.keep(base.listing("indeed", 2300, title="DGM - MIS and Analytics"), s.started, None, "I01")      # a near miss for the Coverage tab
    s.queries = [{"id": "C001", "kind": "company", "label": "Citi and 1 more", "employers": ["Citi", "HSBC"], "keywords": "VP", "window_hours": 7, "state": "ok", "returned": 3, "senior": 2}]
    s.merge()
    for i, job in enumerate(s.archive["jobs"].values()):       # half of them were found in an earlier scan
        if i % 2:
            job["first_seen"] = base.common.iso(s.started - timedelta(days=3))
    s.publish()
    return {f.name: f.read_bytes() for f in base.common.DATA.iterdir() if f.suffix == ".json"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, kind="application/json", code=200):
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path, srv = self.path.split("?")[0], self.server
        if path.startswith("/site/data/"):
            body = srv.data.get(path.rsplit("/", 1)[1])
            return self.reply(body or b"", code=200 if body else 404)
        file = HERE / "index.html" if path == "/" else HERE / path[9:] if path.startswith("/browser/") else ROOT / "site" / (path[6:] or "index.html") if path.startswith("/site/") else None
        if not file or not file.is_file():
            return self.reply(b"", code=404)
        body = file.read_bytes()
        if path == "/site/":                                    # no web fonts and no calls to GitHub during tests
            lines = [x for x in body.decode().splitlines() if "fontshare" not in x]
            body = "\n".join(lines).replace("<head>", "<head><script>const _f=fetch;window.fetch=(u,o)=>String(u).startsWith('data/')?_f(u,o):Promise.reject(new Error('offline'));</script>").encode()
        self.reply(body, TYPES.get(file.suffix, "text/plain"))

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/result":
            self.server.result = json.loads(body)
            self.server.finished.set()
        else:
            self.server.data[self.path.rsplit("/", 1)[1]] = body
        self.reply(b"{}")


def serve():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.data, server.result, server.finished = fixture(), None, threading.Event()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_port}/"


class BrowserTests(unittest.TestCase):
    def test_page_in_a_real_browser(self):
        binary = next(filter(None, map(shutil.which, filter(None, [os.environ.get("BROWSER_BIN"), *BROWSERS]))), None)
        if not binary:
            if os.environ.get("CI"):
                self.fail("No browser found on the build machine")
            self.skipTest("Chrome or Edge is not installed")
        server, url = serve()
        profile = tempfile.mkdtemp(prefix="vpdir-browser-")
        browser = subprocess.Popen([binary, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking",
                                    "--window-size=1440,1000", f"--user-data-dir={profile}", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            self.assertTrue(server.finished.wait(60), "the browser did not report a result within a minute")
        finally:
            browser.terminate()
            browser.wait(15)
            server.shutdown()
            server.server_close()
            shutil.rmtree(profile, ignore_errors=True)
        checks = server.result
        self.assertGreater(len(checks), 80)
        self.assertEqual([f"{c['suite']}: {c['name']} {c['detail']}" for c in checks if not c["ok"]], [])


if __name__ == "__main__":
    if "--serve" in sys.argv:
        print("Open", serve()[1], "and press Ctrl+C to stop", flush=True)
        threading.Event().wait()
    unittest.main()
