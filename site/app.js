/* VP & Director Dashboard: header, dialogs, events and start-up. */
'use strict';

/* ---------------------------------------------------------------- header */
function nextRun() {
  const s = S.cfg?.search?.schedule; if (!s) return null;
  const now = Date.now();
  for (let day = 0; day < 2; day++) for (const h of s.hours_utc) { const d = new Date(); d.setUTCDate(d.getUTCDate() + day); d.setUTCHours(h, s.minute_utc, 0, 0); if (d > now) return d; }
  return null;
}
const running = () => S.run && S.run.status !== 'completed';
function renderScanState() {
  const el = $('#scan-state'), st = S.status, run = S.run;
  let cls = '', html = '';
  if (running()) { cls = 'run'; html = `Scan running · ${Math.max(0, Math.round((Date.now() - Date.parse(run.run_started_at || run.created_at)) / 60000))}m · ${ext(run.html_url, 'view', '', 'link-run')}`; }
  else if (!st) html = S.loadError ? 'Not loaded' : 'Loading…';
  else if (st.state === 'never_run') { cls = 'warn'; html = 'No scan yet'; }
  else {
    const failed = run?.conclusion === 'failure', nx = nextRun();
    cls = st.sources?.linkedin?.state !== 'ok' || failed ? 'warn' : 'ok';
    html = `<span title="${esc(fmtIST(st.finished))}">Updated ${esc(rel(st.finished))}</span><span class="hide-sm"> · next ${esc(nx ? fmtIST(nx.toISOString()) : '—')}</span>${window.VP?.data ? ` · <button type="button" class="linkish" data-data-act="open-delta" data-testid="button-scan-delta" title="What changed since last scan">Delta</button>` : ''}${failed ? ' · ' + ext(run.html_url, 'last run failed') : ''}`;
  }
  el.className = 'scan-state ' + cls;
  el.innerHTML = `<span class="dot"></span><span>${html}</span>`;
  const b = $('#btn-refresh'); b.classList.toggle('spin', !!running()); b.lastElementChild.textContent = running() ? 'Scanning' : 'Refresh';
}
function renderTabs() {
  const ready = S.loaded && S.cfg, fresh = ready ? openRoles().filter(x => x.L.age != null && x.L.age <= S.cfg.scoring.windows.primary_hours).length : null;
  const tracked = Object.values(S.track).filter(t => t.s && t.s !== 'skip').length;
  const dueLauncher = ready && window.VP?.analytics ? (VP.analytics.launcherDueCount() || null) : null;
  $('#tabs').innerHTML = [['shortlist', 'Shortlist', fresh], ['tracker', 'Tracker', tracked || null], ['insights', 'Insights'], ['employers', 'Employers', ready ? S.cfg.employers.length : null], ['launcher', 'Search launcher', dueLauncher], ['coverage', 'Coverage'], ['logic', 'Logic']]
    .map(([id, label, n]) => `<button class="tab" role="tab" aria-selected="${S.tab === id}" data-tab="${id}" data-testid="tab-${id}">${label}${n != null ? `<span class="n">${n}</span>` : ''}</button>`).join('');
}
const VIEWS = {shortlist: viewShortlist, tracker: viewTracker, insights: viewInsights, employers: viewEmployers, launcher: viewLauncher, coverage: viewCoverage, logic: viewLogic};
function render(keepFocus) {
  const main = $('#main');
  renderScanState(); renderTabs(); $('#tip').hidden = true;
  if (!S.loaded) { main.innerHTML = `<section class="view"><div class="kpis">${'<div class="kpi"><div class="skeleton" style="height:28px;width:60%"></div><div class="skeleton" style="height:14px;width:80%;margin-top:10px"></div></div>'.repeat(6)}</div><div class="skeleton" style="height:320px"></div></section>`; return; }
  if (S.loadError || !S.cfg) { main.innerHTML = `<section class="view"><div class="panel empty" data-testid="error-load"><h3>Could not load the published data</h3><p>${esc(S.loadError || 'Unknown error')}</p><button class="btn primary" data-act="reload">Try again</button></div></section>`; return; }
  const id = keepFocus && document.activeElement?.id, pos = ['q', 'eq'].includes(id) ? document.activeElement.selectionStart : null;
  window.VP?.ux?.applyPrefsToDOM();
  main.innerHTML = VIEWS[S.tab]();
  if (S.tab === 'shortlist') { syncSelection(); showCursor(false); }
  if (pos != null) { const q = $('#' + id); q.focus(); q.setSelectionRange(pos, pos); }
  syncHash();
}
function go(tab) {
  S._scrollByTab = S._scrollByTab || {};
  S._scrollByTab[S.tab] = window.scrollY;
  S.tab = tab; S.cursor = -1; render();
  window.scrollTo(0, S._scrollByTab[tab] || 0);
}
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = esc(msg) + (undo ? ' <button class="linkish" id="undo">Undo</button>' : ''); t.classList.add('on');
  if (undo) $('#undo').onclick = () => { undo(); t.classList.remove('on'); };
  clearTimeout(S._toast); S._toast = setTimeout(() => t.classList.remove('on'), undo ? 7000 : 4500);
}

/* ---------------------------------------------------------------- selecting and marking */
function syncSelection() {
  const ids = new Set(filtered().map(({j}) => j.id));
  S.selected = new Set([...S.selected].filter(id => ids.has(id)));
  const all = $('#select-all-jobs'), n = S.selected.size;
  if (all) { all.checked = ids.size > 0 && n === ids.size; all.indeterminate = n > 0 && n < ids.size; all.disabled = !ids.size; }
  const count = $('#selection-count'); if (count) count.textContent = `${n} of ${ids.size} matching jobs selected`;
  $$('[data-select-job]').forEach(i => { i.checked = S.selected.has(i.dataset.selectJob); i.closest('tr,li').classList.toggle('selected', i.checked); });
  $$('[data-bulk-mark],[data-act="clear-selection"],[data-act="bulk-tag"]').forEach(b => { b.disabled = !n; });
  const cmp = $('[data-act="compare"]'); if (cmp) { cmp.disabled = n < 2 || n > 4; cmp.title = 'Select two to four roles to compare them side by side'; }
}
function markMany(ids, value) {
  syncMarks();
  const before = JSON.stringify([S.track, S.fps]);
  const fullBefore = window.VP?.ux?.snapAll();
  setMarks(ids, value);
  const fullAfter = window.VP?.ux?.snapAll();
  if (window.VP?.ux) VP.ux.pushUndo(`Mark ${plural(ids.length, 'job')} ${markName(value)}`, fullBefore, fullAfter);
  render();
  if ($('#drawer').open) openDrawer($('#drawer').dataset.id);
  toast(`${plural(ids.length, 'job')} marked ${markName(value)}.`, () => { [S.track, S.fps] = JSON.parse(before); saveMarks(); rebuildAliases(); render(); if ($('#drawer').open) openDrawer($('#drawer').dataset.id); });
}
function bulkMark(value) {
  // Take a snapshot before "Hide applied and skipped" removes marked jobs from the current results.
  const ids = filtered().map(({j}) => j.id).filter(id => S.selected.has(id));
  if (ids.length) { S.selected.clear(); markMany(ids, value); }
}

/* ---------------------------------------------------------------- dialogs */
function openDrawer(id) {
  window.VP?.ux?.recordRecent(id);
  window.VP?.ux?.markViewed(id);
  const d = $('#drawer');
  const same = d.open && d.dataset.id === id, top = d.scrollTop;
  if (!same && window.VP?.state) VP.state.ext.drawerTab = 'overview';
  const html = drawerHtml(id); if (!html) return;
  d.innerHTML = html; d.dataset.id = id;
  if (!d.open) d.showModal();
  d.scrollTop = same ? top : 0;
}
function openModal(title, sub, body, wide) {
  const m = $('#modal'); m.classList.toggle('wide', !!wide);
  m.innerHTML = `<div class="in"><div class="dhead"><div><h2 class="h2">${title}</h2><p class="sub">${sub}</p></div><button class="btn ghost icon x" data-act="close-modal" data-testid="button-close-modal" aria-label="Close">${ico('x')}</button></div>${body}</div>`;
  if (!m.open) m.showModal();
}
const issueUrl = () => `${GH}/issues/new?` + new URLSearchParams({title: '[SCAN] Refresh requested from dashboard', body: 'Opened from the dashboard Refresh button. Submitting this issue starts a scan; the workflow closes it when the scan ends.'});
function openRefresh() {
  const token = store.get('token', '');
  openModal('Refresh the scan', 'A scan usually takes one to three hours on GitHub Actions. This page updates itself when it finishes.', `
    ${running() ? `<div class="note">${ico('info')}<span>A scan is already running. ${ext(S.run.html_url, 'Watch it on GitHub')}</span></div>` : ''}
    <div class="steps" data-testid="modal-refresh">
      ${token ? `<div class="step"><h3>Start now</h3><p>Uses the access token saved in this browser.</p><div class="row"><button class="btn primary" data-act="dispatch" data-testid="button-dispatch"${running() ? ' disabled' : ''}>${ico('refresh')} Start scan</button><button class="btn" data-act="forget-token" data-testid="button-forget-token">Forget token</button></div></div>` : ''}
      <div class="step"><h3>${token ? 'Or start on GitHub' : 'Start on GitHub'}</h3><p>Opens a pre-filled scan request. Press “Create” on GitHub and the scan starts. Only the repository owner can trigger it.</p><div class="row">${ext(issueUrl(), 'Open scan request ' + ico('out'), 'btn' + (token ? '' : ' primary'), 'link-issue')}${ext(`${GH}/actions/workflows/${WORKFLOW}`, 'Run workflow page ' + ico('out'), 'btn', 'link-workflow')}</div></div>
      ${token ? '' : `<div class="step"><h3>One-click refresh</h3><p>Paste a fine-grained GitHub token limited to this repository with Actions read and write. It is stored only in this browser${store.persistent ? '' : ' tab'}.</p><div class="row"><label class="sr" for="tok">GitHub token</label><input type="password" id="tok" data-testid="input-token" placeholder="github_pat_…" autocomplete="off"><button class="btn" data-act="save-token" data-testid="button-save-token">Save and start</button></div><p>${ext('https://github.com/settings/personal-access-tokens/new', 'Create a token')}</p></div>`}
      <div class="step"><h3>Reload results</h3><p>Fetch the latest published data without starting a scan.</p><div class="row"><button class="btn" data-act="reload" data-testid="button-reload">Reload data</button></div></div>
    </div>`);
}
async function dispatchScan(token) {
  try {
    const r = await fetch(`${API}/actions/workflows/${WORKFLOW}/dispatches`, {method: 'POST', headers: {Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: JSON.stringify({ref: 'main'})});
    if (r.ok) { $('#modal').close(); toast('Scan started. This page updates when it finishes.'); S.run = {status: 'queued', created_at: new Date().toISOString(), html_url: `${GH}/actions/workflows/${WORKFLOW}`}; renderScanState(); clearTimeout(S._poll); S._poll = setTimeout(checkRun, 20000); return true; }
    toast(r.status === 401 || r.status === 403 ? 'GitHub rejected the token. Check its repository and Actions permission.' : `GitHub answered ${r.status}. Use the scan request link instead.`);
  } catch (e) { toast('Could not reach GitHub. Use the scan request link instead.'); }
  return false;
}
async function checkRun() {
  try {
    const r = await fetch(`${API}/actions/workflows/${WORKFLOW}/runs?per_page=5`, {headers: {Accept: 'application/vnd.github+json'}});
    if (!r.ok) return;
    const was = running();
    S.run = ((await r.json()).workflow_runs || []).find(x => x.conclusion !== 'skipped') || null;
    renderScanState();
    if (running()) { clearTimeout(S._poll); S._poll = setTimeout(checkRun, 60000); }
    else if (was) { const changed = await load(); render(); toast(changed ? 'Scan finished. Results updated.' : 'Scan finished. Publishing results…'); if (!changed) setTimeout(async () => { await load(); render(); }, 90000); }
  } catch (e) { /* rate limited or offline: the page still works */ }
}
function openProfile() {
  if (!S.cfg) return;
  const p = S.profile || {}, group = (key, list) => `<div class="chips">${list.map(x => `<label class="pickbox"><input type="checkbox" name="${key}" value="${esc(x)}"${p[key]?.includes(x) ? ' checked' : ''}><span>${esc(x)}</span></label>`).join('')}</div>`;
  const loc = S.cfg.scoring.location;
  openModal('My profile', 'Adds a “Fit” figure to every role. Fill in only what matters to you. Saved in this browser only.', `<form id="profile-form">
    <h3 class="h3">Tools I use</h3>${group('tools', S.cfg.tools)}
    <h3 class="h3">Years of experience</h3><input type="number" name="years" min="0" max="45" value="${esc(p.years || '')}" aria-label="Years of experience">
    <h3 class="h3">Cities I would work in</h3>${group('cities', [...Object.keys(loc.primary.cities), ...Object.keys(loc.secondary.cities)])}
    <h3 class="h3">Levels I want</h3>${group('levels', S.cfg.levels)}
    <h3 class="h3">Functions I want</h3>${group('functions', Object.keys(S.cfg.scoring.function))}
    <div class="row"><button class="btn primary" type="submit" data-testid="button-save-profile">Save profile</button>${S.profile ? '<button class="btn" type="button" data-act="clear-profile">Remove profile</button>' : ''}</div></form>`, true);
}
function openCompare() {
  if (window.VP?.workflow?.renderCompare) return VP.workflow.renderCompare();
  const rows = [...S.selected].map(id => S.jobs.find(j => j.id === id)).filter(Boolean).slice(0, 4).map(j => ({j, L: live(j)}));
  if (rows.length < 2) return;
  const line = (label, pick) => `<tr><th scope="row">${label}</th>${rows.map(x => `<td>${pick(x) || '<span class="muted">—</span>'}</td>`).join('')}</tr>`;
  openModal('Compare roles', 'A dash means the posting does not say.', `<div class="tablewrap"><table class="compare"><tbody>
    ${line('Role', x => `<b>${esc(x.j.title)}</b><div class="sub">${esc(x.j.company)}</div>`)}${line('Score', x => scoreBox(x.j, x.L))}${S.profile ? line('My fit', x => x.L.fit != null ? x.L.fit + '%' : '') : ''}
    ${line('Level', x => esc(x.j.level))}${line('Function', x => esc(x.j.function))}${line('Tools', x => `<div class="tags">${toolTags(x.j)}</div>`)}${line('Experience', x => esc(x.j.exp_years?.text))}${line('City', x => esc(cityList(x.j).join(', ')))}${line('Work mode', x => esc(x.j.work_mode))}
    ${line('Pay', x => esc(x.j.salary))}${line('Posted', x => esc(fmtAge(x.L.age, x.j.precision)))}${line('Applicants', x => esc(x.j.applicants_text))}${line('Employer group', x => x.j.tier ? esc(S.cfg.tiers[x.j.tier]) : 'Outside the target list')}${line('Track', x => markSel(x.j.id, x.j.title))}${line('', x => ext(applyUrl(x.j), 'Apply ' + ico('out'), 'btn sm primary'))}
  </tbody></table></div>`, true);
}
const openHelp = () => openModal('Keyboard shortcuts', 'On the Shortlist tab.', `<dl class="kv keys">${[['/', 'Search'], ['j  k', 'Next or previous role'], ['Enter', 'Open the role'], ['s', 'Save'], ['a', 'Mark Applied'], ['x', 'Skip'], ['o', 'Open the apply page'], ['1 – 7', 'Switch tab'], ['?', 'This list']].map(([k, v]) => `<dt><kbd>${k}</kbd></dt><dd>${v}</dd>`).join('')}</dl>`);

/* ---------------------------------------------------------------- files */
function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function csv() {
  // A leading = + - @ would run as a formula in Excel, so those cells are written as text.
  const q = v => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const head = ['Score', 'Tier', 'My fit %', 'Title', 'Company', 'Level', 'Function', 'Tools', 'Experience', 'City', 'All cities', 'Work mode', 'Posted (IST)', 'Repost', 'First posted (IST)', 'Age hours', 'Freshness', 'Applicants', 'Pay', 'Employer tier', 'Platforms', 'Track', 'Notes', 'Apply URL', 'Filtered out'];
  const rows = filtered().map(({j, L}) => [L.total, L.band, L.fit, j.title, j.company, j.level, j.function, j.tools.join(', '), j.exp_years?.text, j.city, cityList(j).join(', '), j.work_mode, j.posted_at ? fmtIST(j.posted_at) : '', j.reposted ? 'Yes' : '', j.original_posted_at ? fmtIST(j.original_posted_at) : '', L.age?.toFixed(1), L.fs.label, j.applicants_text, j.salary, j.tier, j.platforms.map(pname).join(' '), markName(markOf(j.id)), S.track[j.id]?.note, applyUrl(j), L.excluded ? exLabel(L.excluded) : ''].map(q).join(','));
  download(`vp-director-roles-${today()}.csv`, 'text/csv', '\ufeff' + [head.map(q).join(','), ...rows].join('\r\n'));
  toast(`${plural(rows.length, 'role')} saved to CSV.`);
}
async function restore(file) {
  try {
    const d = JSON.parse(await file.text()), ok = new Set(MARKS.map(m => m[0])), clean = {};
    if (d.kind !== 'vpdir-backup' || typeof d.track !== 'object') throw new Error();
    for (const [id, t] of Object.entries(d.track)) if (/^[\w-]{1,40}$/.test(id) && t && ok.has(t.s || '')) clean[id] = {...t, s: t.s || '', log: Array.isArray(t.log) ? t.log.filter(l => ok.has(l[0])) : []};
    syncMarks();
    S.track = {...S.track, ...clean};
    for (const [k, f] of Object.entries(d.mark_fps || {})) if (/^(id|role|url|ct|src|desc):./.test(k) && f?.s && ok.has(f.s) && /^[\w-]{1,40}$/.test(f.id)) S.fps[k] = {s: f.s, id: f.id, at: String(f.at || '')};
    for (const [id, t] of Object.entries(clean)) { forget(new Set(t.s ? [] : [id])); Object.values(S.fps).forEach(f => { if (f.id === id) Object.assign(f, {s: t.s, at: t.at}); }); }
    saveMarks(); syncMarks({save: true});
    if (d.profile) { S.profile = d.profile; store.set('profile', S.profile); }
    if (Array.isArray(d.views)) { S.views = d.views.filter(v => typeof v.name === 'string' && typeof v.q === 'string'); store.set('views', S.views); }
    window.VP?.data?.applyExtendedFields?.(d);
    render(); toast(`${plural(Object.keys(clean).length, 'tracked role')} restored.`);
  } catch (e) { toast('That file is not a backup from this dashboard.'); }
}
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch (e) { prompt('Copy this:', text); } }

/* ---------------------------------------------------------------- events */
function showCursor(scroll) {
  $$('.cursor').forEach(n => n.classList.remove('cursor'));
  const rows = $$('[data-testid="table-roles"] tbody tr, .rcard'), n = rows[S.cursor]; if (!n) return null;
  n.classList.add('cursor'); if (scroll) n.scrollIntoView({block: 'nearest'});
  return n.dataset.open || n.dataset.card;
}
const refilter = () => { S.limit = window.VP?.state?.getPref('pageSize', 50); if (typeof S.limit !== 'number') S.limit = 50; if (window.VP?.state) VP.state.ext.page = 1; S.cursor = -1; render(); };
const toggle = (set, v) => { set.has(v) ? set.delete(v) : set.add(v); refilter(); };

document.addEventListener('click', async e => {
  if (e.target.closest('select,input,label,textarea')) return;
  const t = e.target.closest('button,[data-goto],[data-open]');
  if (!t || (e.target.closest('a[href]') && !e.target.closest('[data-goto]'))) return;
  const d = t.dataset;
  if (t.id === 'btn-refresh') return openRefresh();
  if (t.id === 'btn-theme') return setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  if (d.bulkMark != null) return bulkMark(d.bulkMark);
  if (d.tab) return go(d.tab);
  if (d.goto) { e.preventDefault(); return go(d.goto); }
  if (d.save) return markMany([d.save], markOf(d.save) === 'saved' ? '' : 'saved');
  if (d.skip) return markMany([d.skip], 'skip');
  if (d.open) {
    if ($('#modal').open && e.target.closest('#modal')) $('#modal').close();
    if (window.VP?.ux?.splitActive() && e.target.closest('[data-testid="table-roles"], .rcards') && !e.target.closest('#modal')) {
      VP.state.ext.previewId = d.open;
      VP.ux.markViewed(d.open);
      VP.ux.recordRecent(d.open);
      render();
      return;
    }
    return openDrawer(d.open);
  }
  if (d.view != null) { decodeView(d.view); S.moreFilters = S.moreFilters || extraFilterCount() > 0; S.tab = 'shortlist'; render(); return $('#roles')?.scrollIntoView(); }
  if (d.window != null) { S.f.window = +d.window; return refilter(); }
  if (d.ins != null) { S.ins.window = +d.ins; return render(); }
  if (d.band) return toggle(S.f.bands, d.band);
  if (d.tool) return toggle(S.f.tools, d.tool);
  if (d.clear) { S.f[d.clear] = ''; return refilter(); }
  if (d.layout) { S.layout = d.layout; store.set('layout', d.layout); return render(); }
  if (d.sort) { S.sort = S.sort.key === d.sort ? {key: d.sort, dir: -S.sort.dir} : {key: d.sort, dir: -1}; return render(); }
  if (d.ecat != null) { S.empF.category = d.ecat; return render(); }
  if (d.check) {
    const now = new Date().toISOString();
    S.checks[d.check] = now; store.set('checks', S.checks);
    if (window.VP?.state) {
      const h = VP.state.ext.check_history[d.check] || [];
      VP.state.ext.check_history[d.check] = [now, ...h].slice(0, 5);
      VP.state.saveExt('check_history');
    }
    return render();
  }
  if (d.delView != null) { S.views.splice(+d.delView, 1); store.set('views', S.views); return render(); }
  if (d.copyJob) { const j = S.jobs.find(x => x.id === d.copyJob); return copy(`${j.title}, ${j.company} (${cityList(j).join(', ')})\n${applyUrl(j)}`, 'Role and link copied.'); }
  switch (d.act) {
    case 'refresh': return openRefresh();
    case 'profile': return openProfile();
    case 'clear-profile': S.profile = null; store.del('profile'); $('#modal').close(); if (S.sort.key === 'fit') S.sort = NEWEST(); return render();
    case 'help': return openHelp();
    case 'compare': return openCompare();
    case 'more': S.limit += 50; return render();
    case 'more-filters': S.moreFilters = !S.moreFilters; return render();
    case 'ins-table': S.ins.table = !S.ins.table; return render();
    case 'clear-selection': S.selected.clear(); return syncSelection();
    case 'clear': S.f = blankFilters(); return refilter();
    case 'save-view': { const name = (prompt('Name this view', '') || '').trim().slice(0, 40); if (name) { S.views.push({name, q: encodeView()}); store.set('views', S.views); render(); toast(`View “${name}” saved.`); } return; }
    case 'copy-view': return copy(`${location.origin}${location.pathname}#shortlist?${encodeView()}`, 'Link to this view copied.');
    case 'csv': return csv();
    case 'backup': return download(`vp-director-tracking-${today()}.json`, 'application/json', window.VP?.data ? VP.data.buildExtendedBackup() : JSON.stringify({kind: 'vpdir-backup', saved: new Date().toISOString(), track: S.track, mark_fps: S.fps, profile: S.profile, views: S.views}, null, 1));
    case 'restore': return $('#restore-file').click();
    case 'close-drawer': return $('#drawer').close();
    case 'close-modal': return $('#modal').close();
    case 'reload': { if ($('#modal').open) $('#modal').close(); const changed = await load(); render(); toast(S.loadError ? 'Could not load data.' : changed ? 'Results updated.' : 'Already showing the latest results.'); return checkRun(); }
    case 'dispatch': return dispatchScan(store.get('token', ''));
    case 'save-token': { const v = $('#tok').value.trim(); if (!v) return toast('Paste a token first.'); if (await dispatchScan(v)) store.set('token', v); return; }
    case 'forget-token': store.del('token'); toast('Token removed from this browser.'); return openRefresh();
  }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'select-all-jobs') { S.selected = t.checked ? new Set(filtered().map(({j}) => j.id)) : new Set(); syncSelection(); }
  else if (t.id === 'restore-file') { if (t.files[0]) restore(t.files[0]); }
  else if (t.id === 'sort-cards') { S.sort = {key: t.value, dir: -1}; render(); }
  else if (d.selectJob != null) { t.checked ? S.selected.add(d.selectJob) : S.selected.delete(d.selectJob); syncSelection(); }
  else if (d.f) { S.f[d.f] = t.value; refilter(); }
  else if (d.t) { S.f[d.t] = t.checked; refilter(); }
  else if (d.et) { S.empF[d.et] = t.checked; render(); }
  else if (d.mark) markMany([d.mark], t.value);
  else if (d.follow) { setTrackField(d.follow, 'follow', t.value); render(); openDrawer(d.follow); }
  else if (d.note) { setTrackField(d.note, 'note', t.value.trim()); render(); }
});
document.addEventListener('input', e => {
  const later = fn => { clearTimeout(S._q); S._q = setTimeout(fn, 120); };
  if (e.target.id === 'q') { S.f.q = e.target.value; S.limit = 50; later(() => render(true)); }
  else if (e.target.id === 'eq') { S.empF.q = e.target.value; later(() => render(true)); }
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'profile-form') return;
  e.preventDefault();
  const f = new FormData(e.target), p = {tools: f.getAll('tools'), cities: f.getAll('cities'), levels: f.getAll('levels'), functions: f.getAll('functions'), years: f.get('years') || ''};
  S.profile = Object.values(p).some(v => v.length) ? p : null; S.profile ? store.set('profile', S.profile) : store.del('profile');
  $('#modal').close(); render(); toast(S.profile ? 'Profile saved. Each role now shows your fit.' : 'Profile is empty, so no fit is shown.');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches?.('tr[data-open]')) return openDrawer(e.target.dataset.open);
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input,select,textarea,dialog')) return;
  if (/^[1-7]$/.test(e.key)) return go(Object.keys(VIEWS)[e.key - 1]);
  if (e.key === '?') return openHelp();
  if (S.tab !== 'shortlist' || !S.cfg) return;
  if (e.key === '/') { e.preventDefault(); return $('#q')?.focus(); }
  const shown = Math.min(filtered().length, S.limit);
  if (e.key === 'j' || e.key === 'k') {
    S.cursor = Math.max(0, Math.min(shown - 1, S.cursor + (e.key === 'j' ? 1 : -1)));
    const cid = showCursor(true);
    if (cid && window.VP?.ux?.splitActive()) {
      VP.state.ext.previewId = cid;
      const pv = $('[data-testid="split-preview"]'), rows = filtered();
      if (pv && rows.length) pv.outerHTML = VP.ux.renderSplitPreview(rows);
    }
    return;
  }
  const id = S.cursor >= 0 && showCursor(false); if (!id) return;
  if (e.key === 'Enter') openDrawer(id);
  else if (e.key === 'o') window.open(applyUrl(S.jobs.find(j => j.id === id)), '_blank', 'noopener');
  else if ('sax'.includes(e.key)) markMany([id], {s: 'saved', a: 'applied', x: 'skip'}[e.key]);
});
/* chart tooltips, for mouse and keyboard */
const tipFor = e => { const n = e.target.closest?.('[data-tip]'), tip = $('#tip'); if (!n) { tip.hidden = true; return; } tip.textContent = n.dataset.tip; tip.hidden = false; const r = (n.querySelector('i') || n).getBoundingClientRect(), b = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, r.left + Math.min(r.width, 240) / 2 - b.width / 2)) + 'px'; tip.style.top = Math.max(8, r.top - b.height - 8) + 'px'; };
document.addEventListener('pointerover', tipFor); document.addEventListener('focusin', tipFor);
document.addEventListener('scroll', () => { $('#tip').hidden = true; }, {passive: true});
/* drag a card between tracker columns */
document.addEventListener('dragstart', e => { const c = e.target.closest?.('[data-drag]'); if (c) e.dataTransfer.setData('text/plain', c.dataset.drag); });
document.addEventListener('dragover', e => { const c = e.target.closest?.('[data-drop]'); $$('.col.over').forEach(n => n !== c && n.classList.remove('over')); if (c) { e.preventDefault(); c.classList.add('over'); } });
document.addEventListener('drop', e => { const c = e.target.closest?.('[data-drop]'); if (!c) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (S.track[id]) markMany([id], c.dataset.drop); });
for (const id of ['drawer', 'modal']) $('#' + id).addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('#skip-link').addEventListener('click', e => { e.preventDefault(); $('#main').focus(); });
narrow.addEventListener('change', () => { if (!S.layout && S.tab === 'shortlist') render(); });
/* A mark made in another tab shows here at once. Nothing is written back, so two tabs can never keep answering each other. */
window.addEventListener('storage', e => {
  if (!S.cfg || (e.key !== null && !['vpdir.track', 'vpdir.mark_fps'].includes(e.key))) return;
  clearTimeout(S._sync); S._sync = setTimeout(() => {
    syncMarks(); render(true);
    if ($('#drawer').open && document.activeElement?.id !== 'note') openDrawer($('#drawer').dataset.id);
  }, 60);
});
window.addEventListener('hashchange', () => { readHash(); render(); });

/* ---------------------------------------------------------------- start */
function setTheme(t) { document.documentElement.dataset.theme = t; store.set('theme', t); $('#btn-theme').innerHTML = ico(t === 'dark' ? 'sun' : 'moon'); }
function readHash() {
  const [tab, q] = [location.hash.slice(1).split('?')[0], location.hash.split('?').slice(1).join('?')];
  if (VIEWS[tab]) S.tab = tab;
  if (tab === 'shortlist' && q) { decodeView(q); S.moreFilters = extraFilterCount() > 0; return true; }
  return false;
}
/* "New since last visit" compares with the visit before this one; a reload within 30 minutes is the same visit. */
(() => { const v = store.get('visit', null), now = Date.now(); S.since = !v ? null : now - Date.parse(v.at) < HOUR / 2 ? v.since : v.at; store.set('visit', {at: v && now - Date.parse(v.at) < HOUR / 2 ? v.at : new Date(now).toISOString(), since: S.since}); })();
$$('[data-ico]').forEach(n => { n.innerHTML = ico(n.dataset.ico); });
setTheme(store.get('theme', null) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
const linked = readHash();
window.VP_restartPoll = mins => {
  clearInterval(S._pollTimer);
  if (mins > 0) S._pollTimer = setInterval(async () => { if (document.visibilityState !== 'visible') return; if (await load() && !$('#drawer').open && !$('#modal').open) render(); checkRun(); }, mins * 60000);
};
(async () => {
  render();                                             // placeholders while the data loads
  await load();
  if (!linked) {
    const stTab = window.VP?.state?.getPref('startupTab', 'shortlist');
    if (stTab && VIEWS[stTab]) S.tab = stTab;
    const defWin = window.VP?.state?.getPref('defaultWindow', 30);
    if (defWin !== 30 && defWin !== undefined) S.f.window = +defWin;
    else if (S.status?.secondary_window_used) S.f.window = 72;
  }
  render(); checkRun();
})();
setInterval(() => { if (document.visibilityState === 'visible' && S.loaded && !S.loadError) renderScanState(); }, 60000);
window.VP_restartPoll(window.VP?.state?.getPref('pollMinutes', 15) ?? 15);
