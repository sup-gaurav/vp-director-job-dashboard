/* VP & Director Dashboard: Batches 8 & 9 — Export Hub, .ics Calendar, Daily Digest, Smart Restore Diff, Manual Job Entry, Offline IDB Cache, Scan Delta, Cross-Tab Sync, Diagnostics & Transfer Code */
'use strict';

(function () {
  const st = () => window.VP.state;

  /* ---------------------------------------------------------------- #36 Multi-Format Export Hub */
  function gatherScope(scope) {
    if (scope === 'selected') return [...S.selected].map(id => S.jobs.find(j => j.id === id)).filter(Boolean).map(j => ({j, L: live(j)}));
    if (scope === 'tracked') {
      return Object.entries(S.track).filter(([, t]) => t.s && t.s !== 'skip').map(([id, t]) => {
        const j = S.jobs.find(x => x.id === id) || {id, title: t.snap?.title || 'Role', company: t.snap?.company || '', city: t.snap?.city || '', cities: [t.snap?.city].filter(Boolean), tools: t.snap?.tools || [], level: t.snap?.level || '', function: '', platforms: [], sources: [], score: {base: t.snap?.score || 0}, apply_url: t.snap?.url || ''};
        return {j, L: S.jobs.some(x => x.id === id) ? live(j) : {total: t.snap?.score || 0, band: '', fit: null, age: null, fs: {label: 'Closed / archived'}}};
      });
    }
    if (scope === 'active') {
      return gatherScope('tracked').filter(({j}) => ['interview', 'offer'].includes(markOf(j.id)));
    }
    return filtered();
  }

  function buildEnhancedRows(list) {
    return list.map(({j, L}) => {
      const m = st().getMeta(j.id);
      const t = S.track[j.id] || {};
      const chk = m.checklist || [];
      const chkStr = chk.length ? `${chk.filter(c => c.done).length}/${chk.length}` : '';
      const ctc = window.VP?.workflow?.totalCTC(m.comp) || 0;
      return {
        Score: L.total,
        Tier: L.band || '',
        Fit: L.fit ?? '',
        Priority: st().PRIO_LABEL[m.priority] || '',
        Tags: (m.tags || []).join('; '),
        Title: j.title,
        Company: j.company,
        Level: j.level || '',
        Function: j.function || '',
        Tools: (j.tools || []).join(', '),
        City: cityList(j).join(', ') || j.city || '',
        Mode: j.work_mode || '',
        Salary: j.salary || '',
        Applicants: j.applicants_text || '',
        Freshness: L.fs?.label || '',
        Stage: markName(t.s || ''),
        SubStatus: m.subStatus || '',
        CloseReason: m.closeReason || '',
        FollowUp: t.follow || '',
        Checklist: chkStr,
        TotalCTC_LPA: ctc > 0 ? ctc.toFixed(1) : '',
        Contacts: (m.contacts || []).length,
        Interviews: (m.interviews || []).length,
        Notes: t.note || '',
        URL: applyUrl(j) || '',
      };
    });
  }

  function runExport(scope, fmt) {
    const list = gatherScope(scope);
    if (!list.length) return toast('No roles in the selected scope.');
    const rows = buildEnhancedRows(list);
    const cols = Object.keys(rows[0]);
    const safeCell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return s; };

    if (fmt === 'csv') {
      const q = v => `"${safeCell(v).replace(/"/g, '""')}"`;
      const csv = '\ufeff' + [cols.map(q).join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\r\n');
      download(`vp-director-export-${scope}-${today()}.csv`, 'text/csv', csv);
      toast(`Exported ${plural(rows.length, 'role')} as Enhanced CSV.`);
    } else if (fmt === 'json') {
      download(`vp-director-export-${scope}-${today()}.json`, 'application/json', JSON.stringify({exported: new Date().toISOString(), scope, count: rows.length, roles: rows}, null, 2));
      toast(`Exported ${plural(rows.length, 'role')} as JSON.`);
    } else if (fmt === 'md') {
      const md = `# VP & Director Roles (${scope} · ${today()})\n\n` + rows.map((r, i) => `### ${i + 1}. ${r.Title} — ${r.Company}\n- **Score:** ${r.Score} (${r.Tier || '—'}) ${r.Priority ? `· **${r.Priority}**` : ''} ${r.Fit ? `· Fit ${r.Fit}%` : ''}\n- **Location:** ${r.City || '—'} · **Stage:** ${r.Stage}${r.SubStatus ? ` (${r.SubStatus})` : ''}\n- **Tools:** ${r.Tools || '—'}\n${r.TotalCTC_LPA ? `- **Target CTC:** ₹${r.TotalCTC_LPA} LPA\n` : ''}${r.Notes ? `- **Notes:** ${r.Notes.replace(/\n/g, ' ')}\n` : ''}${r.URL ? `- [Apply / Listing](${r.URL})\n` : ''}`).join('\n');
      download(`vp-director-brief-${scope}-${today()}.md`, 'text/markdown', md);
      toast(`Exported ${plural(rows.length, 'role')} as Markdown.`);
    } else if (fmt === 'tsv') {
      const tsv = [cols.join('\t'), ...rows.map(r => cols.map(c => safeCell(r[c]).replace(/[\t\r\n]+/g, ' ')).join('\t'))].join('\n');
      copy(tsv, `Copied ${plural(rows.length, 'role')} as TSV (ready to paste into Excel/Sheets).`);
    }
  }

  function openExportHub() {
    openModal('Export Hub', 'Download or copy enriched role data including tags, priority, checklists, CTC, and contacts.', `
      <div class="form-grid" data-testid="export-hub">
        <label>Scope
          <select id="exp-scope" data-testid="export-scope">
            <option value="filtered">Current filtered shortlist (${filtered().length})</option>
            <option value="selected">Selected roles (${S.selected.size})</option>
            <option value="tracked">All tracked pipeline (${Object.values(S.track).filter(t => t.s && t.s !== 'skip').length})</option>
            <option value="active">Active Interviews / Offers (${Object.values(S.track).filter(t => ['interview', 'offer'].includes(t.s)).length})</option>
          </select>
        </label>
        <label>Format
          <select id="exp-fmt" data-testid="export-format">
            <option value="csv">Enhanced ATS CSV (Excel-safe)</option>
            <option value="json">Structured JSON</option>
            <option value="md">Markdown Brief (Notion / Obsidian)</option>
            <option value="tsv">Copy as TSV (Sheets paste)</option>
          </select>
        </label>
        <div class="full links" style="margin-top:8px">
          <button type="button" class="btn primary" data-data-act="run-export" data-testid="button-run-export">${ico('down')} Export now</button>
          <button type="button" class="btn" data-data-act="export-all-ics">${ico('calendar')} Export upcoming .ics</button>
        </div>
      </div>
    `);
  }

  /* ---------------------------------------------------------------- #37 RFC-5545 Calendar .ics Export */
  const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  function buildICS(ids) {
    const events = [];
    const targetIds = ids || Object.keys(S.track);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const seen = new Set();

    targetIds.forEach(id => {
      if (seen.has(id)) return;
      seen.add(id);
      const t = S.track[id] || {};
      const j = S.jobs.find(x => x.id === id);
      const m = st().getMeta(id);
      const title = j?.title || t.snap?.title || 'Role';
      const co = j?.company || t.snap?.company || '';
      const url = j ? applyUrl(j) : (t.snap?.url || '');
      if (t.follow) {
        const d = t.follow.replace(/-/g, '');
        const nd = new Date(Date.parse(t.follow) + DAY).toISOString().slice(0, 10).replace(/-/g, '');
        events.push([
          'BEGIN:VEVENT',
          `UID:vpdir-follow-${id}-${d}@local`,
          `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${d}`,
          `DTEND;VALUE=DATE:${nd}`,
          `SUMMARY:${icsEsc(`Follow up: ${title} (${co})`)}`,
          `DESCRIPTION:${icsEsc([t.note, url].filter(Boolean).join('\n'))}`,
          'BEGIN:VALARM', 'TRIGGER:-PT9H', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc('Follow up reminder')}`, 'END:VALARM',
          'END:VEVENT',
        ].join('\r\n'));
      }
      (m.interviews || []).forEach((iv, idx) => {
        if (!iv.date) return;
        const d = iv.date.replace(/-/g, '');
        const nd = new Date(Date.parse(iv.date) + DAY).toISOString().slice(0, 10).replace(/-/g, '');
        events.push([
          'BEGIN:VEVENT',
          `UID:vpdir-iv-${id}-${idx}-${d}@local`,
          `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${d}`,
          `DTEND;VALUE=DATE:${nd}`,
          `SUMMARY:${icsEsc(`Interview (${iv.stage}): ${title} — ${co}`)}`,
          `DESCRIPTION:${icsEsc([iv.interviewer ? 'Interviewer: ' + iv.interviewer : '', iv.notes, url].filter(Boolean).join('\n'))}`,
          'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc('Interview reminder')}`, 'END:VALARM',
          'END:VEVENT',
        ].join('\r\n'));
      });
    });

    if (!events.length) return '';
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VP Director Dashboard//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].join('\r\n');
  }

  function exportICS(ids = null) {
    const ics = buildICS(ids);
    if (!ics) return toast('No follow-up dates or interviews scheduled to export.');
    download(`vp-director-calendar-${today()}.ics`, 'text/calendar;charset=utf-8', ics);
    toast('Calendar (.ics) file downloaded.');
  }

  /* ---------------------------------------------------------------- #38 Daily Executive Briefing / Digest */
  async function openDigest() {
    let pubMd = '';
    try {
      const r = await fetch(`${DATA}digest.md?t=${Date.now()}`, {cache: 'no-store'});
      if (r.ok) pubMd = await r.text();
    } catch (e) { /* gracefully unavailable offline or in test fixtures */ }

    const ok = openRoles().sort((a, b) => b.L.total - a.L.total || (a.L.age ?? 1e9) - (b.L.age ?? 1e9));
    const top5 = ok.slice(0, 5);
    const watchedNew = ok.filter(x => st().isWatched(x.j.company) && x.L.age != null && x.L.age <= 72);
    const due = followDue();
    const snDue = window.VP?.workflow?.getSnoozeDueList?.() || [];
    const li = S.status?.sources?.linkedin || {};
    const briefMd = [
      `# Executive Daily Briefing (${today()})`,
      `- Open qualifying roles: **${ok.length}** · Fresh 30h: **${ok.filter(x => x.L.age != null && x.L.age <= 30).length}**`,
      `- LinkedIn coverage: **${li.ok ?? 0}/${li.queries ?? 0}** queries answered`,
      `- Due follow-ups: **${due.length}** · Resurfaced snoozes: **${snDue.length}**`,
      '',
      '## Top 5 Open Picks',
      ...top5.map((x, i) => `${i + 1}. **${x.j.title}** at ${x.j.company} (${x.L.total} pts, ${x.j.city}) — ${applyUrl(x.j) || ''}`),
      ...(watchedNew.length ? ['', '## Watched Employer Roles (72h)', ...watchedNew.map(x => `- ${x.j.title} at ${x.j.company} (${x.L.total} pts)`)] : []),
    ].join('\n');

    openModal('Daily Executive Briefing', `Personalized briefing built live from current scan data (${fmtIST(S.status?.finished)}).`, `
      <div class="links" style="margin-bottom:12px">
        <button type="button" class="btn sm primary" data-data-act="copy-brief" data-testid="copy-brief">${ico('copy')} Copy Markdown</button>
        <button type="button" class="btn sm" onclick="window.print()">${ico('printer')} Print / PDF</button>
        <button type="button" class="btn sm" data-data-act="open-delta">${ico('refresh')} Scan Delta</button>
      </div>
      <div class="panel pad" style="margin-bottom:12px" data-testid="digest-live">
        <h3 class="h3">Top 5 Open Picks</h3>
        <ol style="margin:8px 0 0;padding-left:20px;font-size:var(--text-sm)">
          ${top5.map(x => `<li style="margin-bottom:6px"><button type="button" class="linkish" data-open="${esc(x.j.id)}">${esc(x.j.title)}</button> · ${esc(x.j.company)} <span class="tag good">${x.L.total} pts</span></li>`).join('')}
        </ol>
        ${watchedNew.length ? `<h3 class="h3" style="margin-top:14px">Watched Employer Activity (72h)</h3><p class="sub" style="margin-top:4px">${watchedNew.map(x => `${esc(x.j.company)}: ${esc(x.j.title)}`).join(' · ')}</p>` : ''}
        <p class="sub" style="margin-top:12px">Follow-ups due: <b>${due.length}</b> · Snoozes due: <b>${snDue.length}</b> · LinkedIn: <b>${li.ok ?? 0}/${li.queries ?? 0}</b></p>
      </div>
      ${pubMd ? `<details class="panel pad"><summary style="cursor:pointer;font-weight:700;font-size:var(--text-sm)">Published scanner digest.md</summary><pre class="formula" style="margin-top:10px;white-space:pre-wrap">${esc(pubMd)}</pre></details>` : ''}
      <textarea id="brief-md-raw" hidden>${esc(briefMd)}</textarea>
    `, true);
  }

  /* ---------------------------------------------------------------- #39 Extended Backup & Smart Diff Restore */
  function buildExtendedBackup() {
    return JSON.stringify({
      kind: 'vpdir-backup',
      saved: new Date().toISOString(),
      track: S.track,
      mark_fps: S.fps,
      profile: S.profile,
      views: S.views,
      ext_meta: st().ext.meta,
      prefs: st().ext.prefs,
      watchlist: st().ext.watchlist,
      blocklist: st().ext.blocklist,
      templates: st().ext.templates,
      goals: st().ext.goals,
      custom_jobs: st().ext.custom_jobs,
      custom_searches: st().ext.custom_searches,
      snooze: st().ext.snooze,
      emp_notes: st().ext.emp_notes,
    }, null, 1);
  }

  function applyExtendedFields(d) {
    if (d.ext_meta && typeof d.ext_meta === 'object') {
      Object.entries(d.ext_meta).forEach(([id, inc]) => {
        if (!/^[\w-]{1,60}$/.test(id) || !inc || typeof inc !== 'object') return;
        const cur = st().ext.meta[id];
        if (!cur || (inc._at || '') >= (cur._at || '')) st().ext.meta[id] = {...cur, ...inc};
      });
      st().saveExt('meta');
    }
    if (Array.isArray(d.watchlist)) { st().ext.watchlist = [...new Set([...st().ext.watchlist, ...d.watchlist])]; st().saveExt('watchlist'); }
    if (Array.isArray(d.blocklist)) { st().ext.blocklist = [...new Set([...st().ext.blocklist, ...d.blocklist])]; st().saveExt('blocklist'); }
    if (Array.isArray(d.templates)) {
      const seen = new Set(st().ext.templates.map(t => t.id));
      d.templates.forEach(t => { if (t?.id && t.body && !seen.has(t.id)) st().ext.templates.push(t); });
      st().saveExt('templates');
    }
    if (d.goals && typeof d.goals === 'object') { st().ext.goals = {...st().ext.goals, ...d.goals}; st().saveExt('goals'); }
    if (Array.isArray(d.custom_jobs)) {
      const seen = new Set(st().ext.custom_jobs.map(j => j.id));
      d.custom_jobs.forEach(j => { if (j?.id && j.title && !seen.has(j.id)) st().ext.custom_jobs.push(j); });
      st().saveExt('custom_jobs');
      mergeCustomJobs();
    }
    if (Array.isArray(d.custom_searches)) {
      const seen = new Set(st().ext.custom_searches.map(s => s.label));
      d.custom_searches.forEach(s => { if (s?.label && !seen.has(s.label)) st().ext.custom_searches.push(s); });
      st().saveExt('custom_searches');
    }
    if (d.snooze && typeof d.snooze === 'object') { st().ext.snooze = {...st().ext.snooze, ...d.snooze}; st().saveExt('snooze'); }
    if (d.emp_notes && typeof d.emp_notes === 'object') { st().ext.emp_notes = {...st().ext.emp_notes, ...d.emp_notes}; st().saveExt('emp_notes'); }
    if (d.prefs && typeof d.prefs === 'object') { st().ext.prefs = {...st().ext.prefs, ...d.prefs}; st().saveExt('prefs'); }
  }

  let _pendingRestore = null;

  function openRestoreDiff() {
    openModal('Smart Backup Restore', 'Upload a backup JSON to preview exact changes and choose how to merge conflicts.', `
      <div class="steps" data-testid="restore-diff-modal">
        <div class="step">
          <input type="file" id="restore-diff-file" accept="application/json,.json" data-testid="input-restore-diff-file">
          <div id="restore-diff-preview" style="margin-top:12px"><p class="sub">Select a <code>vp-director-tracking-*.json</code> backup file.</p></div>
        </div>
      </div>
    `, true);
  }

  function previewRestoreData(d) {
    const ok = new Set(MARKS.map(m => m[0]));
    if (!d || d.kind !== 'vpdir-backup' || typeof d.track !== 'object') {
      $('#restore-diff-preview').innerHTML = '<div class="note warn">That file is not a valid backup from this dashboard.</div>';
      return;
    }
    _pendingRestore = d;
    let added = 0, updated = 0, conflicts = 0;
    Object.entries(d.track).forEach(([id, t]) => {
      if (!/^[\w-]{1,40}$/.test(id) || !t || !ok.has(t.s || '')) return;
      const cur = S.track[id];
      if (!cur) added++;
      else {
        if (cur.s !== (t.s || '')) updated++;
        if (cur.note && t.note && cur.note !== t.note) conflicts++;
      }
    });
    const extMetaCnt = d.ext_meta ? Object.keys(d.ext_meta).length : 0;
    const cjCnt = Array.isArray(d.custom_jobs) ? d.custom_jobs.length : 0;
    $('#restore-diff-preview').innerHTML = `
      <div class="kpis" style="grid-template-columns:repeat(4,1fr);margin-bottom:12px">
        <div class="kpi"><span class="v">+${added}</span><span class="l">New tracked</span></div>
        <div class="kpi"><span class="v">${updated}</span><span class="l">Stage changes</span></div>
        <div class="kpi"><span class="v">${conflicts}</span><span class="l">Note conflicts</span></div>
        <div class="kpi"><span class="v">${extMetaCnt + cjCnt}</span><span class="l">Extended items</span></div>
      </div>
      <div style="display:grid;gap:8px;margin-bottom:12px">
        <label class="check"><input type="checkbox" id="rd-inc-track" checked>Tracking &amp; fingerprints</label>
        <label class="check"><input type="checkbox" id="rd-inc-profile"${d.profile ? ' checked' : ' disabled'}>Profile ${d.profile ? '(present)' : '(none)'}</label>
        <label class="check"><input type="checkbox" id="rd-inc-views"${Array.isArray(d.views) && d.views.length ? ' checked' : ' disabled'}>Saved views (${Array.isArray(d.views) ? d.views.length : 0})</label>
        <label class="check"><input type="checkbox" id="rd-inc-ext" checked>Extended metadata (tags, checklists, contacts, watchlist, manual roles)</label>
        <label class="sub">Note conflict strategy:
          <select id="rd-note-mode" style="margin-left:6px;min-height:32px">
            <option value="merge">Merge both notes</option>
            <option value="incoming">Prefer incoming</option>
            <option value="local">Keep local</option>
          </select>
        </label>
      </div>
      <button type="button" class="btn primary" data-data-act="apply-restore-diff" data-testid="button-apply-restore-diff">Apply merge</button>
    `;
  }

  function applyPendingRestore() {
    const d = _pendingRestore;
    if (!d) return;
    const before = window.VP?.ux?.snapAll();
    const ok = new Set(MARKS.map(m => m[0]));
    const noteMode = $('#rd-note-mode')?.value || 'merge';
    if ($('#rd-inc-track')?.checked) {
      syncMarks();
      Object.entries(d.track || {}).forEach(([id, t]) => {
        if (!/^[\w-]{1,40}$/.test(id) || !t || !ok.has(t.s || '')) return;
        const cur = S.track[id];
        let note = t.note || cur?.note;
        if (cur?.note && t.note && cur.note !== t.note) {
          note = noteMode === 'local' ? cur.note : noteMode === 'incoming' ? t.note : `${cur.note}\n---\n${t.note}`;
        }
        S.track[id] = {...cur, ...t, s: t.s || '', note, log: Array.isArray(t.log) ? t.log.filter(l => ok.has(l[0])) : (cur?.log || [])};
      });
      Object.entries(d.mark_fps || {}).forEach(([k, f]) => {
        if (/^(id|role|url|ct|src|desc):./.test(k) && f?.s && ok.has(f.s) && /^[\w-]{1,40}$/.test(f.id)) S.fps[k] = {s: f.s, id: f.id, at: String(f.at || '')};
      });
      saveMarks();
      syncMarks({save: true});
    }
    if ($('#rd-inc-profile')?.checked && d.profile) { S.profile = d.profile; store.set('profile', S.profile); }
    if ($('#rd-inc-views')?.checked && Array.isArray(d.views)) {
      const seen = new Set(S.views.map(v => v.name + '|' + v.q));
      d.views.filter(v => typeof v.name === 'string' && typeof v.q === 'string').forEach(v => { if (!seen.has(v.name + '|' + v.q)) S.views.push(v); });
      store.set('views', S.views);
    }
    if ($('#rd-inc-ext')?.checked) applyExtendedFields(d);
    if (window.VP?.ux) VP.ux.pushUndo('Smart backup merge', before, VP.ux.snapAll());
    _pendingRestore = null;
    $('#modal').close();
    render();
    toast('Backup merged successfully.');
  }

  /* ---------------------------------------------------------------- #40 Manual External Job Entry */
  function scoreManualJob(draft) {
    const sc = S.cfg.scoring;
    const toolsPts = Math.min(sc.weights.tools, (draft.tools || []).reduce((a, t) => a + (sc.tools[t] || 4), 0));
    const funcPts = sc.function[draft.function] || 10;
    const senPts = sc.seniority[draft.level] || 14;
    const matchEmp = S.cfg.employers.find(e => st().coKey(e.name) === st().coKey(draft.company));
    const empPts = matchEmp ? (sc.employer.tier_points[matchEmp.tier] || sc.employer.non_target_financial) : sc.employer.non_target_other;
    const loc = sc.location;
    const locPts = draft.city === 'Remote' ? loc.remote.points : (loc.primary.cities[draft.city] ? loc.primary.points : loc.secondary.cities[draft.city] ? loc.secondary.points : loc.other_india.points);
    const basePts = toolsPts + funcPts + senPts + empPts + locPts;
    return {
      tools: toolsPts, function: funcPts, seniority: senPts, employer: empPts, location: locPts,
      penalty: 0, base: basePts, fresh: 10, total: Math.min(100, basePts + 10),
      matchEmp,
    };
  }

  function mergeCustomJobs() {
    if (!S.jobs) return;
    const baseJobs = S.jobs.filter(j => !j.custom);
    const custom = (st().ext.custom_jobs || []).filter(j => j && j.id && j.title);
    S.jobs = [...custom, ...baseJobs];
  }

  function openAddJobModal(editId = null) {
    const ex = editId ? st().ext.custom_jobs.find(j => j.id === editId) : null;
    const loc = S.cfg.scoring.location;
    const cities = [...Object.keys(loc.primary.cities), ...Object.keys(loc.secondary.cities), 'Remote'];
    openModal(ex ? 'Edit manual role' : 'Add external role', 'Track a role from Naukri, IIMJobs, or a headhunter alongside scanned jobs. Auto-scored with official weights.', `
      <form id="manual-job-form" class="form-grid" data-edit-id="${esc(editId || '')}" data-testid="manual-job-form">
        <label class="full">Title *<input type="text" name="title" required value="${esc(ex?.title || '')}" placeholder="e.g. VP - Risk Analytics"></label>
        <label>Company *<input type="text" name="company" required value="${esc(ex?.company || '')}" placeholder="e.g. Citi"></label>
        <label>City<select name="city">${cities.map(c => `<option${(ex?.city || 'Bengaluru') === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        <label>Level<select name="level">${S.cfg.levels.map(l => `<option${(ex?.level || 'VP') === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Function<select name="function">${Object.keys(S.cfg.scoring.function).map(f => `<option${(ex?.function || '') === f ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
        <label>Work mode<select name="work_mode"><option value="">Not stated</option><option${ex?.work_mode === 'Hybrid' ? ' selected' : ''}>Hybrid</option><option${ex?.work_mode === 'Remote' ? ' selected' : ''}>Remote</option></select></label>
        <label>Salary (optional)<input type="text" name="salary" value="${esc(ex?.salary || '')}" placeholder="e.g. ₹65–85 LPA"></label>
        <label class="full">Listing / Apply URL<input type="text" name="url" value="${esc(ex?.apply_url || '')}" placeholder="https://…"></label>
        <label>Source label<input type="text" name="source" value="${esc(ex?.posted_source || 'headhunter')}" placeholder="naukri / headhunter / referral"></label>
        <label>Experience text<input type="text" name="exp" value="${esc(ex?.exp_years?.text || '')}" placeholder="e.g. 12–16 yrs"></label>
        <div class="full"><span class="sub">Tools named:</span><div class="chips" style="margin-top:6px">${S.cfg.tools.map(t => `<label class="pickbox"><input type="checkbox" name="tools" value="${esc(t)}"${(ex?.tools || []).includes(t) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></div>
        <label class="full">Excerpt / Notes<textarea name="excerpt" rows="3" placeholder="Brief summary from JD or recruiter call…">${esc(ex?.excerpt || '')}</textarea></label>
        <div class="full links">
          <button type="submit" class="btn primary" data-testid="manual-job-submit">${ex ? 'Save changes' : 'Add & score role'}</button>
          ${ex ? `<button type="button" class="btn ghost" data-del-custom-job="${esc(ex.id)}">${ico('trash')} Delete</button>` : ''}
        </div>
      </form>
    `, true);
  }

  /* ---------------------------------------------------------------- #41 IndexedDB Offline Snapshot Cache */
  const DB_NAME = 'vpdir-cache-v1';
  const STORE_NAME = 'snapshots';

  function idbOpen() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('no-idb'));
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) { reject(e); }
    });
  }

  async function idbGet(key) {
    try {
      const db = await idbOpen();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) { return null; }
  }

  async function idbSet(key, val) {
    try {
      const db = await idbOpen();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).put(val, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) { /* offline cache is best-effort */ }
  }

  async function idbClear() {
    try {
      const db = await idbOpen();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) { /* ignore */ }
  }

  async function saveSnapshot(cfg, status, jobs) {
    const cur = await idbGet('latest');
    if (cur && cur.status?.finished && cur.status.finished !== status.finished) {
      await idbSet('prev', cur);
    }
    await idbSet('latest', {savedAt: new Date().toISOString(), cfg, status, jobs});
  }

  /* ---------------------------------------------------------------- #42 Scan Diff & Market Change Tracker */
  async function openScanDelta() {
    const prev = await idbGet('prev');
    const started = S.status?.started;
    let added = [], dropped = [], reposts = [];
    if (prev && prev.jobs?.length) {
      const prevIds = new Set(prev.jobs.map(j => j.id));
      const curIds = new Set(S.jobs.filter(j => !j.custom).map(j => j.id));
      added = S.jobs.filter(j => !j.custom && !j.closed && !j.excluded && markOf(j.id) !== 'skip' && !prevIds.has(j.id));
      dropped = prev.jobs.filter(j => !j.excluded && !curIds.has(j.id));
      reposts = S.jobs.filter(j => !j.custom && !j.closed && markOf(j.id) !== 'skip' && j.reposted && prev.jobs.some(p => p.id === j.id && !p.reposted));
    } else {
      added = S.jobs.filter(j => !j.custom && !j.closed && !j.excluded && markOf(j.id) !== 'skip' && started && j.first_seen >= started);
      dropped = Object.entries(S.track).filter(([id, t]) => t.s && !['skip', 'rejected'].includes(t.s) && !S.jobs.some(j => j.id === id && !j.closed)).map(([id, t]) => ({id, title: t.snap?.title || 'Tracked role', company: t.snap?.company || ''}));
    }
    const droppedTracked = dropped.filter(j => S.track[j.id]?.s && !['skip', 'rejected'].includes(S.track[j.id].s));
    const surges = new Map();
    added.forEach(j => surges.set(j.company, (surges.get(j.company) || 0) + 1));
    const topSurge = [...surges].sort((a, b) => b[1] - a[1]).slice(0, 5);

    openModal('Scan Delta · What Changed', prev ? `Comparing live scan vs previous cached scan (${fmtIST(prev.status?.finished)}).` : `New roles found in latest scan (${fmtIST(S.status?.started)}).`, `
      <div class="kpis" style="grid-template-columns:repeat(4,1fr);margin-bottom:14px" data-testid="scan-delta-kpis">
        <div class="kpi"><span class="v">+${added.length}</span><span class="l">New roles</span></div>
        <div class="kpi"><span class="v">-${dropped.length}</span><span class="l">No longer seen</span></div>
        <div class="kpi"><span class="v">${droppedTracked.length}</span><span class="l">Tracked dropped</span></div>
        <div class="kpi"><span class="v">${reposts.length}</span><span class="l">New reposts</span></div>
      </div>
      ${droppedTracked.length ? `<div class="note warn" style="margin-bottom:12px"><span><b>Heads up:</b> ${plural(droppedTracked.length, 'tracked role')} no longer appeared in results: ${droppedTracked.map(j => esc(j.title)).join(', ')}</span></div>` : ''}
      ${topSurge.length ? `<div style="margin-bottom:12px"><h3 class="h3">Hiring surges</h3><div class="chips" style="margin-top:6px">${topSurge.map(([c, n]) => `<span class="tag good">${esc(c)} (+${n})</span>`).join('')}</div></div>` : ''}
      <h3 class="h3">Newest additions (${added.length})</h3>
      ${added.length ? `<div class="tablewrap" style="margin-top:8px"><table class="mini"><tbody>${added.slice(0, 20).map(j => `<tr class="rowlink" data-open="${esc(j.id)}"><td><b>${esc(j.title)}</b><div class="sub">${esc(j.company)} · ${esc(j.city)}</div></td><td class="num">${live(j).total} pts</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub" style="margin-top:6px">No brand-new qualifying roles detected in this window.</p>'}
    `, true);
  }

  /* ---------------------------------------------------------------- #43 Cross-Tab Live Sync Broadcaster */
  const SYNC_KEYS = new Set(['vpdir.meta', 'vpdir.prefs', 'vpdir.views', 'vpdir.profile', 'vpdir.watchlist', 'vpdir.blocklist', 'vpdir.snooze', 'vpdir.templates', 'vpdir.goals', 'vpdir.custom_jobs', 'vpdir.custom_searches', 'vpdir.checks', 'vpdir.emp_notes', 'vpdir.layout', 'vpdir.theme']);

  window.addEventListener('storage', e => {
    if (!S.cfg || !e.key || !SYNC_KEYS.has(e.key)) return;
    if (e.key === 'vpdir.meta') {
      // Conflict-safe timestamp merge per role ID
      const incoming = (() => { try { return JSON.parse(e.newValue || '{}'); } catch (err) { return {}; } })();
      Object.entries(incoming || {}).forEach(([id, inc]) => {
        const cur = st().ext.meta[id];
        if (!cur || (inc._at || '') >= (cur._at || '')) st().ext.meta[id] = inc;
      });
    } else {
      st().reloadExt();
      if (e.key === 'vpdir.views') S.views = store.get('views', []);
      if (e.key === 'vpdir.profile') S.profile = store.get('profile', null);
      if (e.key === 'vpdir.checks') S.checks = store.get('checks', {});
      if (e.key === 'vpdir.layout') S.layout = store.get('layout', null);
      if (e.key === 'vpdir.custom_jobs') mergeCustomJobs();
      if (e.key === 'vpdir.theme') setTheme(store.get('theme', 'light'));
    }
    render(true);
    if ($('#drawer').open && $('#drawer').dataset.id && !document.activeElement?.closest?.('input,textarea,select')) {
      openDrawer($('#drawer').dataset.id);
    }
  });

  /* ---------------------------------------------------------------- #44 Health & Diagnostics Panel */
  function auditFingerprints() {
    const fps = S.fps || {};
    const track = S.track || {};
    const orphans = Object.entries(fps).filter(([, f]) => !f || !f.id || !f.s || (!track[f.id] && f.s !== 'skip')).map(([k]) => k);
    return {total: Object.keys(fps).length, orphans};
  }

  async function openDiagnostics() {
    let keys = [], totalBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('vpdir.')) {
          const v = localStorage.getItem(k) || '';
          const bytes = k.length + v.length;
          totalBytes += bytes;
          keys.push([k, bytes]);
        }
      }
    } catch (e) { /* memory fallback */ }
    keys.sort((a, b) => b[1] - a[1]);
    const quotaPct = Math.min(100, Math.round((totalBytes / (5 * 1024 * 1024)) * 1000) / 10);
    const snap = await idbGet('latest');
    const audit = auditFingerprints();
    const diagObj = {
      generated: new Date().toISOString(),
      storageBytes: totalBytes,
      jobsCount: S.jobs.length,
      customJobs: st().ext.custom_jobs.length,
      tracked: Object.keys(S.track).length,
      fps: audit,
      offlineCacheAt: snap?.savedAt || null,
      scanFinished: S.status?.finished || null,
      prefs: st().ext.prefs,
    };

    openModal('System Health & Diagnostics', 'Inspect browser storage, cache state, and fingerprint integrity.', `
      <div class="panel pad" style="margin-bottom:12px" data-testid="diagnostics-panel">
        <div class="head"><h3 class="h3">localStorage quota</h3><span class="sub">${(totalBytes / 1024).toFixed(1)} KB of 5120 KB (${quotaPct}%)</span></div>
        <div class="quota-bar" style="margin:8px 0"><i style="width:${Math.max(1, quotaPct)}%"></i></div>
        <div class="tablewrap"><table class="mini"><tbody>${keys.map(([k, b]) => `<tr><td class="mono">${esc(k)}</td><td class="num">${(b / 1024).toFixed(2)} KB</td></tr>`).join('') || '<tr><td class="sub">No vpdir keys stored.</td></tr>'}</tbody></table></div>
      </div>
      <div class="panel pad" style="margin-bottom:12px">
        <h3 class="h3">Integrity &amp; cache</h3>
        <dl class="kv" style="margin-top:8px">
          <dt>Offline cache</dt><dd>${snap ? `Cached ${esc(rel(snap.savedAt))} (${snap.jobs?.length || 0} jobs)` : 'Empty'} <button type="button" class="btn sm ghost" data-data-act="clear-cache">Clear cache</button></dd>
          <dt>Mark fingerprints</dt><dd>${audit.total} total · <b>${audit.orphans.length}</b> orphaned ${audit.orphans.length ? '<button type="button" class="btn sm" data-data-act="repair-fps">Repair orphans</button>' : '<span class="tag good">Healthy</span>'}</dd>
          <dt>Dataset</dt><dd>${S.jobs.length} total · ${S.jobs.filter(j => j.excluded).length} filtered-out · ${st().ext.custom_jobs.length} manual · schema ${esc(S.status?.schema || '—')}</dd>
        </dl>
      </div>
      <div class="links">
        <button type="button" class="btn sm" data-data-act="copy-diag">${ico('copy')} Copy Diagnostic JSON</button>
        <button type="button" class="btn sm ghost" data-data-act="reset-prefs">Reset UI Preferences Only</button>
      </div>
      <textarea id="diag-json-raw" hidden>${esc(JSON.stringify(diagObj, null, 2))}</textarea>
    `, true);
  }

  /* ---------------------------------------------------------------- #45 Compact Shareable State Transfer Code */
  function toB64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64Url(str) {
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function encodeTransferCode() {
    const payload = JSON.stringify({
      kind: 'vpdir-backup',
      track: S.track,
      mark_fps: S.fps,
      profile: S.profile,
      views: S.views,
      ext_meta: st().ext.meta,
      watchlist: st().ext.watchlist,
      blocklist: st().ext.blocklist,
    });
    const rawBytes = new TextEncoder().encode(payload);
    if (typeof CompressionStream === 'function') {
      try {
        const cs = new CompressionStream('gzip');
        const writer = cs.writable.getWriter();
        writer.write(rawBytes);
        writer.close();
        const buf = await new Response(cs.readable).arrayBuffer();
        return 'VPDIR1:' + toB64Url(new Uint8Array(buf));
      } catch (e) { /* fall back below */ }
    }
    return 'VPDIR0:' + toB64Url(rawBytes);
  }

  async function decodeTransferCode(code) {
    const clean = String(code || '').trim();
    if (clean.startsWith('VPDIR1:') && typeof DecompressionStream === 'function') {
      const bytes = fromB64Url(clean.slice(7));
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const text = await new Response(ds.readable).text();
      return JSON.parse(text);
    }
    if (clean.startsWith('VPDIR0:')) {
      const bytes = fromB64Url(clean.slice(7));
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    throw new Error('Invalid transfer code format');
  }

  async function openTransferModal() {
    const code = await encodeTransferCode();
    openModal('Compact State Transfer Code', 'Copy a single text token to move your tracking, profile, tags, and watchlist across devices without a server.', `
      <div style="display:grid;gap:12px" data-testid="transfer-modal">
        <label class="sub">Your export code (${code.length} chars)
          <textarea id="transfer-export-code" rows="3" readonly class="mono" style="margin-top:4px">${esc(code)}</textarea>
        </label>
        <div class="links"><button type="button" class="btn sm primary" data-data-act="copy-transfer" data-testid="copy-transfer">${ico('copy')} Copy code</button></div>
        <hr style="border:0;border-top:1px solid var(--border);margin:4px 0">
        <label class="sub">Paste transfer code to import &amp; merge
          <textarea id="transfer-import-code" data-testid="input-transfer-code" rows="3" class="mono" placeholder="VPDIR1:… or VPDIR0:…" style="margin-top:4px"></textarea>
        </label>
        <div class="links">
          <button type="button" class="btn sm" data-data-act="preview-transfer" data-testid="btn-preview-transfer">Preview &amp; import</button>
        </div>
        <div id="transfer-preview-msg" class="sub"></div>
      </div>
    `, true);
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.exportIcs != null) { exportICS(d.exportIcs === 'ALL' ? null : [d.exportIcs]); return; }
    if (d.act === 'export-hub') { openExportHub(); return; }
    if (d.act === 'restore-diff') { openRestoreDiff(); return; }
    if (d.act === 'open-digest') { openDigest(); return; }
    if (d.act === 'add-job') { openAddJobModal(); return; }
    if (d.editCustomJob) { openAddJobModal(d.editCustomJob); return; }
    if (d.delCustomJob) {
      st().ext.custom_jobs = st().ext.custom_jobs.filter(j => j.id !== d.delCustomJob);
      st().saveExt('custom_jobs');
      mergeCustomJobs();
      $('#modal').close();
      if ($('#drawer').open) $('#drawer').close();
      render();
      toast('Manual role deleted.');
      return;
    }
    if (d.dataAct === 'run-export') { runExport($('#exp-scope').value, $('#exp-fmt').value); return; }
    if (d.dataAct === 'export-all-ics') { exportICS(null); return; }
    if (d.dataAct === 'copy-brief') { copy($('#brief-md-raw').value, 'Daily briefing copied as Markdown.'); return; }
    if (d.dataAct === 'open-delta') { openScanDelta(); return; }
    if (d.dataAct === 'apply-restore-diff') { applyPendingRestore(); return; }
    if (d.dataAct === 'clear-cache') { await idbClear(); toast('Offline cache cleared.'); openDiagnostics(); return; }
    if (d.dataAct === 'repair-fps') {
      const a = auditFingerprints();
      a.orphans.forEach(k => delete S.fps[k]);
      saveMarks();
      toast(`Pruned ${plural(a.orphans.length, 'orphaned fingerprint')}.`);
      openDiagnostics();
      return;
    }
    if (d.dataAct === 'copy-diag') { copy($('#diag-json-raw').value, 'Diagnostic JSON copied.'); return; }
    if (d.dataAct === 'reset-prefs') {
      st().ext.prefs = {...st().DEFAULT_PREFS, cols: {...st().DEFAULT_COLS}};
      st().saveExt('prefs');
      window.VP?.ux?.applyPrefsToDOM();
      render();
      openDiagnostics();
      toast('UI preferences reset (tracked roles untouched).');
      return;
    }
    if (d.dataAct === 'copy-transfer') { copy($('#transfer-export-code').value, 'Transfer code copied.'); return; }
    if (d.dataAct === 'preview-transfer') {
      const raw = $('#transfer-import-code')?.value || '';
      try {
        const obj = await decodeTransferCode(raw);
        if (obj.kind !== 'vpdir-backup') throw new Error('bad');
        const before = window.VP?.ux?.snapAll();
        applyExtendedFields(obj);
        if (obj.track) {
          const ok = new Set(MARKS.map(m => m[0]));
          syncMarks();
          Object.entries(obj.track).forEach(([id, v]) => {
            if (/^[\w-]{1,40}$/.test(id) && v && ok.has(v.s || '')) S.track[id] = joinMarks(S.track[id], {...v, s: v.s || '', log: Array.isArray(v.log) ? v.log.filter(l => ok.has(l[0])) : []});
          });
          Object.entries(obj.mark_fps || {}).forEach(([k, f]) => {
            if (/^(id|role|url|ct|src|desc):./.test(k) && f?.s && ok.has(f.s) && /^[\w-]{1,40}$/.test(f.id)) S.fps[k] = {s: f.s, id: f.id, at: String(f.at || '')};
          });
          saveMarks();
          syncMarks({save: true});
        }
        if (obj.profile) { S.profile = obj.profile; store.set('profile', S.profile); }
        if (Array.isArray(obj.views)) { S.views = obj.views; store.set('views', S.views); }
        if (window.VP?.ux) VP.ux.pushUndo('Import transfer code', before, VP.ux.snapAll());
        render();
        $('#transfer-preview-msg').innerHTML = `<span class="tag good">Imported ${plural(Object.keys(obj.track || {}).length, 'tracked role')} cleanly!</span>`;
        toast('Transfer code merged.');
      } catch (err) {
        $('#transfer-preview-msg').innerHTML = '<span class="tag bad">Invalid or corrupted transfer code.</span>';
      }
      return;
    }
  });

  document.addEventListener('change', async e => {
    if (e.target.id === 'restore-diff-file' && e.target.files?.[0]) {
      try { previewRestoreData(JSON.parse(await e.target.files[0].text())); }
      catch (err) { $('#restore-diff-preview').innerHTML = '<div class="note warn">Could not parse JSON file.</div>'; }
    }
  });

  document.addEventListener('submit', e => {
    if (e.target.id !== 'manual-job-form') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const editId = e.target.dataset.editId;
    const title = String(fd.get('title') || '').trim();
    const company = String(fd.get('company') || '').trim();
    if (!title || !company) return;
    const tools = fd.getAll('tools');
    const city = fd.get('city');
    const level = fd.get('level');
    const func = fd.get('function');
    const sc = scoreManualJob({title, company, city, level, function: func, tools});
    const expTxt = String(fd.get('exp') || '').trim();
    const expM = /(\d+)/.exec(expTxt);
    const now = new Date().toISOString();
    const job = {
      id: editId || ('custom-' + Date.now().toString(36)),
      custom: true,
      title, company,
      city, cities: [city], location: city + ', India', locations: [city + ', India'],
      level, function: func, tools,
      work_mode: fd.get('work_mode') || '',
      salary: String(fd.get('salary') || '').trim() || null,
      apply_url: safeUrl(fd.get('url')) || null,
      exp_years: expTxt ? {min: expM ? +expM[1] : 10, max: null, text: expTxt} : null,
      employer_id: sc.matchEmp?.id || null,
      category: sc.matchEmp?.category || '',
      tier: sc.matchEmp?.tier || '',
      score: {tools: sc.tools, function: sc.function, seniority: sc.seniority, employer: sc.employer, location: sc.location, penalty: 0, base: sc.base, fresh: 10, total: sc.total},
      band: (S.cfg.scoring.bands.find(b => sc.total >= b.min) || {}).label || 'Tier 3',
      excluded: null,
      platforms: [fd.get('source') || 'headhunter'],
      sources: [{platform: fd.get('source') || 'headhunter', url: safeUrl(fd.get('url')) || '', posted_text: 'Manual entry', via: ['manual']}],
      posted_at: now, original_posted_at: now, precision: 'hour', posted_source: fd.get('source') || 'headhunter',
      first_seen: now, last_seen: now, in_latest_scan: true, portal_only: false, reposted: false,
      excerpt: String(fd.get('excerpt') || '').trim(), desc_chars: String(fd.get('excerpt') || '').trim().length, closed: false,
      penalized: [],
    };
    const list = st().ext.custom_jobs;
    const idx = list.findIndex(x => x.id === job.id);
    if (idx >= 0) list[idx] = job; else list.unshift(job);
    st().saveExt('custom_jobs');
    mergeCustomJobs();
    syncMarks();
    $('#modal').close();
    render();
    toast(`Manual role “${title}” saved (${sc.total} pts).`);
  });

  window.VP.data = {
    openExportHub,
    runExport,
    buildICS,
    exportICS,
    openDigest,
    buildExtendedBackup,
    applyExtendedFields,
    openRestoreDiff,
    openAddJobModal,
    scoreManualJob,
    mergeCustomJobs,
    idbGet,
    idbSet,
    idbClear,
    saveSnapshot,
    openScanDelta,
    auditFingerprints,
    openDiagnostics,
    encodeTransferCode,
    decodeTransferCode,
    openTransferModal,
  };
})();
