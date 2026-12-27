"""Live Playwright E2E verification for all 50 dashboard features against REAL site/data/*.json.

Usage:
    python3 tests/verify_features.py --batch 1
    python3 tests/verify_features.py --upto 2
    python3 tests/verify_features.py --all
"""
import argparse
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def start_server():
    handler = functools.partial(QuietHandler, directory=str(SITE))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{port}/"


def check_clean(page, label, check_overflow=True):
    # Check no literal undefined / NaN / [object in main
    bad = page.evaluate("""() => {
        const txt = document.querySelector('#main')?.textContent || '';
        const hits = [];
        if (/\\bundefined\\b/.test(txt)) hits.push('undefined');
        if (/\\bNaN\\b/.test(txt)) hits.push('NaN');
        if (/\\[object /.test(txt)) hits.push('[object');
        return hits;
    }""")
    assert not bad, f"[{label}] Bad text in #main: {bad}"
    if check_overflow:
        ov = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 2")
        assert not ov, f"[{label}] Horizontal overflow detected: scrollWidth > innerWidth"


def reset_to_clean(page, url, clear_storage=False):
    if clear_storage:
        if page.url == "about:blank" or not page.url.startswith(url):
            page.goto(url + "#shortlist?w=0", wait_until="domcontentloaded")
            page.wait_for_selector('[data-testid="text-count"]', timeout=15000)
        page.evaluate("() => { localStorage.clear(); }")
        page.goto("about:blank")
    page.goto(url + "#shortlist?w=0", wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="text-count"]', timeout=15000)


def run_batch_1(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        if not cond:
            print(f"  FAIL #{num} {name}: {detail}")
        else:
            print(f"  PASS #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)
    total = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    assert total > 50, f"Expected real jobs data (>50), got {total}"

    # #1 Advanced Boolean, Field & Negative Search Parser
    page.fill('#q', 'python OR sql -intern')
    page.wait_for_timeout(260)
    c_or = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    page.fill('#q', 'score:>=80')
    page.wait_for_timeout(260)
    c_sc = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    sc_ok = page.evaluate("() => filtered().every(r => r.L.total >= 80)")
    page.fill('#q', '/risk|analytics/i')
    page.wait_for_timeout(260)
    c_rx = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    page.click('[data-testid="button-search-help"]')
    help_open = page.locator('#modal[open]').count() == 1
    page.click('[data-testid="button-close-modal"]')
    ok(1, "Advanced Boolean/Field/Regex Search", c_or > 0 and c_sc > 0 and sc_ok and c_rx > 0 and help_open,
       f"(OR={c_or}, score>=80:{c_sc}, regex={c_rx})")

    # #2 Search Match Term Highlighting
    page.fill('#q', 'python')
    page.wait_for_timeout(260)
    marks_table = page.locator('mark.hl-match').count()
    page.locator('tbody tr[data-open]').first.click()
    page.wait_for_selector('#drawer[open]')
    marks_drawer = page.locator('#drawer mark.hl-match').count()
    page.click('[data-testid="button-close-drawer"]')
    ok(2, "Search Match Term Highlighting", marks_table > 0 and marks_drawer > 0,
       f"(table={marks_table}, drawer={marks_drawer})")

    # #3 Active Filter Pills Bar
    pills_count = page.locator('[data-testid="active-filter-pills"] .filter-pill').count()
    page.locator('[data-rm-filter="text:q"]').click()
    page.wait_for_timeout(100)
    q_after = page.locator('#q').input_value()
    ok(3, "Active Filter Pills Bar", pills_count >= 2 and q_after == "", f"(pills={pills_count})")

    # #4 Multi-Facet Filter Extensions
    page.click('[data-testid="button-more-filters"]')
    page.wait_for_selector('[data-testid="more-facets"]')
    page.select_option('[data-testid="filter-min-score"]', '80')
    c_ms = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    ms_ok = page.evaluate("() => filtered().every(r => r.L.total >= 80)")
    page.locator('[data-tmode="any"]').click()
    page.locator('[data-tool="Python"]').click()
    page.locator('[data-tool="SAS"]').click()
    c_any = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    page.locator('[data-xtool="Tableau"]').click()
    hash_ok = page.evaluate("() => location.hash.includes('tmode=any') && location.hash.includes('minScore=80')")
    page.locator('[data-t="hasSalary"]').check()
    c_sal = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    ok(4, "Multi-Facet Filter Extensions", c_ms > 0 and ms_ok and c_any >= 0 and hash_ok and c_sal >= 0,
       f"(score80={c_ms}, anyTool={c_any}, salary={c_sal})")

    # #5 Quick Smart Filter Presets & View Manager
    page.click('[data-testid="button-clear-filters"]')
    if not page.locator('[data-testid="more-filters"]').is_visible():
        page.click('[data-testid="button-more-filters"]')
    page.click('[data-testid="preset-multi-platform"]')
    c_mp = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    mp_ok = page.evaluate("() => filtered().every(r => r.j.platforms.length >= 2)")
    if not page.locator('[data-testid="more-filters"]').is_visible():
        page.click('[data-testid="button-more-filters"]')
    page.click('[data-testid="button-manage-views"]')
    page.wait_for_selector('[data-testid="vm-save-current"]')
    page.fill('#vm-new-name', 'Multi Source Roles')
    page.click('[data-testid="vm-save-current"]')
    page.wait_for_timeout(100)
    saved_cnt = page.locator('[data-testid="vm-list"] .vm-item').count()
    page.click('[data-testid="vm-pin-0"]')
    page.click('[data-testid="button-close-modal"]')
    # Reload and verify persistence
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="text-count"]', timeout=15000)
    persisted = page.evaluate("() => S.views.length === 1 && S.views[0].name === 'Multi Source Roles' && S.views[0].pinned === true")
    ok(5, "Smart Presets & View Manager", mp_ok and saved_cnt == 1 and persisted,
       f"(multiPlatform={c_mp}, persisted={persisted})")

    check_clean(page, "batch1-desktop")


def run_batch_2(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)

    # #6 Global Command Palette (Ctrl+K)
    page.keyboard.press("Control+k")
    page.wait_for_selector('[data-testid="input-cmd-palette"]')
    page.fill('[data-testid="input-cmd-palette"]', 'insight')
    page.wait_for_timeout(100)
    cmd_cnt = page.locator('[data-testid="cmd-palette-list"] .cmd-item').count()
    page.keyboard.press("Enter")
    page.wait_for_timeout(150)
    switched = page.evaluate("() => S.tab === 'insights'")
    # Also test clicking button
    page.click('[data-testid="button-cmd-palette"]')
    page.wait_for_selector('[data-testid="input-cmd-palette"]')
    page.fill('[data-testid="input-cmd-palette"]', 'Shortlist')
    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    ok(6, "Global Command Palette (Ctrl+K)", cmd_cnt >= 1 and switched and page.evaluate("() => S.tab === 'shortlist'"),
       f"(matches={cmd_cnt}, navigated={switched})")

    # #7 Multi-Step Global Undo / Redo History Stack
    ids = page.evaluate("() => filtered().slice(0, 2).map(r => r.j.id)")
    page.evaluate(f"() => {{ markMany(['{ids[0]}'], 'saved'); markMany(['{ids[1]}'], 'skip'); }}")
    c_before = page.evaluate("() => Object.keys(S.track).length")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(100)
    c_u1 = page.evaluate("() => Object.keys(S.track).length")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(100)
    c_u2 = page.evaluate("() => Object.keys(S.track).length")
    page.keyboard.press("Control+Shift+z")
    page.wait_for_timeout(100)
    c_r1 = page.evaluate("() => Object.keys(S.track).length")
    ok(7, "Multi-Step Undo/Redo Stack", c_before == 2 and c_u1 == 1 and c_u2 == 0 and c_r1 == 1,
       f"(before={c_before}, u1={c_u1}, u2={c_u2}, redo={c_r1})")

    # #8 Recently Viewed Roles & Pinned Quick Views Strip
    page.locator('tbody tr[data-open]').first.click()
    page.wait_for_selector('#drawer[open]')
    page.click('[data-testid="button-close-drawer"]')
    rec_cnt = page.evaluate("() => VP.state.ext.recent.length")
    page.evaluate("() => { S.views = [{name: 'Pinned Test', q: 'w=30', pinned: true}]; store.set('views', S.views); render(); }")
    pin_vis = page.locator('[data-testid="pinned-views"]').is_visible()
    page.click('[data-testid="button-tools-menu"]')
    page.wait_for_selector('[data-testid="tools-menu-grid"]')
    page.click('[data-tools-run="recents"]')
    page.wait_for_selector('#modal[open]')
    rec_rows = page.locator('#modal tbody tr').count()
    page.click('[data-testid="button-close-modal"]')
    ok(8, "Recently Viewed & Pinned Strip", rec_cnt >= 1 and pin_vis and rec_rows >= 1,
       f"(recent={rec_cnt}, pinnedVisible={pin_vis})")

    # #9 Customizable Table Columns & Display Density
    page.click('[data-testid="button-view-options"]')
    page.wait_for_selector('[data-testid="density-compact"]')
    page.click('[data-testid="density-compact"]')
    page.locator('[data-testid="col-toggle-salary"]').check()
    page.locator('[data-testid="col-toggle-fit"]').check()
    page.click('[data-testid="button-close-modal"]')
    has_sal_col = page.evaluate("() => document.querySelector('[data-testid=\"table-roles\"] thead').textContent.includes('Salary')")
    density_ok = page.evaluate("() => document.querySelector('#main').dataset.density === 'compact'")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="text-count"]', timeout=15000)
    persisted_col = page.evaluate("() => VP.state.ext.prefs.density === 'compact' && VP.state.ext.prefs.cols.salary === true")
    ok(9, "Customizable Columns & Density", has_sal_col and density_ok and persisted_col,
       f"(salaryCol={has_sal_col}, persisted={persisted_col})")

    # #10 Smart Pagination & Virtualized All Mode
    page.select_option('[data-testid="select-page-size"]', '25')
    page.wait_for_timeout(120)
    rows_25 = page.locator('[data-testid="table-roles"] tbody tr:not(.virt-spacer)').count()
    page.select_option('[data-testid="select-page-size"]', 'virtual')
    page.wait_for_timeout(150)
    virt_txt = page.locator('[data-testid="pagination-bar"]').inner_text()
    virt_rows = page.locator('[data-testid="table-roles"] tbody tr:not(.virt-spacer)').count()
    page.select_option('[data-testid="select-page-size"]', '50')
    ok(10, "Smart Pagination & Virtualization", rows_25 == 25 and "Virtualized" in virt_txt and virt_rows > 0 and virt_rows < 80,
       f"(page25={rows_25}, virtRendered={virt_rows})")

    check_clean(page, "batch2-desktop")


def run_batch_3(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)

    # #11 Custom Role Tags & Priority Matrix
    first_id = page.evaluate("() => filtered()[0].j.id")
    first_co = page.evaluate("() => filtered()[0].j.company")
    page.locator(f'tbody tr[data-open="{first_id}"]').click()
    page.wait_for_selector('[data-testid="role-meta-controls"]')
    page.click('[data-testid="prio-high"]')
    page.fill('#custom-tag-input', 'Exec Sponsor')
    page.click('[data-testid="button-add-tag"]')
    page.click('[data-testid="button-close-drawer"]')
    badge_p1 = page.locator(f'tbody [data-testid="badge-prio-{first_id}"]').is_visible()
    track_untouched = page.evaluate(f"() => !S.track['{first_id}'] && VP.state.ext.meta['{first_id}'].tags.includes('Exec Sponsor')")
    ok(11, "Custom Role Tags & Priority Matrix", badge_p1 and track_untouched, f"(p1Badge={badge_p1}, trackClean={track_untouched})")

    # #12 Snooze / Remind Later Workflow
    total_before = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    page.locator(f'tbody tr[data-open="{first_id}"]').click()
    page.wait_for_selector('[data-testid="snooze-3d"]')
    page.click('[data-testid="snooze-3d"]')
    page.click('[data-testid="button-close-drawer"]')
    total_after = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    # Simulate expired snooze
    page.evaluate(f"() => {{ VP.state.ext.snooze['{first_id}'].until = '2020-01-01'; VP.state.saveExt('snooze'); render(); }}")
    due_banner = page.locator('[data-testid="note-snooze-due"]').is_visible()
    page.click('[data-dismiss-due-snoozes="1"]')
    ok(12, "Snooze / Remind Later Workflow", total_after == total_before - 1 and due_banner, f"({total_before}->{total_after}, dueBanner={due_banner})")

    # #13 Rapid Triage / Focus Review Mode
    page.click('[data-testid="button-triage"]')
    page.wait_for_selector('[data-testid="triage-card"]')
    page.click('[data-testid="triage-save"]')
    page.wait_for_timeout(100)
    triage_stats = page.locator('[data-testid="triage-stats"]').inner_text()
    page.click('[data-testid="button-close-modal"]')
    ok(13, "Rapid Triage Mode", "Saved: 1" in triage_stats and "Reviewed: 1" in triage_stats, triage_stats.replace('\n', ' '))

    # #14 Company Watchlist & Mute/Blocklist
    page.evaluate("() => { S.track = {}; store.del('track'); render(); }")
    before_mute = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    page.evaluate(f"() => {{ VP.workflow.toggleWatch({json.dumps(first_co)}); }}")
    watch_badge = page.locator('.tag.watched').count() > 0
    page.evaluate(f"() => {{ VP.workflow.toggleMute({json.dumps(first_co)}); }}")
    after_mute = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    mute_note = page.locator('[data-testid="note-muted-hidden"]').is_visible()
    page.evaluate(f"() => {{ VP.workflow.toggleMute({json.dumps(first_co)}); VP.workflow.toggleWatch({json.dumps(first_co)}); }}")
    ok(14, "Company Watchlist & Mute List", watch_badge and after_mute < before_mute and mute_note, f"(before={before_mute}, afterMute={after_mute})")

    # #15 Smart Role Comparison Upgrade
    checks = page.locator('[data-select-job]').all()[:3]
    for c in checks:
        c.check()
    page.click('[data-testid="button-compare"]')
    page.wait_for_selector('.compare')
    cmp_cols = page.locator('.compare tr:first-child td').count()
    has_breakdown = page.evaluate("() => document.querySelector('.compare').textContent.includes('Score: Tools')")
    has_md_btn = page.locator('[data-testid="button-copy-compare-md"]').is_visible()
    page.click('[data-testid="button-close-modal"]')
    ok(15, "Smart Role Comparison Upgrade", cmp_cols == 3 and has_breakdown and has_md_btn, f"(cols={cmp_cols}, breakdown={has_breakdown})")

    check_clean(page, "batch3-desktop")


def run_batch_4(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)
    first_id = page.evaluate("() => filtered()[0].j.id")
    page.locator(f'tbody tr[data-open="{first_id}"]').click()
    page.wait_for_selector('[data-testid="drawer-tab-prep"]')
    page.click('[data-testid="drawer-tab-prep"]')
    page.wait_for_selector('[data-testid="drawer-prep-panel"]')

    # #16 Structured Application Checklist & Prep Milestones
    page.locator('[data-testid="chk-item-0"]').check()
    page.locator('[data-testid="chk-item-1"]').check()
    page.fill('#chk-new-input', 'Review annual report')
    page.click('[data-testid="chk-add-btn"]')
    prog = page.locator('[data-testid="checklist-progress"]').inner_text()
    ok(16, "Application Prep Checklist", "2/7" in prog, prog)

    # #17 Recruiter & Referral Contact Log per Role
    page.fill('#contact-add-form [name="name"]', 'Priya Sharma')
    page.fill('#contact-add-form [name="channel"]', 'https://linkedin.com/in/priya-test')
    page.click('[data-testid="contact-add-btn"]')
    ct_ok = page.evaluate(f"() => (VP.state.getMeta('{first_id}').contacts || []).some(c => c.name === 'Priya Sharma')")
    ok(17, "Recruiter & Referral Contact Log", ct_ok, f"(saved={ct_ok})")

    # #18 Compensation & Offer Comparison Worksheet
    page.fill('[data-testid="comp-fixed"]', '80')
    page.locator('[data-testid="comp-fixed"]').dispatch_event('change')
    page.fill('[data-testid="comp-variable"]', '20')
    page.locator('[data-testid="comp-variable"]').dispatch_event('change')
    ctc_txt = page.locator('#ctc-total-val').inner_text()
    ok(18, "Compensation Worksheet", "100.0" in ctc_txt, ctc_txt)

    # #19 Interview Rounds & Feedback Timeline
    page.fill('#interview-add-form [name="interviewer"]', 'VP Analytics')
    page.click('[data-testid="interview-add-btn"]')
    iv_ok = page.evaluate(f"() => (VP.state.getMeta('{first_id}').interviews || []).length === 1")
    ok(19, "Interview Rounds Timeline", iv_ok, f"(rounds={1 if iv_ok else 0})")

    # #20 Contextual Outreach & Cover-Note Generator
    page.click('[data-testid="drawer-tab-outreach"]')
    page.wait_for_selector('[data-testid="drawer-outreach-panel"]')
    body_txt = page.locator('[data-testid="outreach-body"]').input_value()
    first_co = page.evaluate(f"() => S.jobs.find(j => j.id === '{first_id}').company")
    cnt_txt = page.locator('#outreach-char-count').inner_text()
    ok(20, "Outreach Message Generator", first_co in body_txt and "chars" in cnt_txt, f"(companyInterpolated={first_co in body_txt})")

    # Verify opening a DIFFERENT role resets inner tab to Overview
    page.click('[data-testid="button-close-drawer"]')
    second_id = page.evaluate("() => filtered()[1].j.id")
    page.locator(f'tbody tr[data-open="{second_id}"]').click()
    assert page.locator('#note').is_visible(), "Expected drawerTab to reset to overview for a different role"
    page.click('[data-testid="button-close-drawer"]')

    check_clean(page, "batch4-desktop")


def run_batch_5(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)
    ids = page.evaluate("() => filtered().slice(0, 3).map(r => r.j.id)")
    old_iso = "2025-01-01T00:00:00Z"
    page.evaluate(f"""() => {{
        markMany(['{ids[0]}'], 'saved');
        markMany(['{ids[1]}'], 'applied');
        markMany(['{ids[2]}'], 'rejected');
        S.track['{ids[0]}'].at = '{old_iso}';
        store.set('track', S.track);
        VP.state.setMeta('{ids[1]}', {{priority: 'high', subStatus: 'Recruiter Screen', tags: ['Dream Role']}});
        VP.state.setMeta('{ids[2]}', {{closeReason: 'Comp Mismatch'}});
        go('tracker');
    }}""")
    page.wait_for_selector('[data-testid="tracker-filters"]')

    # #21 Tracker Multi-View Switcher (Board / Table / Agenda)
    board_ok = page.locator('.board .tcard').count() == 3
    page.click('[data-testid="tracker-view-table"]')
    table_ok = page.locator('[data-testid="tracker-table"] tbody tr').count() == 3
    page.click('[data-testid="tracker-view-agenda"]')
    agenda_ok = page.locator('[data-testid="tracker-agenda"]').is_visible()
    page.click('[data-testid="tracker-view-board"]')
    ok(21, "Tracker Multi-View (Board/Table/Agenda)", board_ok and table_ok and agenda_ok, f"(board={board_ok}, table={table_ok}, agenda={agenda_ok})")

    # #22 Tracker Search, Filters & Bulk Pipeline Ops
    page.select_option('[data-tf="priority"]', 'high')
    page.wait_for_timeout(100)
    f_cnt = page.locator('.tcard').count()
    page.select_option('[data-tf="priority"]', '')
    page.click('[data-testid="tracker-view-table"]')
    page.locator(f'[data-tsel="{ids[0]}"]').check()
    page.click('[data-tbulk="interview"]')
    bulk_moved = page.evaluate(f"() => S.track['{ids[0]}'].s === 'interview'")
    page.click('[data-testid="tracker-view-board"]')
    ok(22, "Tracker Filters & Bulk Ops", f_cnt == 1 and bulk_moved, f"(prioFiltered={f_cnt}, bulkMoved={bulk_moved})")

    # #23 Stale Application Alerts & Days-in-Stage Badges
    page.evaluate(f"() => {{ S.track['{ids[1]}'].at = '{old_iso}'; store.set('track', S.track); render(); }}")
    stale_ok = page.locator('[data-testid="badge-stale"]').count() >= 1
    ok(23, "Stale Application Alerts", stale_ok, f"(staleBadges={page.locator('[data-testid=\"badge-stale\"]').count()})")

    # #24 Custom Sub-Statuses & Closure Reason Capture
    sub_ok = page.locator('[data-testid="badge-substatus"]').inner_text() == 'Recruiter Screen'
    cr_ok = page.locator('[data-testid="badge-closereason"]').inner_text() == 'Comp Mismatch'
    ok(24, "Sub-Statuses & Closure Reasons", sub_ok and cr_ok, f"(sub={sub_ok}, close={cr_ok})")

    # #25 Weekly Application Goals & Activity Streak
    goals_txt = page.locator('[data-testid="tracker-goals"]').inner_text()
    page.locator('[data-goal-key="applications"]').fill('8')
    page.locator('[data-goal-key="applications"]').dispatch_event('change')
    g_saved = page.evaluate("() => VP.state.ext.goals.applications === 8")
    ok(25, "Weekly Goals & Activity Streak", "active day" in goals_txt and g_saved, f"(savedTarget=8:{g_saved})")

    check_clean(page, "batch5-desktop")


def run_batch_6(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)
    page.click('[data-testid="tab-insights"]')
    page.wait_for_selector('[data-testid="chart-score-histogram"]')

    # #26 Score Distribution Histogram
    hist_bars = page.locator('[data-testid="chart-score-histogram"] .hist-bar').count()
    ok(26, "Score Distribution Histogram", hist_bars == 10, f"(bins={hist_bars})")

    # #27 Tool Co-Occurrence Matrix
    hm_cells = page.locator('[data-testid="chart-tool-matrix"] .hm-cell').count()
    ok(27, "Tool Co-Occurrence Matrix", hm_cells >= 16, f"(cells={hm_cells})")

    # #28 Multi-Scan Velocity SVG Trend
    vel_ok = page.locator('[data-testid="chart-velocity"] svg polyline').count() == 3
    ok(28, "Scan Velocity SVG Trend", vel_ok, f"(series=3:{vel_ok})")

    # #29 Personal Profile Skill-Gap Analyzer
    cta_ok = page.locator('[data-testid="skill-gap-cta"]').is_visible()
    page.evaluate("() => { S.profile = {tools: ['SQL'], cities: [], levels: [], functions: [], years: '12'}; store.set('profile', S.profile); render(); }")
    page.wait_for_selector('[data-testid="skill-gap-panel"]')
    add_btn = page.locator('[data-add-profile-tool]').first
    tool_name = add_btn.get_attribute('data-add-profile-tool')
    add_btn.click()
    added_ok = page.evaluate(f"() => S.profile.tools.includes({json.dumps(tool_name)})")
    ok(29, "Profile Skill-Gap Analyzer", cta_ok and added_ok, f"(addedTool={tool_name}:{added_ok})")

    # #30 Interactive What-If Score Weight Simulator
    page.click('[data-testid="tab-logic"]')
    page.wait_for_selector('[data-testid="what-if-simulator"]')
    page.evaluate("() => { const s = document.querySelector('[data-sim-slider-tools]') || document.querySelector('[data-testid=\"sim-slider-tools\"]'); s.value = '50'; s.dispatchEvent(new Event('input', {bubbles: true})); }")
    sim_saved = page.evaluate("() => VP.state.ext.prefs.customWeights?.tools === 50")
    page.click('[data-testid="sim-reset"]')
    sim_reset = page.evaluate("() => VP.state.ext.prefs.customWeights === null")
    ok(30, "What-If Score Simulator", sim_saved and sim_reset, f"(saved={sim_saved}, reset={sim_reset})")

    check_clean(page, "batch6-desktop")


def run_batch_7(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)
    page.click('[data-testid="tab-employers"]')
    page.wait_for_selector('[data-testid="employer-kpis"]')

    # #31 Employer Intelligence Drawer & Pulse
    page.locator('[data-testid^="open-emp-"]').first.click()
    page.wait_for_selector('[data-testid="drawer-employer"]')
    page.fill('#emp-note-input', 'Strong risk analytics leadership')
    page.locator('#emp-note-input').dispatch_event('input')
    emp_note_ok = page.evaluate("() => Object.values(VP.state.ext.emp_notes).some(v => v.includes('risk analytics'))")
    page.click('[data-testid="button-close-drawer"]')
    ok(31, "Employer Intelligence Drawer", emp_note_ok, f"(notePersisted={emp_note_ok})")

    # #32 Employers Tab Sorting, Multi-Facet Filters & KPIs
    kpis_ok = page.locator('[data-testid="employer-kpis"] .kpi').count() == 4
    page.click('[data-esort="h72"]')
    no_group = page.locator('.grouphead').count() == 0
    page.click('[data-esort="category"]')
    has_group = page.locator('.grouphead').count() > 1
    page.select_option('[data-emp-extra="portal"]', 'ok')
    ok_rows = page.locator('[data-testid^="row-employer-"]').count()
    page.select_option('[data-emp-extra="portal"]', '')
    ok(32, "Employers KPIs, Sort & Filters", kpis_ok and no_group and has_group and ok_rows > 0, f"(workingPortals={ok_rows})")

    # #33 Custom Search Builder & Saved Queries
    page.click('[data-testid="tab-launcher"]')
    page.wait_for_selector('[data-testid="custom-search-builder"]')
    page.select_option('#cs-platform', 'ats')
    page.select_option('#cs-city', 'Bengaluru')
    page.click('[data-testid="cs-save"]')
    cs_ok = page.evaluate("() => VP.state.ext.custom_searches.length === 1")
    ok(33, "Custom Search Builder", cs_ok, f"(savedSearches={1 if cs_ok else 0})")

    # #34 Launcher Gap Filter & Check-Cadence History
    page.click('[data-testid="button-launcher-gaps"]')
    gaps_active = page.evaluate("() => VP.state.ext.launcherGapsOnly === true")
    page.click('[data-testid="button-launcher-gaps"]')
    page.locator('[data-check]').first.click()
    ch_ok = page.evaluate("() => Object.values(VP.state.ext.check_history).some(a => a.length >= 1)")
    ok(34, "Launcher Gap Filter & History", gaps_active and ch_ok, f"(gapsToggle={gaps_active}, checkHist={ch_ok})")

    # #35 Application Conversion Funnel on Tracker
    page.evaluate("() => { const id = filtered()[0].j.id; markMany([id], 'saved'); markMany([id], 'applied'); go('tracker'); }")
    page.wait_for_selector('[data-testid="tracker-funnel"]')
    f_txt = page.locator('[data-testid="tracker-funnel"]').inner_text()
    ok(35, "Tracker Conversion Funnel", "100%" in f_txt and "Saved" in f_txt and "Applied" in f_txt, "(funnelRendered=True)")

    check_clean(page, "batch7-desktop")


def run_batch_8(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)

    # #36 Multi-Format Export Hub
    page.click('[data-testid="button-export-hub"]')
    page.wait_for_selector('[data-testid="export-hub"]')
    has_opts = page.locator('[data-testid="export-format"] option').count() == 4
    page.click('[data-testid="button-close-modal"]')
    ok(36, "Multi-Format Export Hub", has_opts, f"(formats=4:{has_opts})")

    # #37 Calendar .ics Export
    ics_txt = page.evaluate("""() => {
        const id = filtered()[0].j.id;
        setTrackField(id, 'follow', today());
        return VP.data.buildICS([id]);
    }""")
    ok(37, "Calendar .ics Export", "BEGIN:VCALENDAR" in ics_txt and "BEGIN:VEVENT" in ics_txt and "VALARM" in ics_txt, f"(len={len(ics_txt)})")

    # #38 Interactive Daily Briefing / Digest Viewer
    page.click('[data-testid="button-digest"]')
    page.wait_for_selector('[data-testid="digest-live"]')
    dig_txt = page.locator('[data-testid="digest-live"]').inner_text()
    page.click('[data-testid="button-close-modal"]')
    ok(38, "Daily Executive Briefing", "top 5 open picks" in dig_txt.lower(), "(liveBriefingRendered=True)")

    # #39 Smart Backup Diff, Selective Restore & Conflict Resolver
    page.evaluate("() => { const id = filtered()[0].j.id; markMany([id], 'saved'); }")
    ext_bkp = page.evaluate("() => JSON.parse(VP.data.buildExtendedBackup())")
    has_ext = ext_bkp.get("kind") == "vpdir-backup" and "ext_meta" in ext_bkp and "watchlist" in ext_bkp
    page.evaluate("() => go('tracker')")
    page.click('[data-testid="button-restore-diff"]')
    page.wait_for_selector('[data-testid="restore-diff-modal"]')
    page.click('[data-testid="button-close-modal"]')
    ok(39, "Extended Backup & Smart Restore", has_ext, f"(hasExtendedFields={has_ext})")

    # #40 Import External Roles (Manual Job Entry)
    page.click('[data-testid="tab-shortlist"]')
    before_add = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    page.click('[data-testid="button-add-job"]')
    page.wait_for_selector('[data-testid="manual-job-form"]')
    page.fill('#manual-job-form [name="title"]', 'VP - Strategic Analytics (Manual)')
    page.fill('#manual-job-form [name="company"]', 'JPMorgan Chase')
    page.locator('#manual-job-form [value="Python"]').check()
    page.click('[data-testid="manual-job-submit"]')
    page.wait_for_timeout(150)
    after_add = int(page.locator('[data-testid="text-count"]').inner_text().split()[0])
    manual_badge = page.locator('.tag.custom-job').count() >= 1
    ok(40, "Manual External Role Import", after_add == before_add + 1 and manual_badge, f"({before_add}->{after_add}, badge={manual_badge})")

    check_clean(page, "batch8-desktop")


def run_batch_9(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)
    page.wait_for_timeout(400)  # allow async IDB snapshot write

    # #41 Offline Snapshot Cache in IndexedDB
    cached_ok = page.evaluate("""async () => {
        const s = await VP.data.idbGet('latest');
        return !!(s && s.cfg && s.status && Array.isArray(s.jobs) && s.jobs.length > 50);
    }""")
    ok(41, "Offline IndexedDB Snapshot Cache", cached_ok, f"(cachedJobsPresent={cached_ok})")

    # #42 Scan Diff & Market Change Tracker
    page.click('[data-testid="button-scan-delta"]')
    page.wait_for_selector('[data-testid="scan-delta-kpis"]')
    delta_txt = page.locator('[data-testid="scan-delta-kpis"]').inner_text()
    page.click('[data-testid="button-close-modal"]')
    ok(42, "Scan Delta Change Tracker", "New roles" in delta_txt or "NEW ROLES" in delta_txt.upper(), "(deltaModalRendered=True)")

    # #43 Cross-Tab Live Sync Broadcaster (conflict-safe _at merge)
    sync_ok = page.evaluate("""() => {
        VP.state.setMeta('sync-test-1', {priority: 'low', tags: ['A']});
        const newer = JSON.stringify({'sync-test-1': {priority: 'high', tags: ['B'], _at: '2099-01-01T00:00:00Z'}});
        window.dispatchEvent(new StorageEvent('storage', {key: 'vpdir.meta', newValue: newer}));
        return VP.state.getMeta('sync-test-1').priority === 'high';
    }""")
    ok(43, "Cross-Tab Conflict-Safe Sync", sync_ok, f"(newerWins={sync_ok})")

    # #44 System Health, Storage Quota & Diagnostics Panel
    page.click('[data-testid="button-tools-menu"]')
    page.wait_for_selector('[data-tools-run="diagnostics"]')
    page.click('[data-tools-run="diagnostics"]')
    page.wait_for_selector('[data-testid="diagnostics-panel"]')
    diag_txt = page.locator('[data-testid="diagnostics-panel"]').inner_text()
    page.click('[data-testid="button-close-modal"]')
    ok(44, "Health & Diagnostics Panel", "KB" in diag_txt, "(storageQuotaVisible=True)")

    # #45 Shareable Compact State Transfer Code
    roundtrip = page.evaluate("""async () => {
        const id = filtered()[0].j.id;
        markMany([id], 'saved');
        VP.workflow.toggleWatch('Citi');
        const code = await VP.data.encodeTransferCode();
        const dec = await VP.data.decodeTransferCode(code);
        return {prefix: code.slice(0, 7), hasTrack: !!dec.track[id], hasWatch: (dec.watchlist || []).includes('citi')};
    }""")
    ok(45, "Compact State Transfer Code", roundtrip["prefix"] in ("VPDIR1:", "VPDIR0:") and roundtrip["hasTrack"] and roundtrip["hasWatch"], str(roundtrip))

    check_clean(page, "batch9-desktop")


def run_batch_10(page, url, results):
    def ok(num, name, cond, detail=""):
        results.append((num, name, bool(cond), str(detail)))
        print(f"  {'PASS' if cond else 'FAIL'} #{num} {name} {detail}")

    reset_to_clean(page, url, clear_storage=True)

    # #46 Desktop Split-Pane Live Preview
    page.click('[data-testid="button-split-pane"]')
    page.wait_for_selector('[data-testid="split-preview"]')
    first_id_pv = page.evaluate("() => VP.state.ext.previewId")
    first_head = page.locator('[data-testid="split-preview"] .dhead').inner_text()
    second_row = page.locator('[data-testid="table-roles"] tbody tr').nth(1)
    second_row.locator('td.role').click()
    page.wait_for_timeout(120)
    second_id_pv = page.evaluate("() => VP.state.ext.previewId")
    second_head = page.locator('[data-testid="split-preview"] .dhead').inner_text()
    page.click('[data-testid="split-expand-drawer"]')
    page.wait_for_selector('#drawer[open]')
    drawer_open = page.locator('#drawer[open]').count() == 1
    page.click('[data-testid="button-close-drawer"]')
    page.click('[data-testid="button-split-pane"]')  # toggle off cleanly
    ok(46, "Desktop Split-Pane Live Preview", first_id_pv != second_id_pv and first_head != second_head and drawer_open, f"(updated={first_id_pv != second_id_pv}, expandDrawer={drawer_open})")

    # #47 Viewed-Role Tracking & Per-Tab Scroll Restoration
    dot_count_before = page.locator('tbody .viewed-dot').count()
    page.evaluate("() => { window.scrollTo(0, 600); go('tracker'); }")
    page.wait_for_timeout(80)
    page.evaluate("() => go('shortlist')")
    page.wait_for_timeout(80)
    saved_scroll = page.evaluate("() => S._scrollByTab?.shortlist || 0")
    page.click('[data-testid="button-view-options"]')
    page.wait_for_selector('[data-testid="button-clear-viewed"]')
    page.click('[data-testid="button-clear-viewed"]')
    page.click('[data-testid="button-close-modal"]')
    dot_count_after = page.locator('tbody .viewed-dot').count()
    ok(47, "Viewed Tracking & Scroll Restore", dot_count_before >= 1 and dot_count_after == 0 and saved_scroll > 0, f"(dots {dot_count_before}->{dot_count_after}, scroll={saved_scroll})")

    # #48 Print-Ready Views & Mobile Bottom Action Bar
    first_id = page.evaluate("() => filtered()[0].j.id")
    page.evaluate(f"() => openDrawer('{first_id}')")
    page.wait_for_selector('[data-testid="button-print-role"]')
    has_print = page.locator('[data-testid="button-print-role"]').count() == 1
    page.click('[data-testid="button-close-drawer"]')
    mob_hidden_desktop = not page.locator('[data-testid="mobile-bar"]').is_visible()
    ok(48, "Print CSS & Mobile Action Bar", has_print and mob_hidden_desktop, f"(printBtn={has_print}, mobHiddenDesktop={mob_hidden_desktop})")

    # #49 Quick-Start Checklist & Smart Empty State Recovery
    has_qs = page.locator('[data-testid="quickstart-bar"]').count() == 1
    page.click('[data-testid="dismiss-quickstart"]')
    page.wait_for_timeout(80)
    qs_gone = page.locator('[data-testid="quickstart-bar"]').count() == 0
    page.fill('[data-testid="input-search"]', 'zzzzunlikelyterm999')
    page.wait_for_selector('[data-testid="empty-recovery-pills"]')
    page.locator('[data-testid="empty-recovery-pills"] button').first.click()
    page.wait_for_timeout(120)
    recovered = int(page.locator('[data-testid="text-count"]').inner_text().split()[0]) > 0
    ok(49, "Quick-Start & Smart Empty Recovery", has_qs and qs_gone and recovered, f"(qsShown={has_qs}, dismissed={qs_gone}, recovered={recovered})")

    # #50 Workspace Preferences Hub
    page.click('[data-testid="button-tools-menu"]')
    page.wait_for_selector('[data-tools-run="preferences"]')
    page.click('[data-tools-run="preferences"]')
    page.wait_for_selector('[data-testid="preferences-form"]')
    page.select_option('[data-testid="pref-default-window"]', '72')
    page.select_option('[data-testid="pref-font-scale"]', '110')
    page.select_option('[data-testid="pref-time-format"]', 'ist12')
    page.check('[data-testid="pref-high-contrast"]')
    page.click('[data-testid="pref-save"]')
    page.wait_for_timeout(120)
    page.goto("about:blank")
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="text-count"]')
    prefs_check = page.evaluate("""() => ({
        contrast: document.documentElement.dataset.contrast,
        fontSize: document.documentElement.style.fontSize,
        win: S.f.window,
        fmt: fmtIST(new Date().toISOString()),
    })""")
    ok(50, "Workspace Preferences Hub", prefs_check["contrast"] == "high" and prefs_check["fontSize"] == "110%" and prefs_check["win"] == 72 and ("am" in prefs_check["fmt"].lower() or "pm" in prefs_check["fmt"].lower()), str(prefs_check))

    check_clean(page, "batch10-desktop")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--batch", type=int)
    parser.add_argument("--upto", type=int)
    parser.add_argument("--all", action="store_true")
    args = parser.parse_args()

    max_batch = 10 if args.all else (args.upto or args.batch or 1)
    only_batch = args.batch

    httpd, url = start_server()
    console_errors = []
    page_errors = []
    results = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            # Desktop verification
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            # Block external network (fontshare / github api) cleanly
            page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) or route.request.url.startswith("data:") or route.request.url.startswith("blob:") else route.abort())
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            batches = [(1, run_batch_1), (2, run_batch_2), (3, run_batch_3), (4, run_batch_4), (5, run_batch_5), (6, run_batch_6), (7, run_batch_7), (8, run_batch_8), (9, run_batch_9), (10, run_batch_10)]
            for bnum, fn in batches:
                if (only_batch and bnum != only_batch) or (not only_batch and bnum > max_batch):
                    continue
                print(f"\n=== Verifying Batch {bnum} (Desktop 1440x900) ===")
                fn(page, url, results)

            # Mobile viewport check (390x844) across all 7 tabs
            print("\n=== Verifying Mobile Layout (390x844) ===")
            mctx = browser.new_context(viewport={"width": 390, "height": 844})
            mpage = mctx.new_page()
            mpage.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) or route.request.url.startswith("data:") or route.request.url.startswith("blob:") else route.abort())
            mpage.on("console", lambda m: console_errors.append(f"[mobile] {m.text}") if m.type == "error" and "ERR_FAILED" not in m.text else None)
            mpage.on("pageerror", lambda e: page_errors.append(f"[mobile] {e}"))
            reset_to_clean(mpage, url, clear_storage=True)
            mpage.wait_for_timeout(300)
            mob_bar_vis = mpage.locator('[data-testid="mobile-bar"]').is_visible()
            print(f"  mobile-bar visible at 390px: {mob_bar_vis}")
            if not mob_bar_vis:
                results.append((48, "Mobile Bar Visible at 390px", False, "hidden on mobile"))
            for tab in ("shortlist", "tracker", "insights", "employers", "launcher", "coverage", "logic"):
                mpage.click(f'[data-testid="tab-{tab}"]')
                mpage.wait_for_timeout(120)
                check_clean(mpage, f"mobile-{tab}")
            mctx.close()
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()

    failed = [r for r in results if not r[2]]
    print(f"\nSummary: {len(results) - len(failed)}/{len(results)} passed | console_errors={len(console_errors)} | page_errors={len(page_errors)}")
    if console_errors:
        print("Console errors:", console_errors)
    if page_errors:
        print("Page errors:", page_errors)
    if failed or console_errors or page_errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
