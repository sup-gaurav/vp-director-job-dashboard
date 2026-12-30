/* VP & Director Dashboard: Batches 2 & 10 — Command Palette, Undo/Redo, Recents/Pinned, Columns & Density, Pagination/Virtualization */
'use strict';

(function () {
  const st = () => window.VP.state;

  /* ---------------------------------------------------------------- #7 Multi-Step Undo / Redo History */
  const MAX_HIST = 30;
  const _undoStack = [];
  const _redoStack = [];

  function snapAll() {
    return JSON.stringify({
      track: store.get('track', {}) || {},
      fps: store.get('mark_fps', {}) || {},
      meta: st().ext.meta || {},
      snooze: st().ext.snooze || {},
      watchlist: st().ext.watchlist || [],
      blocklist: st().ext.blocklist || [],
    });
  }

  function applySnap(raw) {
    const s = JSON.parse(raw);
    store.set('track', s.track || {});
    store.set('mark_fps', s.fps || {});
    st().ext.meta = s.meta || {};
    st().saveExt('meta');
    st().ext.snooze = s.snooze || {};
    st().saveExt('snooze');
    st().ext.watchlist = s.watchlist || [];
    st().saveExt('watchlist');
    st().ext.blocklist = s.blocklist || [];
    st().saveExt('blocklist');
    syncMarks();
    render();
    if ($('#drawer').open && $('#drawer').dataset.id) openDrawer($('#drawer').dataset.id);
  }

  function pushUndo(label, beforeSnap, afterSnap) {
    if (beforeSnap === afterSnap) return;
    _undoStack.push({label, at: new Date().toISOString(), before: beforeSnap, after: afterSnap});
    if (_undoStack.length > MAX_HIST) _undoStack.shift();
    _redoStack.length = 0;
  }

  function runUndo() {
    const entry = _undoStack.pop();
    if (!entry) { toast('Nothing to undo.'); return false; }
    _redoStack.push(entry);
    applySnap(entry.before);
    toast(`Undid: ${entry.label}`);
    return true;
  }

  function runRedo() {
    const entry = _redoStack.pop();
    if (!entry) { toast('Nothing to redo.'); return false; }
    _undoStack.push(entry);
    applySnap(entry.after);
    toast(`Redid: ${entry.label}`);
    return true;
  }

  function openHistory() {
    const uList = [..._undoStack].reverse();
    openModal('Action history', 'Undo or redo up to 30 recent tracking, tag, snooze, and watchlist changes.', `
      <div class="links" style="margin-bottom:12px">
        <button type="button" class="btn sm" data-ux-act="undo"${!_undoStack.length ? ' disabled' : ''}>${ico('undo')} Undo (${_undoStack.length})</button>
        <button type="button" class="btn sm" data-ux-act="redo"${!_redoStack.length ? ' disabled' : ''}>${ico('redo')} Redo (${_redoStack.length})</button>
      </div>
      ${uList.length ? `<div class="tablewrap"><table><thead><tr><th>Action</th><th>When</th></tr></thead><tbody>${uList.map(e => `<tr><td>${esc(e.label)}</td><td class="sub nowrap">${esc(rel(e.at))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">No actions recorded in this session yet.</p>'}
    `);
  }

  /* ---------------------------------------------------------------- #8 Recently Viewed & Pinned Views */
  function recordRecent(id) {
    if (!id) return;
    const ext = st().ext;
    ext.recent = [{id, at: new Date().toISOString()}, ...ext.recent.filter(r => r.id !== id)].slice(0, 15);
    st().saveExt('recent');
  }

  function renderPinnedStrip() {
    const pinned = (S.views || []).map((v, i) => ({...v, i})).filter(v => v.pinned);
    if (!pinned.length) return '';
    return `<div class="pinned-strip" data-testid="pinned-views" role="region" aria-label="Pinned views">
      <span class="lbl">${ico('pin')} Pinned:</span>
      ${pinned.map(v => `<button type="button" class="chip" data-view="${esc(v.q)}">${esc(v.name)}</button>`).join('')}
    </div>`;
  }

  function openRecents() {
    const list = st().ext.recent.map(r => ({...r, j: S.jobs.find(x => x.id === r.id), snap: S.track[r.id]?.snap})).filter(r => r.j || r.snap);
    openModal('Recently viewed roles', 'Last 15 roles you opened in this browser.', `
      ${list.length ? `<div class="tablewrap"><table><tbody>${list.map(r => {
        const title = r.j?.title || r.snap?.title || 'Untitled';
        const company = r.j?.company || r.snap?.company || '';
        return `<tr class="rowlink" data-open="${esc(r.id)}"><td><b>${esc(title)}</b><div class="sub">${esc(company)}</div></td><td class="sub num nowrap">${esc(rel(r.at))}</td></tr>`;
      }).join('')}</tbody></table></div>
      <div class="links" style="margin-top:12px"><button type="button" class="btn sm ghost" data-ux-act="clear-recents">Clear recent history</button></div>` : '<p class="sub">Open any role to build your history.</p>'}
    `);
  }

  /* ---------------------------------------------------------------- #9 Columns & Density */
  const COL_DEFS = [
    ['fit', 'Fit %'],
    ['tools', 'Tools'],
    ['exp', 'Experience'],
    ['mode', 'Work mode'],
    ['salary', 'Salary'],
    ['tier', 'Employer tier'],
    ['tags', 'Tags & Priority'],
    ['applicants', 'Applicants'],
    ['platforms', 'Found on'],
  ];

  function applyPrefsToDOM() {
    const p = st().ext.prefs;
    const main = $('#main');
    if (main) main.dataset.density = p.density || 'comfortable';
    document.documentElement.dataset.contrast = p.highContrast ? 'high' : 'normal';
    document.documentElement.dataset.hints = p.showShortcutHints === false ? 'off' : 'on';
    document.documentElement.style.fontSize = (p.fontScale && p.fontScale !== '100') ? `${p.fontScale}%` : '';
  }

  const colOn = key => st().ext.prefs.cols?.[key] !== false;

  function openViewOptions() {
    const p = st().ext.prefs;
    openModal('Columns & density', 'Customize the Shortlist table layout. Changes apply immediately and persist in this browser.', `
      <div>
        <h3 class="h3">Display density</h3>
        <div class="seg" style="margin-top:8px" role="group" aria-label="Display density">
          ${[['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']].map(([v, l]) => `<button type="button" data-set-density="${v}" data-testid="density-${v}" aria-pressed="${(p.density || 'comfortable') === v}">${l}</button>`).join('')}
        </div>
      </div>
      <div style="margin-top:16px">
        <h3 class="h3">Visible columns & details</h3>
        <div class="chips" style="margin-top:8px">
          ${COL_DEFS.map(([k, l]) => `<label class="pickbox"><input type="checkbox" data-col-toggle="${k}" data-testid="col-toggle-${k}"${colOn(k) ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}
        </div>
      </div>
      <div class="links" style="margin-top:16px">
        <button type="button" class="btn sm" data-ux-act="reset-cols">Reset defaults</button>
        <button type="button" class="btn sm" data-ux-act="mark-visible-viewed" data-testid="button-mark-visible-viewed">Mark visible as viewed</button>
        <button type="button" class="btn sm ghost" data-ux-act="clear-viewed" data-testid="button-clear-viewed">Clear viewed history</button>
      </div>
    `);
  }

  /* ---------------------------------------------------------------- #10 Smart Pagination & Virtualized All */
  const VIRT_ROW_H = 76;
  const VIRT_OVERSCAN = 8;
  let _virtRows = [];
  let _virtTimer = null;

  function getPagedSlice(rows) {
    const size = st().getPref('pageSize', 50);
    if (size === 'virtual') {
      _virtRows = rows;
      const start = Math.max(0, Math.floor((window.scrollY - 400) / VIRT_ROW_H) - VIRT_OVERSCAN);
      const count = Math.ceil((window.innerHeight || 900) / VIRT_ROW_H) + VIRT_OVERSCAN * 2;
      const end = Math.min(rows.length, start + count);
      return {shown: rows.slice(start, end), mode: 'virtual', start, end, total: rows.length};
    }
    _virtRows = [];
    const nSize = +size || 50;
    const maxPage = Math.max(1, Math.ceil(rows.length / nSize));
    if (st().ext.page > maxPage) st().ext.page = maxPage;
    // Keep incremental "Show more" behavior when page === 1 (compatible with S.limit tests)
    if (st().ext.page === 1) {
      const end = Math.min(rows.length, S.limit || nSize);
      return {shown: rows.slice(0, end), mode: 'inc', start: 0, end, total: rows.length, pageSize: nSize, maxPage};
    }
    const start = (st().ext.page - 1) * nSize;
    const end = Math.min(rows.length, start + nSize);
    return {shown: rows.slice(start, end), mode: 'paged', start, end, total: rows.length, pageSize: nSize, maxPage};
  }

  function renderVirtualSpacers(slice, colSpan = 9) {
    if (slice.mode !== 'virtual') return {top: '', bottom: ''};
    const topH = slice.start * VIRT_ROW_H;
    const botH = Math.max(0, (slice.total - slice.end) * VIRT_ROW_H);
    return {
      top: topH ? `<tr class="virt-spacer" aria-hidden="true"><td colspan="${colSpan}" style="height:${topH}px;padding:0;border:0"></td></tr>` : '',
      bottom: botH ? `<tr class="virt-spacer" aria-hidden="true"><td colspan="${colSpan}" style="height:${botH}px;padding:0;border:0"></td></tr>` : '',
    };
  }

  function updateVirtualWindow() {
    if (S.tab !== 'shortlist' || st().getPref('pageSize', 50) !== 'virtual' || layoutNow() !== 'table') return;
    const tbody = $('[data-testid="table-roles"] tbody');
    if (!tbody || !_virtRows.length) return;
    const tableTop = tbody.getBoundingClientRect().top + window.scrollY;
    const relY = Math.max(0, window.scrollY - tableTop);
    const start = Math.max(0, Math.floor(relY / VIRT_ROW_H) - VIRT_OVERSCAN);
    const count = Math.ceil((window.innerHeight || 900) / VIRT_ROW_H) + VIRT_OVERSCAN * 2;
    const end = Math.min(_virtRows.length, start + count);
    const topH = start * VIRT_ROW_H;
    const botH = Math.max(0, (_virtRows.length - end) * VIRT_ROW_H);
    const cols = tbody.closest('table')?.querySelectorAll('thead th').length || 9;
    tbody.innerHTML = (topH ? `<tr class="virt-spacer" aria-hidden="true"><td colspan="${cols}" style="height:${topH}px;padding:0;border:0"></td></tr>` : '')
      + _virtRows.slice(start, end).map(roleRow).join('')
      + (botH ? `<tr class="virt-spacer" aria-hidden="true"><td colspan="${cols}" style="height:${botH}px;padding:0;border:0"></td></tr>` : '');
    if (typeof syncSelection === 'function') syncSelection();
  }

  function renderPagination(rows, slice) {
    if (!rows.length) return '';
    const size = st().getPref('pageSize', 50);
    const moreBtn = (slice.mode === 'inc' && rows.length > slice.end)
      ? `<button class="btn" data-act="more" data-testid="button-more">Show ${Math.min(typeof size === 'number' ? size : 50, rows.length - slice.end)} more</button>`
      : '';
    const pageNav = (size !== 'virtual' && rows.length > (+size || 50))
      ? `<button type="button" class="btn sm" data-page-nav="prev"${st().ext.page <= 1 ? ' disabled' : ''}>Prev</button>
         <span class="sub">Showing ${slice.start + 1}–${slice.end} of ${rows.length}</span>
         <button type="button" class="btn sm" data-page-nav="next"${slice.end >= rows.length ? ' disabled' : ''}>Next</button>`
      : (size === 'virtual' ? `<span class="sub">Virtualized window: ${slice.start + 1}–${slice.end} of ${rows.length}</span>` : `<span class="sub">${rows.length} roles</span>`);
    return `<div class="pager" data-testid="pagination-bar">
      ${moreBtn}
      <div class="links">${pageNav}
        <label class="sub" style="display:inline-flex;align-items:center;gap:6px">Rows
          <select id="page-size-sel" data-testid="select-page-size" aria-label="Rows per page" style="min-height:32px">
            ${[['25', '25'], ['50', '50'], ['100', '100'], ['virtual', 'Virtualized All']].map(([v, l]) => `<option value="${v}"${String(size) === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
      </div>
    </div>`;
  }

  /* ---------------------------------------------------------------- #6 Global Command Palette (Ctrl+K) */
  let _cmdItems = [];
  let _cmdIdx = 0;

  function ensurePaletteDialog() {
    let dlg = $('#cmd-palette');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'cmd-palette';
      dlg.className = 'cmd-dialog';
      dlg.setAttribute('aria-label', 'Command palette');
      document.body.appendChild(dlg);
      dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    }
    return dlg;
  }

  function buildPaletteItems(query) {
    const q = (query || '').trim().toLowerCase();
    const match = (...parts) => !q || parts.join(' ').toLowerCase().includes(q);
    const items = [];

    const tabs = [
      ['shortlist', 'Shortlist', 'Tab · Key 1'],
      ['tracker', 'Tracker', 'Tab · Key 2'],
      ['insights', 'Insights', 'Tab · Key 3'],
      ['employers', 'Employers', 'Tab · Key 4'],
      ['launcher', 'Search launcher', 'Tab · Key 5'],
      ['coverage', 'Coverage', 'Tab · Key 6'],
      ['logic', 'Logic', 'Tab · Key 7'],
    ];
    tabs.forEach(([id, label, sub]) => {
      if (match(label, sub)) items.push({group: 'Navigate', label, sub, run: () => go(id)});
    });

    const actions = [
      ['Columns & density', 'Customize table layout', () => openViewOptions()],
      ['Manage saved views', 'Pin, rename & reorder views', () => VP.search?.openViewManager()],
      ['Recently viewed roles', 'Open role history', () => openRecents()],
      ['Undo last action', 'Ctrl+Z', () => runUndo()],
      ['Redo last action', 'Ctrl+Shift+Z', () => runRedo()],
      ['Action history', 'Inspect undo/redo stack', () => openHistory()],
      ['Toggle colour theme', 'Light / Dark', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')],
      ['My profile', 'Edit fit criteria', () => openProfile()],
      ['Search syntax help', 'Boolean, fields & regex', () => VP.search?.openSearchHelp()],
      ['Keyboard shortcuts', 'Key ?', () => openHelp()],
      ['Refresh scan', 'Start or reload scan', () => openRefresh()],
      ['Workspace tools menu', 'All utilities', () => openToolsMenu()],
    ];
    if (window.VP?.workflow) {
      actions.unshift(
        ['Rapid Triage mode', 'Review roles one by one', () => VP.workflow.openTriage()],
        ['Manage muted companies', 'Company blocklist', () => VP.workflow.openMutedManager()],
      );
    }
    if (window.VP?.analytics) {
      actions.push(['What-If score simulator', 'Test custom weights', () => VP.analytics.openSimulator()]);
    }
    if (window.VP?.data) {
      actions.push(
        ['Export Hub', 'CSV, JSON, Markdown, TSV', () => VP.data.openExportHub()],
        ['Daily Executive Briefing', 'Top picks & scan summary', () => VP.data.openDigest()],
        ['Add manual external role', 'Import from headhunter/Naukri', () => VP.data.openAddJobModal()],
        ['Smart backup restore', 'Preview diff & merge', () => VP.data.openRestoreDiff()],
        ['Scan Delta tracker', 'What changed since last scan', () => VP.data.openScanDelta()],
        ['Health & diagnostics', 'Storage quota & repair', () => VP.data.openDiagnostics()],
        ['Transfer state code', 'Compact copy/paste sync', () => VP.data.openTransferModal()],
      );
    }
    if (window.VP?.ux?.openPreferences) {
      actions.push(['Workspace preferences', 'Defaults, contrast & fonts', () => openPreferences()]);
    }
    actions.forEach(([label, sub, run]) => {
      if (match(label, sub)) items.push({group: 'Actions', label, sub, run});
    });

    (VP.search?.PRESETS || []).forEach(p => {
      if (match(p.label, p.desc, 'preset')) items.push({group: 'Smart presets', label: p.label, sub: p.desc, run: () => VP.search.applyPreset(p.id)});
    });
    (S.views || []).forEach(v => {
      if (match(v.name, 'saved view')) items.push({group: 'Saved views', label: v.name, sub: v.q, run: () => { decodeView(v.q); S.moreFilters = extraFilterCount() > 0; S.tab = 'shortlist'; render(); }});
    });

    if (S.jobs?.length && q.length >= 2) {
      S.jobs.filter(j => !j.closed && match(j.title, j.company, j.city)).slice(0, 8).forEach(j => {
        items.push({group: 'Roles', label: j.title, sub: `${j.company} · ${j.city}`, run: () => openDrawer(j.id)});
      });
    }
    if (S.cfg?.employers?.length && q.length >= 2) {
      S.cfg.employers.filter(e => match(e.name, e.tier, e.focus)).slice(0, 6).forEach(e => {
        items.push({group: 'Employers', label: e.name, sub: e.tier, run: () => window.VP?.analytics?.openEmployerDrawer ? VP.analytics.openEmployerDrawer(e.id) : (S.f = {...blankFilters(), window: 0, company: e.name}, S.tab = 'shortlist', render())});
      });
    }
    return items.slice(0, 40);
  }

  function renderPaletteList() {
    const listEl = $('#cmd-list');
    if (!listEl) return;
    if (!_cmdItems.length) {
      listEl.innerHTML = '<p class="sub" style="padding:16px;text-align:center">No matching commands, roles, or employers.</p>';
      return;
    }
    let lastGroup = '', html = '';
    _cmdItems.forEach((it, i) => {
      if (it.group !== lastGroup) { html += `<div class="cmd-group">${esc(it.group)}</div>`; lastGroup = it.group; }
      html += `<button type="button" class="cmd-item${i === _cmdIdx ? ' active' : ''}" data-cmd-idx="${i}"><span>${esc(it.label)}</span><span class="cmd-sub">${esc(it.sub || '')}</span></button>`;
    });
    listEl.innerHTML = html;
    listEl.querySelector('.cmd-item.active')?.scrollIntoView({block: 'nearest'});
  }

  function openPalette() {
    st().setPref('paletteOpened', true);
    const dlg = ensurePaletteDialog();
    _cmdIdx = 0;
    _cmdItems = buildPaletteItems('');
    dlg.innerHTML = `<div class="cmd-head">${ico('search')}<input type="text" id="cmd-input" data-testid="input-cmd-palette" placeholder="Jump to tab, action, preset, role, or employer…" autocomplete="off"><span class="kbd-badge">Esc</span></div><div class="cmd-list" id="cmd-list" data-testid="cmd-palette-list"></div>`;
    renderPaletteList();
    if (!dlg.open) dlg.showModal();
    setTimeout(() => $('#cmd-input')?.focus(), 10);
  }

  function openToolsMenu() {
    const tile = (title, desc, icon, act) => `<button type="button" class="tool-tile" data-tools-run="${esc(act)}">${ico(icon)}<div><b>${esc(title)}</b><span class="sub">${esc(desc)}</span></div></button>`;
    openModal('Workspace tools', 'Secondary workflows and utilities — keeping the main toolbar uncluttered.', `
      <div class="tools-grid" data-testid="tools-menu-grid">
        ${tile('Command palette', 'Quick jump (Ctrl+K)', 'search', 'palette')}
        ${tile('Workspace preferences', 'Defaults, contrast & fonts', 'sliders', 'preferences')}
        ${tile('Recently viewed', `${st().ext.recent.length} roles in history`, 'clock', 'recents')}
        ${tile('Columns & density', 'Customize table display', 'columns', 'view-options')}
        ${tile('Action history', `${_undoStack.length} undo · ${_redoStack.length} redo`, 'undo', 'history')}
        ${tile('Manage saved views', `${S.views.length} saved views`, 'pin', 'manage-views')}
        ${tile('Search syntax', 'Boolean, fields & regex', 'help', 'search-help')}
        ${tile('Quick-Start guide', 'Show onboarding checklist', 'check', 'show-tour')}
        ${window.VP?.workflow ? tile('Rapid Triage mode', 'Keyboard-first review', 'zap', 'triage') : ''}
        ${window.VP?.workflow ? tile('Muted companies', `${st().ext.blocklist.length} muted`, 'eyeOff', 'muted') : ''}
        ${window.VP?.analytics ? tile('What-If simulator', 'Test custom score weights', 'sliders', 'simulator') : ''}
        ${window.VP?.data ? tile('Export Hub', 'CSV, JSON, Markdown, TSV', 'down', 'export-hub') : ''}
        ${window.VP?.data ? tile('Daily Briefing', 'Executive digest & picks', 'spark', 'digest') : ''}
        ${window.VP?.data ? tile('Add manual role', 'Track external listings', 'plus', 'add-job') : ''}
        ${window.VP?.data ? tile('Smart Restore', 'Preview backup diff & merge', 'up', 'restore-diff') : ''}
        ${window.VP?.data ? tile('Scan Delta', 'Changes since last scan', 'refresh', 'scan-delta') : ''}
        ${window.VP?.data ? tile('Health & diagnostics', 'Storage quota & repair', 'shield', 'diagnostics') : ''}
        ${window.VP?.data ? tile('Transfer code', 'Compact sync copy/paste', 'copy', 'transfer') : ''}
      </div>
    `, true);
  }

  /* ---------------------------------------------------------------- #46 Desktop Split-Pane Live Preview */
  const splitActive = () => !!st().getPref('splitPane', false) && window.innerWidth > 1100;

  function renderSplitPreview(rows) {
    if (!rows.length) return '';
    let id = st().ext.previewId;
    if (!id || !rows.some(r => r.j.id === id)) id = rows[0].j.id;
    st().ext.previewId = id;
    const j = S.jobs.find(x => x.id === id);
    if (!j) return '';
    const L = live(j), t = S.track[id] || {};
    return `<aside class="split-preview" data-testid="split-preview" aria-label="Live role preview">
      <div class="dhead">${scoreBox(j, L)}<div><h2>${esc(j.title)}</h2><div class="sub">${esc(j.company)} · ${esc(cityList(j).join(', '))}</div></div></div>
      <div class="tags">${freshTag(L)}${fitTag(L)}${levelTags(j)}${j.salary ? `<span class="tag">${esc(j.salary)}</span>` : ''}${window.VP?.workflow ? VP.workflow.renderRoleMetaBadges(id) : ''}</div>
      <div class="links">
        ${ext(applyUrl(j), 'Apply ' + ico('out'), 'btn sm primary')}
        <button type="button" class="btn sm" data-open-full-drawer="${esc(id)}" data-testid="split-expand-drawer">Full drawer</button>
        <button type="button" class="btn sm ghost" onclick="window.print()">${ico('printer')} Print</button>
      </div>
      <div class="row" style="display:flex;gap:8px;align-items:center">${markSel(id, j.title)}${j.applicants_text ? `<span class="sub">${esc(j.applicants_text)}</span>` : ''}</div>
      ${j.evidence?.length ? `<div><h3 class="h3">Tool evidence</h3>${j.evidence.slice(0, 2).map(q => `<p class="quote">${esc(q.text)}</p>`).join('')}</div>` : ''}
      ${j.excerpt ? `<div><h3 class="h3">Excerpt</h3><p class="excerpt">${esc(j.excerpt.slice(0, 500))}${j.excerpt.length > 500 ? '…' : ''}</p></div>` : ''}
      ${t.note ? `<div><h3 class="h3">Your note</h3><p class="sub">${esc(t.note)}</p></div>` : ''}
    </aside>`;
  }

  /* ---------------------------------------------------------------- #47 Viewed-Role Tracking */
  function markViewed(id) {
    if (!id) return;
    st().ext.viewed[id] = Date.now();
    st().saveExt('viewed');
  }

  /* ---------------------------------------------------------------- #48 Sticky Mobile Bottom Action Bar */
  function ensureMobileBar() {
    if ($('#mobile-bar')) return;
    const nav = document.createElement('nav');
    nav.id = 'mobile-bar';
    nav.className = 'mobile-bar';
    nav.dataset.testid = 'mobile-bar';
    nav.setAttribute('aria-label', 'Quick mobile actions');
    nav.innerHTML = `
      <button type="button" data-mob="search">${ico('search')}<span>Search</span></button>
      <button type="button" data-mob="filters">${ico('sliders')}<span>Filters</span></button>
      <button type="button" data-mob="triage">${ico('zap')}<span>Triage</span></button>
      <button type="button" data-mob="tracker">${ico('star')}<span>Tracker</span></button>
      <button type="button" data-mob="palette">${ico('keys')}<span>⌘K</span></button>`;
    document.body.appendChild(nav);
  }

  /* ---------------------------------------------------------------- #49 Quick-Start Checklist & Smart Empty State */
  function renderQuickStart() {
    if (st().getPref('tourDismissed', false)) return '';
    const steps = [
      ['profile', 'Set profile', !!S.profile, () => openProfile()],
      ['view', 'Save a view', (S.views || []).length > 0, () => VP.search?.openViewManager()],
      ['track', 'Track a role', Object.values(S.track).some(t => t.s && t.s !== 'skip'), () => $('#roles')?.scrollIntoView()],
      ['watch', 'Watch employer', st().ext.watchlist.length > 0, () => go('employers')],
      ['palette', 'Try ⌘K palette', !!st().getPref('paletteOpened', false), () => openPalette()],
    ];
    const done = steps.filter(s => s[2]).length;
    if (done === steps.length) return '';
    return `<div class="quickstart" data-testid="quickstart-bar" role="region" aria-label="Quick-start checklist">
      <span class="sub" style="font-weight:700">Quick start (${done}/${steps.length})</span>
      <div class="qs-steps">${steps.map(([k, l, ok]) => `<button type="button" class="qs-step${ok ? ' done' : ''}" data-qs-step="${k}">${ok ? '✓ ' : ''}${esc(l)}</button>`).join('')}</div>
      <button type="button" class="btn ghost icon" style="width:28px;height:28px;min-height:28px" data-ux-act="dismiss-tour" data-testid="dismiss-quickstart" aria-label="Dismiss quick start">${ico('x')}</button>
    </div>`;
  }

  function renderSmartEmpty() {
    const f = S.f;
    const suggestions = [];
    const testRelax = (label, patch, rmSpec) => {
      const alt = {...f, ...patch};
      const n = filtered(alt).length;
      if (n > 0) suggestions.push({label, count: n, rmSpec});
    };
    if (f.window && f.window < 72) testRelax('Widen to 72h', {window: 72}, 'setwin:72');
    if (f.window) testRelax('Show All dates', {window: 0}, 'setwin:0');
    if (f.q?.trim()) testRelax('Clear search', {q: ''}, 'text:q');
    if (f.city) testRelax(`Clear city (${f.city})`, {city: ''}, 'text:city');
    if (f.category) testRelax(`Clear category (${f.category})`, {category: ''}, 'text:category');
    if (f.platform) testRelax(`Clear platform`, {platform: ''}, 'text:platform');
    if (f.bands.size) testRelax('Clear tier chips', {bands: new Set()}, 'clearbands');
    if (f.tools.size) testRelax('Clear required tools', {tools: new Set()}, 'cleartools');
    if (f.minScore) testRelax('Remove min score', {minScore: ''}, 'text:minScore');
    if (f.minFit) testRelax('Remove min fit', {minFit: ''}, 'text:minFit');
    if (f.hasSalary) testRelax('Include unlisted salary', {hasSalary: false}, 'flag:hasSalary');
    if (f.hideReposts) testRelax('Include reposts', {hideReposts: false}, 'unhide:hideReposts');
    if (f.hideDone) testRelax('Include applied/skipped', {hideDone: false}, 'unhide:hideDone');
    if (!f.excluded) testRelax('Show filtered-out', {excluded: true}, 'setflag:excluded');

    return `<div class="panel empty" data-testid="empty-roles">
      <h3>No roles match these filters</h3>
      <p>${suggestions.length ? 'Try relaxing one of these filters to see real matching roles:' : 'Try a wider window or clear all filters.'}</p>
      ${suggestions.length ? `<div class="recovery-pills" data-testid="empty-recovery-pills">${suggestions.slice(0, 6).map(s => `<button type="button" class="chip" data-recover-filter="${esc(s.rmSpec)}">${esc(s.label)} <b>(+${s.count})</b></button>`).join('')}</div>` : ''}
      <button class="btn" data-act="clear" data-testid="button-clear">Clear filters</button>
    </div>`;
  }

  /* ---------------------------------------------------------------- #50 Workspace Preferences Hub */
  function openPreferences() {
    const p = st().ext.prefs;
    openModal('Workspace preferences', 'Personalize defaults, polling, contrast, typography, and timestamps. Saved locally in this browser.', `
      <form id="prefs-form" class="form-grid" data-testid="preferences-form">
        <label>Startup tab
          <select name="startupTab" data-testid="pref-startup-tab">
            ${[['shortlist', 'Shortlist'], ['tracker', 'Tracker'], ['insights', 'Insights'], ['employers', 'Employers'], ['launcher', 'Search launcher']].map(([v, l]) => `<option value="${v}"${p.startupTab === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <label>Default posting window
          <select name="defaultWindow" data-testid="pref-default-window">
            ${[['30', '30 hours'], ['72', '72 hours'], ['168', '7 days'], ['0', 'All dates']].map(([v, l]) => `<option value="${v}"${String(p.defaultWindow) === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <label>Auto-refresh interval
          <select name="pollMinutes" data-testid="pref-poll">
            ${[['0', 'Off'], ['5', 'Every 5 minutes'], ['15', 'Every 15 minutes'], ['30', 'Every 30 minutes']].map(([v, l]) => `<option value="${v}"${String(p.pollMinutes) === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <label>Font scale
          <select name="fontScale" data-testid="pref-font-scale">
            ${[['95', '95% Compact'], ['100', '100% Default'], ['110', '110% Large']].map(([v, l]) => `<option value="${v}"${String(p.fontScale) === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <label>Timestamp format
          <select name="timeFormat" data-testid="pref-time-format">
            ${[['ist24', 'IST 24-hour'], ['ist12', 'IST 12-hour (AM/PM)'], ['relative', 'Relative first']].map(([v, l]) => `<option value="${v}"${p.timeFormat === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <div class="full" style="display:flex;flex-wrap:wrap;gap:16px">
          <label class="check"><input type="checkbox" name="highContrast" data-testid="pref-high-contrast"${p.highContrast ? ' checked' : ''}>High-contrast borders &amp; muted text</label>
          <label class="check"><input type="checkbox" name="showShortcutHints"${p.showShortcutHints !== false ? ' checked' : ''}>Show keyboard shortcut badges</label>
        </div>
        <div class="full links" style="margin-top:8px">
          <button type="submit" class="btn primary" data-testid="pref-save">Save preferences</button>
          <button type="button" class="btn ghost" data-ux-act="reset-prefs">Reset defaults</button>
        </div>
      </form>
    `);
  }

  /* ---------------------------------------------------------------- back-to-top button */
  function ensureBackTop() {
    if ($('#back-top')) return;
    const b = document.createElement('button');
    b.id = 'back-top';
    b.type = 'button';
    b.className = 'btn sm back-top';
    b.hidden = true;
    b.innerHTML = `${ico('up')} Top`;
    b.addEventListener('click', () => window.scrollTo({top: 0, behavior: 'smooth'}));
    document.body.appendChild(b);
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const dlg = $('#cmd-palette');
      if (dlg?.open) dlg.close(); else openPalette();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.closest?.('input,textarea,select')) {
      e.preventDefault();
      if (e.shiftKey) runRedo(); else runUndo();
      return;
    }
    const dlg = $('#cmd-palette');
    if (dlg?.open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); _cmdIdx = Math.min(_cmdItems.length - 1, _cmdIdx + 1); renderPaletteList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); _cmdIdx = Math.max(0, _cmdIdx - 1); renderPaletteList(); }
      else if (e.key === 'Enter' && _cmdItems[_cmdIdx]) { e.preventDefault(); const fn = _cmdItems[_cmdIdx].run; dlg.close(); fn(); }
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'cmd-input') {
      _cmdIdx = 0;
      _cmdItems = buildPaletteItems(e.target.value);
      renderPaletteList();
    }
  });

  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.cmdIdx != null && _cmdItems[+d.cmdIdx]) {
      const fn = _cmdItems[+d.cmdIdx].run;
      $('#cmd-palette')?.close();
      fn();
      return;
    }
    if (d.act === 'cmd-palette') return openPalette();
    if (d.act === 'tools-menu') return openToolsMenu();
    if (d.act === 'view-options') return openViewOptions();
    if (d.act === 'toggle-split') {
      st().setPref('splitPane', !st().getPref('splitPane', false));
      render();
      return;
    }
    if (d.openFullDrawer) {
      const id = d.openFullDrawer;
      const prev = st().getPref('splitPane', false);
      st().setPref('splitPane', false);
      openDrawer(id);
      st().setPref('splitPane', prev);
      return;
    }
    if (d.mob) {
      if (d.mob === 'search') { go('shortlist'); setTimeout(() => $('#q')?.focus(), 50); }
      else if (d.mob === 'filters') { go('shortlist'); S.moreFilters = true; render(); $('#roles')?.scrollIntoView(); }
      else if (d.mob === 'triage') VP.workflow?.openTriage();
      else if (d.mob === 'tracker') go('tracker');
      else if (d.mob === 'palette') openPalette();
      return;
    }
    if (d.qsStep) {
      if (d.qsStep === 'profile') openProfile();
      else if (d.qsStep === 'view') VP.search?.openViewManager();
      else if (d.qsStep === 'track') $('#roles')?.scrollIntoView();
      else if (d.qsStep === 'watch') go('employers');
      else if (d.qsStep === 'palette') openPalette();
      return;
    }
    if (d.recoverFilter) {
      const spec = d.recoverFilter;
      if (spec.startsWith('setwin:')) S.f.window = +spec.slice(7);
      else if (spec === 'clearbands') S.f.bands.clear();
      else if (spec === 'cleartools') S.f.tools.clear();
      else if (spec.startsWith('unhide:')) S.f[spec.slice(7)] = false;
      else if (spec.startsWith('setflag:')) S.f[spec.slice(8)] = true;
      else return VP.search?.removeFilter(spec);
      refilter();
      return;
    }
    if (d.toolsRun) {
      $('#modal')?.close();
      switch (d.toolsRun) {
        case 'palette': return openPalette();
        case 'preferences': return openPreferences();
        case 'show-tour': st().setPref('tourDismissed', false); S.tab = 'shortlist'; return render();
        case 'recents': return openRecents();
        case 'view-options': return openViewOptions();
        case 'history': return openHistory();
        case 'manage-views': return VP.search?.openViewManager();
        case 'search-help': return VP.search?.openSearchHelp();
        case 'triage': return VP.workflow?.openTriage();
        case 'muted': return VP.workflow?.openMutedManager();
        case 'simulator': return VP.analytics?.openSimulator();
        case 'export-hub': return VP.data?.openExportHub();
        case 'digest': return VP.data?.openDigest();
        case 'add-job': return VP.data?.openAddJobModal();
        case 'restore-diff': return VP.data?.openRestoreDiff();
        case 'scan-delta': return VP.data?.openScanDelta();
        case 'diagnostics': return VP.data?.openDiagnostics();
        case 'transfer': return VP.data?.openTransferModal();
      }
      return;
    }
    if (d.uxAct === 'undo') { runUndo(); if ($('#modal').open) openHistory(); return; }
    if (d.uxAct === 'redo') { runRedo(); if ($('#modal').open) openHistory(); return; }
    if (d.uxAct === 'clear-recents') { st().ext.recent = []; st().saveExt('recent'); openRecents(); return; }
    if (d.uxAct === 'dismiss-tour') { st().setPref('tourDismissed', true); render(); return; }
    if (d.uxAct === 'mark-visible-viewed') {
      filtered().slice(0, S.limit).forEach(({j}) => { st().ext.viewed[j.id] = Date.now(); });
      st().saveExt('viewed');
      render();
      toast('Marked visible roles as viewed.');
      return;
    }
    if (d.uxAct === 'clear-viewed') { st().ext.viewed = {}; st().saveExt('viewed'); render(); toast('Cleared viewed history.'); return; }
    if (d.uxAct === 'reset-cols') { st().setPref('cols', {...st().DEFAULT_COLS}); st().setPref('density', 'comfortable'); applyPrefsToDOM(); render(); openViewOptions(); return; }
    if (d.uxAct === 'reset-prefs') { st().ext.prefs = {...st().DEFAULT_PREFS, cols: {...st().DEFAULT_COLS}}; st().saveExt('prefs'); applyPrefsToDOM(); if (typeof window.VP_restartPoll === 'function') window.VP_restartPoll(st().DEFAULT_PREFS.pollMinutes); $('#modal').close(); render(); toast('Preferences reset.'); return; }
    if (d.setDensity) { st().setPref('density', d.setDensity); applyPrefsToDOM(); render(); openViewOptions(); return; }
    if (d.pageNav) {
      st().ext.page = Math.max(1, st().ext.page + (d.pageNav === 'next' ? 1 : -1));
      render();
      $('#roles')?.scrollIntoView({block: 'start'});
      return;
    }
  });

  document.addEventListener('submit', e => {
    if (e.target.id !== 'prefs-form') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = st().ext.prefs;
    p.startupTab = fd.get('startupTab') || 'shortlist';
    p.defaultWindow = +fd.get('defaultWindow');
    p.pollMinutes = +fd.get('pollMinutes');
    p.fontScale = fd.get('fontScale') || '100';
    p.timeFormat = fd.get('timeFormat') || 'ist24';
    p.highContrast = fd.get('highContrast') === 'on';
    p.showShortcutHints = fd.get('showShortcutHints') === 'on';
    st().saveExt('prefs');
    applyPrefsToDOM();
    if (typeof window.VP_restartPoll === 'function') window.VP_restartPoll(p.pollMinutes);
    $('#modal').close();
    render();
    toast('Preferences saved.');
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset?.colToggle) {
      const cols = {...st().ext.prefs.cols, [t.dataset.colToggle]: t.checked};
      st().setPref('cols', cols);
      render();
    } else if (t.id === 'page-size-sel') {
      const val = t.value === 'virtual' ? 'virtual' : +t.value;
      st().setPref('pageSize', val);
      st().ext.page = 1;
      if (typeof val === 'number') S.limit = val;
      render();
    }
  });

  window.addEventListener('scroll', () => {
    ensureBackTop();
    const b = $('#back-top');
    if (b) b.hidden = window.scrollY < 500;
    clearTimeout(_virtTimer);
    _virtTimer = setTimeout(updateVirtualWindow, 16);
  }, {passive: true});

  ensureMobileBar();

  window.VP.ux = {
    snapAll,
    pushUndo,
    runUndo,
    runRedo,
    openHistory,
    recordRecent,
    markViewed,
    renderPinnedStrip,
    openRecents,
    colOn,
    applyPrefsToDOM,
    openViewOptions,
    getPagedSlice,
    renderVirtualSpacers,
    renderPagination,
    openPalette,
    openToolsMenu,
    openPreferences,
    splitActive,
    renderSplitPreview,
    renderQuickStart,
    renderSmartEmpty,
    undoCount: () => _undoStack.length,
    redoCount: () => _redoStack.length,
  };
})();
