/* VP & Director Dashboard: what each tab shows. */
'use strict';

/* ---------------------------------------------------------------- shared pieces */
const scoreBox = (j, L) => `<span class="score ${bandCls(L.band)}" title="${esc(L.band || 'Filtered out')}">${L.total}<small>${L.band ? L.band.replace('Tier ', 'T') : 'OUT'}</small></span>`;
const freshTag = L => `<span class="tag ${L.fs.cls}" title="${esc(L.fs.why)}">${ico(L.fs.icon)}${esc(L.fs.label)}</span>`;
const newTag = L => L.new24 || L.isNew ? `<span class="tag new" title="${L.new24 ? 'First found by the scanner in the last 24 hours' : 'First seen since your last visit'}">New</span>` : '';
const repostTag = j => j.reposted ? `<span class="tag warn" data-testid="tag-repost" title="${esc(j.original_posted_at ? `First posted ${fmtIST(j.original_posted_at)} or earlier` : 'Listed again after it was first posted')}">Repost</span>` : '';
const cityTag = j => { const all = cityList(j); return `${esc(all[0] || '')}${all.length > 1 ? ` <span class="tag" data-testid="tag-cities" title="${esc(all.join(', '))}">+${all.length - 1}</span>` : ''}`; };
const fitTag = L => L.fit != null ? `<span class="tag ${L.fit >= 75 ? 'good' : ''}" title="How well this role matches the profile you saved">Fit ${L.fit}%</span>` : '';
const srcTags = j => j.platforms.map(p => `<span class="tag">${esc(pname(p))}</span>`).join('');
const levelTags = j => `<span class="tag info"${j.level_source === 'description' ? ' title="The title gives no grade; the description states it"' : ''}>${esc(j.level)}</span>${j.exp_years ? `<span class="tag">${esc(j.exp_years.text)}</span>` : ''}${j.work_mode ? `<span class="tag">${esc(j.work_mode)}</span>` : ''}`;
const hl = t => window.VP?.search ? VP.search.highlight(t) : esc(t);
const toolTags = (j, max = 99) => j.tools.slice(0, max).map(t => `<span class="tag good">${hl(t)}</span>`).join('') + (j.tools.length > max ? `<span class="tag" title="${esc(j.tools.slice(max).join(', '))}">+${j.tools.length - max}</span>` : '')
  + (j.penalized || []).map(l => `<span class="tag bad" title="Asks for ${esc(l)}, a coding language outside your list. Costs points.">−${esc(l)}</span>`).join('');
const markSel = (id, title) => `<select class="mark${markOf(id) ? ' on' : ''}" data-mark="${esc(id)}" data-testid="select-mark-${esc(id)}" aria-label="Tracking status for ${esc(title)}">${MARKS.map(([v, l]) => `<option value="${v}"${markOf(id) === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
const saveBtn = j => { const on = markOf(j.id) === 'saved'; return `<button class="btn ghost icon star${on ? ' on' : ''}" data-save="${esc(j.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove from saved' : 'Save'}: ${esc(j.title)}" title="${on ? 'Saved' : 'Save'}">${ico('star')}</button>`; };
const options = (list, value, all) => `<option value="">${all}</option>` + list.map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}"${value === v ? ' selected' : ''}>${esc(l)}</option>`; }).join('');
const stateTag = s => { const good = s === 'ok', warn = ['partial', 'manual', 'running', 'budget_exhausted', 'skipped_budget', 'interaction_required', 'not_run', 'not_collected'].includes(s); return `<span class="tag ${good ? 'good' : warn ? 'warn' : 'bad'}">${ico(good ? 'check' : 'alert')}${esc({ok: 'OK', budget_exhausted: 'ran out of time', skipped_budget: 'not reached', not_collected: 'not collected', manual: 'manual', blocked: 'refused'}[s] || String(s).replace(/_/g, ' '))}</span>`; };
const never = () => S.status.state === 'never_run';

/* ---------------------------------------------------------------- shortlist */
function roleRow({j, L}) {
  const cOn = k => !window.VP?.ux || VP.ux.colOn(k);
  const tierHtml = cOn('tier') && j.tier ? ` <span class="tag" title="${esc(S.cfg.tiers[j.tier])}">${esc(j.tier)}</span>` : '';
  const watchHtml = window.VP?.state?.isWatched(j.company) ? ` <span class="tag watched" title="Watched employer">${ico('star')}Watching</span>` : '';
  const metaHtml = cOn('tags') && window.VP?.workflow ? VP.workflow.renderRoleMetaBadges(j.id) : '';
  const toolsHtml = cOn('tools') ? toolTags(j, 6) : '';
  const viewedHtml = window.VP?.state?.isViewed(j.id) ? '<span class="viewed-dot" title="Viewed"></span>' : '';
  return `<tr class="rowlink${L.excluded ? ' dim' : ''}" tabindex="0" data-open="${esc(j.id)}" data-testid="row-role-${esc(j.id)}">
    <td class="job-selection"><input type="checkbox" data-select-job="${esc(j.id)}" data-testid="select-job-${esc(j.id)}" aria-label="Select ${esc(j.title)} at ${esc(j.company)}"></td>
    <td>${scoreBox(j, L)}</td>
    <td class="role"><div class="t">${viewedHtml}${hl(j.title)} ${j.custom ? '<span class="tag custom-job">Manual</span> ' : ''}${newTag(L)}${repostTag(j)}</div><div class="c">${hl(j.company)}${tierHtml}${watchHtml}${L.excluded ? ` <span class="tag bad">${esc(exLabel(L.excluded))}</span>` : ''}</div><div class="tags" style="margin-top:4px">${fitTag(L)}${metaHtml}${levelTags(j)}${toolsHtml}</div></td>
    ${cOn('fit') ? `<td class="num nowrap">${L.fit != null ? L.fit + '%' : '—'}</td>` : ''}
    ${cOn('exp') ? `<td class="muted nowrap">${esc(j.exp_years?.text || '—')}</td>` : ''}
    ${cOn('mode') ? `<td class="muted nowrap">${esc(j.work_mode || '—')}</td>` : ''}
    ${cOn('salary') ? `<td class="muted nowrap">${esc(j.salary || '—')}</td>` : ''}
    <td>${cityTag(j)}</td>
    <td class="nowrap">${esc(fmtAge(L.age, j.precision))}<div style="margin-top:4px">${freshTag(L)}</div></td>
    ${cOn('applicants') ? `<td class="muted">${esc(j.applicants_text || j.badge || '—')}</td>` : ''}
    ${cOn('platforms') ? `<td><div class="tags">${srcTags(j)}</div></td>` : ''}
    <td>${markSel(j.id, j.title)}</td>
    <td>${ext(applyUrl(j), 'Apply ' + ico('out'), 'btn sm', `link-apply-${esc(j.id)}`)}</td></tr>`;
}
function roleCard({j, L}) {
  const watchHtml = window.VP?.state?.isWatched(j.company) ? ` <span class="tag watched">${ico('star')}Watching</span>` : '';
  const metaHtml = window.VP?.workflow ? VP.workflow.renderRoleMetaBadges(j.id) : '';
  const viewedHtml = window.VP?.state?.isViewed(j.id) ? '<span class="viewed-dot" title="Viewed"></span>' : '';
  return `<li class="rcard${L.excluded ? ' dim' : ''}" data-card="${esc(j.id)}">
    <div class="rtop"><input type="checkbox" data-select-job="${esc(j.id)}" aria-label="Select ${esc(j.title)} at ${esc(j.company)}">${scoreBox(j, L)}
      <div class="rmain"><button class="t" data-open="${esc(j.id)}">${viewedHtml}${hl(j.title)}${j.custom ? ' <span class="tag custom-job">Manual</span>' : ''}</button><div class="m"><b>${hl(j.company)}</b>${watchHtml} · ${cityTag(j)}</div><div class="m">${esc(fmtAge(L.age, j.precision))}${j.applicants_text ? ' · ' + esc(j.applicants_text) : ''}</div></div></div>
    <div class="tags">${newTag(L)}${repostTag(j)}${L.excluded ? `<span class="tag bad">${esc(exLabel(L.excluded))}</span>` : ''}${freshTag(L)}${fitTag(L)}${metaHtml}${levelTags(j)}${toolTags(j, 6)}</div>
    <div class="rfoot">${markSel(j.id, j.title)}${ext(applyUrl(j), 'Apply ' + ico('out'), 'btn sm primary')}</div></li>`;
}

function viewShortlist() {
  const st = S.status, sc = S.cfg.scoring, w = sc.windows, f = S.f;
  if (never()) return `<section class="view"><div class="panel empty" data-testid="empty-never-run"><h3>No scan has run yet</h3><p>Scans run every three hours, or start one now. It usually takes one to three hours.</p><button class="btn primary" data-act="refresh" data-testid="button-first-scan">${ico('refresh')} Run first scan</button></div></section>`;
  const ok = openRoles(), li = st.sources?.linkedin || {}, po = st.sources?.portals || {}, ind = st.sources?.indeed || {};
  const in30 = ok.filter(x => x.L.age != null && x.L.age <= w.primary_hours), in72 = ok.filter(x => x.L.age != null && x.L.age <= w.secondary_hours);
  const band = n => sc.bands[n - 1];
  const kpis = [
    ['lead', in30.length, `Fresh roles, last ${w.primary_hours}h`, `${in72.length} within ${w.secondary_hours}h`, 'w=30'],
    ['', in30.filter(x => x.L.fs.k === 'verified').length, 'Verified fresh', '2+ platforms or under 12h', 'w=30&on=verified'],
    ['', in30.filter(x => x.L.band === 'Tier 1').length, 'Tier 1', `Score ${band(1).min}+`, 'w=30&tier=1'],
    ['', in30.filter(x => x.L.band === 'Tier 2').length, 'Tier 2', `Score ${band(2).range.replace('-', '–')}`, 'w=30&tier=2'],
    ['', new Set(in72.map(x => x.j.employer_id).filter(Boolean)).size, 'Target employers hiring', `of ${S.cfg.employers.length} tracked, ${w.secondary_hours}h`, 'w=72&on=target'],
    ['', `${li.ok ?? 0}/${li.queries ?? 0}`, 'LinkedIn queries answered', `${ind.ok ?? 0}/${ind.queries ?? 0} Indeed · ${po.ok ?? 0}/${po.configured ?? 0} portals`, 'coverage'],
  ];
  const keep = f.hideReposts ? '' : '&off=hideReposts';          // a tile opens the same roles it counted
  const notes = [], fresh = ok.filter(x => x.L.isNew).length, due = followDue().length;
  if (st.secondary_window_used) notes.push(`<div class="note" data-testid="note-secondary">${ico('info')}<span>Fewer than ${w.secondary_trigger_below} roles qualified in ${w.primary_hours}h, so the scan also searched the last ${w.secondary_hours}h.</span></div>`);
  if (li.state && li.state !== 'ok') notes.push(`<div class="note warn" data-testid="note-coverage">${ico('alert')}<span>LinkedIn answered ${li.ok ?? 0} of ${li.queries ?? 0} queries${li.aborted ? ' before rate limiting stopped the scan' : ''}. Missing queries are gaps, not zero vacancies. <a href="#coverage" data-goto="coverage">See coverage</a></span></div>`);
  if (due) notes.push(`<div class="note">${ico('clock')}<span>${plural(due, 'follow-up')} due today or earlier. <a href="#tracker" data-goto="tracker">Open tracker</a></span></div>`);
  if (fresh && !f.isNew) notes.push(`<div class="note">${ico('star')}<span>${plural(fresh, 'role')} new since your last visit ${esc(rel(S.since))}. <button class="linkish" data-view="w=0&on=isNew${esc(keep)}">Show them</button></span></div>`);
  if (window.VP?.state?.ext?.offlineSnapshot) notes.push(`<div class="note warn" data-testid="note-offline-snapshot">${ico('alert')}<span>Showing offline snapshot cached ${esc(rel(VP.state.ext.offlineSnapshot))}. <button type="button" class="linkish" data-act="reload">Retry live load</button></span></div>`);
  if (window.VP?.workflow) { const wn = VP.workflow.renderShortlistNotes(); if (wn) notes.push(wn); }
  const win = f.window || 1e9;
  const seen = new Set(), once = j => { const k = j.role_key || j.id; return !seen.has(k) && !!seen.add(k); };      // one place per role
  const top = ok.filter(x => x.L.age != null && x.L.age <= win && inCity(x.j, f.city)).sort((a, b) => !!a.j.reposted - !!b.j.reposted || b.L.total - a.L.total || a.L.age - b.L.age).filter(x => once(x.j)).slice(0, 10);
  const rows = filtered(), more = k => f[k] ? filtered({...f, [k]: false}).length - rows.length : 0, doneHidden = more('hideDone'), repostsHidden = more('hideReposts');
  const slice = window.VP?.ux ? VP.ux.getPagedSlice(rows) : {shown: rows.slice(0, S.limit), mode: 'inc', start: 0, end: Math.min(rows.length, S.limit), total: rows.length};
  const shown = slice.shown, extra = extraFilterCount();
  const cOn = k => !window.VP?.ux || VP.ux.colOn(k);
  const colCount = 7 + ['fit', 'exp', 'mode', 'salary', 'applicants', 'platforms'].filter(cOn).length;
  const virt = window.VP?.ux ? VP.ux.renderVirtualSpacers(slice, colCount) : {top: '', bottom: ''};
  const uniq = pick => [...new Set(S.jobs.flatMap(pick))].filter(Boolean).sort();
  const cities = uniq(cityGroups), plats = uniq(j => j.platforms);
  const sortBtn = (k, label) => `<button data-sort="${k}" data-testid="sort-${k}">${label}${S.sort.key === k ? (S.sort.dir < 0 ? ' ↓' : ' ↑') : ''}</button>`;
  const check = (k, label, tid) => `<label class="check"><input type="checkbox" data-t="${k}" data-testid="toggle-${tid}"${f[k] ? ' checked' : ''}>${label}</label>`;
  const splitOn = !!window.VP?.ux?.splitActive();
  const listHtml = !rows.length ? ''
    : layoutNow() === 'cards' ? `<div class="filters"><span class="sub">Sort by</span><select id="sort-cards" aria-label="Sort by">${[['posted', 'Newest'], ['score', 'Score'], ['applicants', 'Fewest applicants'], ['tools', 'Most tools'], ...(S.profile ? [['fit', 'My fit']] : [])].map(([k, l]) => `<option value="${k}"${S.sort.key === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div><ul class="rcards" data-testid="cards-roles">${shown.map(roleCard).join('')}</ul>`
    : `<div class="tablewrap"><table data-testid="table-roles"><thead><tr><th><span class="sr">Select jobs</span></th><th>${sortBtn('score', 'Score')}</th><th>Role${S.profile ? ` · ${sortBtn('fit', 'Fit')}` : ''}</th>${cOn('fit') ? `<th>${sortBtn('fit', 'Fit')}</th>` : ''}${cOn('exp') ? '<th>Exp</th>' : ''}${cOn('mode') ? '<th>Mode</th>' : ''}${cOn('salary') ? '<th>Salary</th>' : ''}<th>Location</th><th>${sortBtn('posted', 'Posted')}</th>${cOn('applicants') ? `<th>${sortBtn('applicants', 'Applicants')}</th>` : ''}${cOn('platforms') ? '<th>Found on</th>' : ''}<th>Track</th><th><span class="sr">Apply</span></th></tr></thead><tbody>${virt.top}${shown.map(roleRow).join('')}${virt.bottom}</tbody></table></div>`;
  const pagerHtml = window.VP?.ux ? VP.ux.renderPagination(rows, slice) : (rows.length > shown.length ? `<div class="more"><button class="btn" data-act="more" data-testid="button-more">Show ${Math.min(50, rows.length - shown.length)} more</button></div>` : '');
  const resultsHtml = !rows.length
    ? (window.VP?.ux ? VP.ux.renderSmartEmpty() : `<div class="panel empty" data-testid="empty-roles"><h3>No roles match these filters</h3><p>Try a wider window or clear a filter.</p><button class="btn" data-act="clear" data-testid="button-clear">Clear filters</button></div>`)
    : splitOn
      ? `<div class="split-shell"><div>${listHtml}${pagerHtml}</div>${VP.ux.renderSplitPreview(rows)}</div>`
      : `${listHtml}${pagerHtml}`;
  return `<section class="view">
  <div class="kpis">${kpis.map(([c, v, l, d, go], i) => `<button class="kpi ${c}" ${go === 'coverage' ? 'data-goto="coverage"' : `data-view="${esc(go + keep)}"`} data-testid="kpi-${i}"><span class="v">${esc(v)}</span><span class="l">${esc(l)}</span><span class="d">${esc(d)}</span></button>`).join('')}</div>
  ${notes.join('')}
  ${window.VP?.ux ? VP.ux.renderQuickStart() : ''}
  <div class="head"><h2 class="h2">Top ${top.length || 10} to apply</h2><div class="links"><span class="sub">${f.window ? `Last ${f.window >= 168 ? '7 days' : f.window + 'h'}` : 'All dates'}${f.city ? ` in ${esc(f.city)}` : ''}, ranked by score then freshness${S.profile ? '' : ' · <button class="linkish" data-act="profile">Set your profile to see your fit</button>'}</span>${window.VP?.data ? `<button type="button" class="btn sm ghost" data-act="open-digest" data-testid="button-digest">${ico('spark')} Briefing</button>` : ''}</div></div>
  ${top.length ? `<ol class="top10">${top.map(({j, L}, i) => `<li class="pick" data-testid="pick-${i + 1}">
      <span class="rank">${i + 1}</span>
      <div><button class="t" data-open="${esc(j.id)}" data-testid="button-open-pick-${i + 1}">${esc(j.title)}</button><div class="m"><b>${esc(j.company)}</b> · ${cityTag(j)} · ${esc(fmtAge(L.age, j.precision))}${j.applicants_text ? ' · ' + esc(j.applicants_text) : ''}</div><div class="tags" style="margin-top:6px">${newTag(L)}${repostTag(j)}${freshTag(L)}${j.tier ? `<span class="tag" title="${esc(S.cfg.tiers[j.tier])}">${esc(j.tier)}</span>` : ''}${fitTag(L)}${levelTags(j)}${toolTags(j, 5)}</div></div>
      <div class="side">${scoreBox(j, L)}<span class="acts">${saveBtn(j)}<button class="btn sm" data-skip="${esc(j.id)}" data-testid="button-skip-pick-${i + 1}" aria-label="Skip ${esc(j.title)} at ${esc(j.company)}" title="Hide this role, now and in later scans">Skip</button>${ext(applyUrl(j), 'Apply ' + ico('out'), 'btn sm primary', `link-apply-pick-${i + 1}`)}</span></div></li>`).join('')}</ol>`
    : `<div class="panel empty" data-testid="empty-top"><h3>No role left to apply to in this window</h3><p>Widen the window, or check coverage before treating this as a quiet day.</p></div>`}
  <div class="head" id="roles"><h2 class="h2">All roles</h2><div class="links"><span class="sub"><span data-testid="text-count">${rows.length} shown</span>${doneHidden ? `<span data-testid="text-hidden-done"> · ${doneHidden} skipped or applied hidden</span>` : ''}${repostsHidden ? `<span data-testid="text-hidden-reposts"> · ${plural(repostsHidden, 'repost')} hidden</span>` : ''}</span>
    <div class="seg small" role="group" aria-label="Layout">${[['table', 'Table'], ['cards', 'Cards']].map(([v, l]) => `<button data-layout="${v}" aria-pressed="${layoutNow() === v}">${l}</button>`).join('')}</div>
    ${window.VP?.ux ? `<button class="btn sm hide-sm${splitOn ? ' primary' : ''}" data-act="toggle-split" data-testid="button-split-pane" aria-pressed="${splitOn}" title="Desktop split-pane preview">${ico('columns')} Split</button>` : ''}
    <button class="btn sm" data-act="triage" data-testid="button-triage" title="Keyboard-first rapid review">${ico('zap')} Triage</button>
    <button class="btn sm" data-act="view-options" data-testid="button-view-options" title="Columns & density">${ico('columns')} View</button>
    ${window.VP?.data ? `<button class="btn sm" data-act="add-job" data-testid="button-add-job" title="Add external role">${ico('plus')} Add role</button><button class="btn sm" data-act="export-hub" data-testid="button-export-hub" title="Multi-format Export Hub">${ico('down')} Export</button>` : ''}
    <button class="btn sm" data-act="csv" data-testid="button-csv">${ico('down')} CSV</button></div></div>
  <div class="filters" role="group" aria-label="Filters">
    <div class="seg" role="group" aria-label="Posting window">${[[30, '30h'], [72, '72h'], [168, '7d'], [0, 'All']].map(([v, l]) => `<button aria-pressed="${f.window === v}" data-window="${v}" data-testid="filter-window-${v}">${l}</button>`).join('')}</div>
    <div class="chips" role="group" aria-label="Tier">${sc.bands.map(b => `<button class="chip" aria-pressed="${f.bands.has(b.label)}" data-band="${esc(b.label)}" data-testid="filter-${b.label.replace(' ', '').toLowerCase()}" title="${esc(b.meaning)}">${esc(b.label)}</button>`).join('')}</div>
    <select data-f="category" data-testid="filter-category" aria-label="Employer category">${options(Object.entries(S.cfg.categories).map(([k, v]) => [k, `${k} · ${v}`]), f.category, 'All categories')}</select>
    <select data-f="city" data-testid="filter-city" aria-label="City">${options(cities, f.city, 'All cities')}</select>
    <select data-f="platform" data-testid="filter-platform" aria-label="Platform">${options(plats.map(p => [p, pname(p)]), f.platform, 'All platforms')}</select>
    <div class="grow search-wrap"><label class="sr" for="q">Search roles</label><input type="search" id="q" data-testid="input-search" placeholder="Search title, company, skill, or field:value" value="${esc(f.q)}"><button type="button" class="search-help-btn" data-act="search-help" data-testid="button-search-help" aria-label="Search syntax help" title="Search syntax help">${ico('help')}</button></div>
    ${check('target', 'Target employers', 'target')}${check('verified', 'Verified fresh', 'verified')}${check('onlyNew', 'New in 24h', 'only-new')}${check('isNew', 'New since last visit', 'new')}${check('hideReposts', 'Hide reposts', 'hide-reposts')}${check('hideDone', 'Hide applied and skipped', 'hide-done')}${check('excluded', 'Show filtered-out', 'excluded')}
    <button class="btn sm" data-act="more-filters" aria-expanded="${S.moreFilters}" data-testid="button-more-filters">More filters${extra ? ` (${extra})` : ''}</button>
    <button class="btn sm ghost" data-act="clear" data-testid="button-clear-filters">Clear filters</button>
  </div>
  ${S.moreFilters ? `<div class="panel pad morebox" data-testid="more-filters">
    <div><h3 class="h3">Must name these tools</h3><div class="chips">${S.cfg.tools.map(t => `<button class="chip" aria-pressed="${f.tools.has(t)}" data-tool="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
    <div class="filters">
      <select data-f="level" aria-label="Level">${options(S.cfg.levels, f.level, 'All levels')}</select>
      <select data-f="func" aria-label="Function">${options(Object.keys(sc.function), f.func, 'All functions')}</select>
      <select data-f="mode" aria-label="Work mode">${options(['Hybrid', 'Remote', 'Not stated'], f.mode, 'Any work mode')}</select>
      <select data-f="years" aria-label="Your experience">${options([6, 8, 10, 12, 15, 18, 20].map(n => [String(n), `I have ${n} years`]), f.years, 'Any experience')}</select>
      ${f.company ? `<span class="chip on">${esc(f.company)} <button data-clear="company" aria-label="Remove employer filter">${ico('x')}</button></span>` : ''}
    </div>
    <div><h3 class="h3">Saved views</h3><div class="chips">${S.views.map((v, i) => `<span class="chip on"><button data-view="${esc(v.q)}">${esc(v.name)}</button> <button data-del-view="${i}" aria-label="Delete view ${esc(v.name)}">${ico('x')}</button></span>`).join('') || '<span class="sub">None yet. Set the filters you like, then save them.</span>'}
      <button class="btn sm" data-act="save-view">Save this view</button><button class="btn sm" data-act="manage-views" data-testid="button-manage-views">Manage views</button><button class="btn sm" data-act="copy-view">${ico('link')} Copy link</button></div></div>
    ${window.VP?.search ? VP.search.renderMoreBoxExtras() : ''}</div>` : ''}
  ${window.VP?.ux ? VP.ux.renderPinnedStrip() : ''}
  ${window.VP?.search ? VP.search.renderActivePills() : ''}
  <div class="bulk-actions" role="group" aria-label="Bulk job tracking">
    <label class="check"><input type="checkbox" id="select-all-jobs" data-testid="select-all-jobs">Select all matching jobs</label>
    <span id="selection-count" class="sub" role="status" aria-live="polite"></span>
    <button class="btn sm" data-bulk-mark="applied" data-testid="bulk-applied" disabled>Mark Applied</button>
    <button class="btn sm" data-bulk-mark="skip" data-testid="bulk-skip" disabled>Mark Skip</button>
    <button class="btn sm" data-bulk-mark="saved" data-testid="bulk-saved" disabled>Mark Saved</button>
    <button class="btn sm" data-bulk-mark="" data-testid="bulk-new" disabled>Reset to New</button>
    <button class="btn sm" data-act="bulk-tag" data-testid="bulk-tag" disabled>${ico('tag')} Tag / Priority</button>
    <button class="btn sm" data-act="compare" data-testid="button-compare" disabled>Compare</button>
    <button class="btn sm ghost" data-act="clear-selection" disabled>Clear selection</button>
    <span class="sub bulk-scope">Select all includes matching jobs behind “Show more”, not jobs outside your filters.</span>
  </div>
  ${resultsHtml}
  </section>`;
}

/* ---------------------------------------------------------------- one role */
function trackerFields(id) {
  const t = S.track[id] || {}, title = S.jobs.find(j => j.id === id)?.title || t.snap?.title || 'role', company = S.jobs.find(j => j.id === id)?.company || t.snap?.company || '';
  const day = (t.follow || '').replace(/-/g, ''), next = day && new Date(Date.parse(t.follow) + DAY).toISOString().slice(0, 10).replace(/-/g, '');
  return `<div class="panel pad track"><h3 class="h3">My tracking</h3>
    <div class="row">${markSel(id, title)}<label class="sub">Follow up on <input type="date" data-follow="${esc(id)}" value="${esc(t.follow || '')}"></label>${day ? ext('https://calendar.google.com/calendar/render?' + new URLSearchParams({action: 'TEMPLATE', text: `Follow up: ${title}, ${company}`, dates: `${day}/${next}`}), 'Add to calendar', 'btn sm') : ''}${day && window.VP?.data ? `<button type="button" class="btn sm" data-export-ics="${esc(id)}">${ico('calendar')} .ics</button>` : ''}</div>
    <label class="sr" for="note">Notes</label><textarea id="note" data-note="${esc(id)}" rows="3" placeholder="Notes: recruiter, referral, salary discussed…">${esc(t.note || '')}</textarea>
    ${t.log?.length ? `<p class="sub">${t.log.map(([s, at]) => `${esc(markName(s))} ${esc(rel(at))}`).join(' → ')}</p>` : ''}</div>`;
}
function drawerHtml(id) {
  const j = S.jobs.find(x => x.id === id);
  const close = `<button class="btn ghost icon x" data-act="close-drawer" data-testid="button-close-drawer" aria-label="Close">${ico('x')}</button>`;
  if (!j) {                                             // tracked earlier, no longer in the published results
    const s = S.track[id]?.snap; if (!s) return '';
    return `<div class="in" data-testid="drawer-role"><div class="dhead"><div><h2>${esc(s.title)}</h2><div class="sub">${esc(s.company)} · ${esc(s.city)}</div></div>${close}</div>
      <div class="note warn">${ico('info')}<span>This listing is no longer in the scan results, so it may have closed. This is the copy kept when you tracked it.</span></div>
      <div class="links">${ext(s.url, 'Open listing ' + ico('out'), 'btn primary')}</div><div class="tags">${(s.tools || []).map(t => `<span class="tag good">${esc(t)}</span>`).join('')}</div>${trackerFields(id)}</div>`;
  }
  const L = live(j), w = S.cfg.scoring.weights, s = j.score, e = j.employer_id && emp(j.employer_id), fit = fitParts(j);
  const parts = [['Tools', s.tools, w.tools, j.tools.join(', ') || 'None named'], ['Function', s.function, w.function, j.function], ['Seniority', s.seniority, w.seniority, j.level + (j.level_source === 'description' ? ', stated in the description' : '')], ['Employer', s.employer, w.employer, e ? `${S.cfg.categories[e.category]} · ${S.cfg.tiers[e.tier]}` : 'Outside the target list'],
    ['Location', s.location, w.location, cityList(j).join(', ')], ['Freshness', L.fresh, w.freshness, `${fmtAge(L.age, j.precision)}${j.applicants_text ? ', ' + j.applicants_text : ''}`]];
  const bars = list => `<div class="bars" style="margin-top:12px">${list.map(([n, v, m, note]) => `<span>${n}</span><div><div class="bar"><i style="width:${Math.round(100 * v / m)}%"></i></div>${note ? `<div class="sub" style="font-size:12px;margin-top:2px">${esc(note)}</div>` : ''}</div><span class="nowrap"><b>${Math.round(v)}</b> / ${m}</span>`).join('')}</div>`;
  const similar = base().filter(x => x.j.id !== j.id && !x.L.excluded && !DONE.has(markOf(x.j.id))).map(x => ({...x, n: x.j.tools.filter(t => j.tools.includes(t)).length * 2 + (x.j.function === j.function ? 3 : 0) + (x.j.company === j.company ? 2 : 0) + (x.j.city === j.city ? 1 : 0)})).sort((a, b) => b.n - a.n || b.L.total - a.L.total).slice(0, 4);
  const ids = filtered().map(x => x.j.id), at = ids.indexOf(id), step = (n, name, icon) => at >= 0 && ids[at + n] ? `<button class="btn ghost icon" data-open="${esc(ids[at + n])}" aria-label="${name} role">${ico(icon)}</button>` : '';
  const dTab = window.VP?.state?.ext?.drawerTab || 'overview';
  const overviewHtml = `
    ${L.excluded ? `<div class="note warn">${ico('alert')}<span><b>${esc(exLabel(L.excluded))}.</b> ${esc((S.cfg.scoring.exclusions.find(x => x.id === L.excluded) || {}).detail || '')}</span></div>` : ''}
    ${j.evidence?.length ? `<div><h3 class="h3">Where the tools are named</h3>${j.evidence.map(q => `<p class="quote">${q.tools.map(t => `<span class="tag good">${hl(t)}</span> `).join('')}${hl(q.text)}</p>`).join('')}</div>` : ''}
    ${trackerFields(id)}
    ${window.VP?.workflow ? VP.workflow.renderMetaControls(id) : ''}
    <div><h3 class="h3">Score ${L.total} of 100</h3>${bars(parts)}${s.penalty ? `<p class="sub" style="margin-top:8px">Coding languages outside your list (${esc(j.penalized.join(', '))}): <b>−${s.penalty}</b> points.</p>` : ''}</div>
    ${fit.length ? `<div><h3 class="h3">My fit ${L.fit}%</h3>${bars(fit.map(([n, weight, share, note]) => [n, weight * share, weight, note]))}</div>` : ''}
    <div><h3 class="h3">Freshness evidence</h3><dl class="kv" style="margin-top:12px">
      <dt>Status</dt><dd>${freshTag(L)} <span class="sub">${esc(L.fs.why)}</span></dd>
      <dt>Posted</dt><dd>${j.posted_at ? `${esc(fmtIST(j.posted_at))} <span class="sub">(${j.precision === 'hour' ? 'to the hour' : j.precision === 'day' ? 'day-level estimate' : 'coarse estimate'}, from ${esc(pname(j.posted_source))}: “${esc(j.posted_text || '')}”)</span>` : 'Unknown'}</dd>
      <dt>First seen</dt><dd>${esc(fmtIST(j.first_seen))} by this scanner${j.in_latest_scan ? '' : ` · last listed ${esc(rel(j.last_seen))}`}</dd>
      ${j.reposted ? `<dt>Repost</dt><dd>This role was listed again. Earliest date found: ${esc(fmtIST(j.original_posted_at))}.</dd>` : ''}
      ${cityList(j).length > 1 ? `<dt>Cities</dt><dd data-testid="drawer-cities">${esc(cityList(j).join(', '))}<br><span class="sub">${(j.locations || []).map(esc).join(' · ')}</span></dd>` : ''}
      <dt>Sources</dt><dd>${j.sources.map(x => `${esc(pname(x.platform))} “${esc(x.posted_text || '—')}” <span class="sub">${esc(viaText(x.via))}</span>`).join('<br>')}</dd>
      ${j.seniority_level && j.seniority_level !== 'Not Applicable' ? `<dt>LinkedIn level</dt><dd>${esc(j.seniority_level)}${j.employment_type ? ' · ' + esc(j.employment_type) : ''}</dd>` : ''}
    </dl></div>
    <div><h3 class="h3">Research</h3><div class="links" style="margin-top:12px">${ext('https://www.linkedin.com/search/results/people/?' + new URLSearchParams({keywords: `${j.company} recruiter India`}), 'Recruiters', 'btn sm')}${ext(google(`${j.company} India employee reviews AmbitionBox Glassdoor`), 'Reviews', 'btn sm')}${ext(google(`${j.company} ${j.level} salary India`), 'Pay', 'btn sm')}${ext(google(`${j.company} India news`), 'News', 'btn sm')}${e ? ext(e.careers_url, 'Careers page', 'btn sm') : ''}</div></div>
    ${similar.length ? `<div><h3 class="h3">Similar roles</h3>${similar.map(x => `<button class="simrow" data-open="${esc(x.j.id)}">${scoreBox(x.j, x.L)}<span><b>${esc(x.j.title)}</b><br><span class="sub">${esc(x.j.company)} · ${esc(x.j.city)} · ${esc(fmtAge(x.L.age, x.j.precision))}</span></span></button>`).join('')}</div>` : ''}
    ${j.excerpt ? `<div><h3 class="h3">Description excerpt</h3><p class="excerpt" style="margin-top:12px">${hl(j.excerpt)}${j.desc_chars > j.excerpt.length ? '…' : ''}</p></div>` : ''}`;
  const tabBody = !window.VP?.workflow || dTab === 'overview' ? overviewHtml
    : dTab === 'prep' ? VP.workflow.renderPrepTab(j)
    : dTab === 'outreach' ? VP.workflow.renderOutreachTab(j)
    : VP.workflow.renderScoreLabTab(j);
  return `<div class="in" data-testid="drawer-role">
    <div class="dhead">${scoreBox(j, L)}<div><h2>${esc(j.title)}</h2><div class="sub">${esc(j.company)}${j.company_raw ? ` (${esc(j.company_raw)})` : ''} · ${esc(cityList(j).length > 1 ? cityList(j).join(', ') : j.location || j.city)}</div></div><span class="x nowrap">${step(-1, 'Previous', 'prev')}${step(1, 'Next', 'next')}${close}</span></div>
    <div class="tags">${j.custom ? '<span class="tag custom-job">Manual</span>' : ''}${newTag(L)}${repostTag(j)}${freshTag(L)}${fitTag(L)}${levelTags(j)}${j.salary ? `<span class="tag">${esc(j.salary)}</span>` : ''}${window.VP?.workflow ? VP.workflow.renderRoleMetaBadges(id) : ''}</div>
    <div class="links">${ext(applyUrl(j), 'Apply ' + ico('out'), 'btn primary', 'link-apply-drawer')}${j.sources.map(x => ext(x.url, esc(pname(x.platform)) + ' listing ' + ico('out'), 'btn')).join('')}<button class="btn" data-copy-job="${esc(j.id)}">${ico('link')} Copy</button><button type="button" class="btn sm" onclick="window.print()" data-testid="button-print-role">${ico('printer')} Print</button>${window.VP?.workflow ? `<button class="btn sm${VP.state.isWatched(j.company) ? ' primary' : ''}" data-watch-company="${esc(j.company)}" data-testid="button-watch-company">${ico('star')} ${VP.state.isWatched(j.company) ? 'Watching' : 'Watch'}</button><button class="btn sm${VP.state.isMuted(j.company) ? ' primary' : ''}" data-mute-company="${esc(j.company)}" data-testid="button-mute-company">${ico('eyeOff')} ${VP.state.isMuted(j.company) ? 'Muted' : 'Mute'}</button>` : ''}${e && window.VP?.analytics ? `<button class="btn sm" data-open-emp="${esc(e.id)}" data-testid="button-company-intel">${ico('building')} Company intel</button>` : ''}${j.custom && window.VP?.data ? `<button class="btn sm" data-edit-custom-job="${esc(j.id)}">${ico('edit')} Edit</button>` : ''}</div>
    ${window.VP?.workflow ? VP.workflow.renderDrawerTabs(id) : ''}
    ${tabBody}
  </div>`;
}

/* ---------------------------------------------------------------- tracker */
function viewTracker() {
  const items = Object.entries(S.track).map(([id, t]) => ({id, ...t, job: S.jobs.find(j => j.id === id)})), of = s => items.filter(t => t.s === s);
  const count = s => items.filter(t => (t.log || []).some(l => l[0] === s) || t.s === s).length, applied = count('applied'), talks = count('interview'), due = followDue();
  const stat = (v, l, d) => `<div class="kpi"><span class="v">${v}</span><span class="l">${l}</span><span class="d">${d}</span></div>`;
  const wf = window.VP?.workflow;
  const tv = window.VP?.state?.ext?.trackerView || 'board';
  const filteredItems = wf ? wf.filterTrackerItems(items) : items.filter(t => t.s && t.s !== 'skip');
  const fOf = s => filteredItems.filter(t => t.s === s);
  const card = t => { const x = t.job || t.snap || {}; return `<li class="tcard" draggable="true" data-drag="${esc(t.id)}"><button class="t" data-open="${esc(t.id)}">${esc(x.title || 'Untitled')}</button><div class="m"><b>${esc(x.company || '')}</b> · ${esc(x.city || '')}</div>
    <div class="tags">${t.at ? `<span class="tag">${esc(markName(t.s))} ${esc(rel(t.at))}</span>` : ''}${t.follow ? `<span class="tag ${t.follow <= today() ? 'warn' : ''}">Follow up ${esc(t.follow.slice(8) + '/' + t.follow.slice(5, 7))}</span>` : ''}${wf ? wf.renderTrackerCardMeta(t) : ''}${t.job && !t.job.closed ? '' : '<span class="tag" title="Not in the current scan results">Not in latest results</span>'}</div>
    ${t.note ? `<p class="sub clamp">${esc(t.note)}</p>` : ''}<div class="rfoot">${markSel(t.id, x.title || '')}${ext(t.job ? applyUrl(t.job) : x.url, 'Open ' + ico('out'), 'btn sm')}</div></li>`; };
  const skipped = of('skip');
  const hasActive = items.some(t => t.s && t.s !== 'skip');
  const body = !hasActive
    ? `<div class="panel empty"><h3>Nothing tracked yet</h3><p>Press the star on a role, or set its Track menu, and it appears here.</p><button class="btn primary" data-goto="shortlist">Go to shortlist</button></div>`
    : tv === 'table' && wf ? wf.renderTrackerTable(filteredItems)
    : tv === 'agenda' && wf ? wf.renderTrackerAgenda(filteredItems)
    : `<div class="board">${STAGES.map(([k, l]) => `<div class="col" data-drop="${k}"><h3 class="h3">${l} <span class="n">${fOf(k).length}</span></h3><ul>${fOf(k).sort((a, b) => (a.follow || '9') < (b.follow || '9') ? -1 : 1).map(card).join('') || '<li class="sub drophint">Drag a role here</li>'}</ul></div>`).join('')}</div>`;
  return `<section class="view">
    <div class="head"><h2 class="h2">Application tracker</h2><div class="links">${wf ? `<button class="btn sm" data-act="comp-compare">${ico('sliders')} Offers / CTC</button>` : ''}${window.VP?.data ? `<button class="btn sm" data-export-ics="ALL" data-testid="button-export-ics">${ico('calendar')} .ics</button><button class="btn sm" data-act="restore-diff" data-testid="button-restore-diff">Smart restore</button>` : ''}<button class="btn sm" data-act="backup">${ico('down')} Back up</button><button class="btn sm" data-act="restore">${ico('up')} Restore</button><input type="file" id="restore-file" accept="application/json,.json" hidden></div></div>
    <div class="kpis five">${stat(of('saved').length, 'Saved', 'Waiting for you to apply')}${stat(applied, 'Applied', 'Ever marked applied')}${stat(talks, 'Interviews', applied ? `${Math.round(100 * talks / applied)}% of applications` : 'None yet')}${stat(count('offer'), 'Offers', 'Ever marked offer')}${stat(due.length, 'Follow-ups due', 'Today or earlier')}</div>
    ${wf ? wf.renderGoalsBar() : ''}
    ${hasActive && wf ? wf.renderTrackerFilterBar() : ''}
    <div class="note">${ico('info')}<span>Tracking is kept in this browser only${store.persistent ? '' : ' and resets when this page closes'}. Use Back up to move it to another device.</span></div>
    ${body}
    ${hasActive && window.VP?.analytics ? VP.analytics.renderTrackerFunnel(items) : ''}
    ${wf ? wf.renderSnoozedTrackerSection() : ''}
    ${skipped.length ? `<details class="fold"><summary>Skipped <span>${plural(skipped.length, 'role')}</span></summary><div class="tablewrap"><table><tbody>${skipped.map(t => { const x = t.job || t.snap || {}; return `<tr><td><b>${esc(x.title || '')}</b><div class="sub">${esc(x.company || '')} · ${esc(x.city || '')}</div></td><td>${markSel(t.id, x.title || '')}</td></tr>`; }).join('')}</tbody></table></div></details>` : ''}
  </section>`;
}

/* ---------------------------------------------------------------- insights */
function chart(title, note, rows, {jump = null, columns = false, unit = 'roles'} = {}) {
  const max = Math.max(1, ...rows.map(r => r[1])), total = rows.length;
  const attrs = (l, v, extra) => `data-tip="${esc(`${l}: ${v} ${v === 1 ? unit.replace(/s$/, '') : unit}${extra ? ' · ' + extra : ''}`)}"`;
  let body;
  if (!total || !rows.some(r => r[1])) body = '<p class="sub">Nothing in this window.</p>';
  else if (S.ins.table) body = `<table class="mini"><tbody>${rows.map(([l, v, , extra]) => `<tr><td>${esc(l)}</td><td class="num"><b>${v}</b></td><td class="sub num">${esc(extra || '')}</td></tr>`).join('')}</tbody></table>`;
  else if (columns) body = `<div class="cols" style="--n:${total}">${rows.map(([l, v, , extra]) => `<div class="colbar" tabindex="0" ${attrs(l, v, extra)}><span class="cv">${v || ''}</span><i style="height:${v ? Math.max(3, Math.round(160 * v / max)) : 0}px"></i><span class="cl">${esc(l)}</span></div>`).join('')}</div>`;
  else body = `<div class="hbars">${rows.map(([l, v, key, extra]) => { const inner = `<span class="hl">${esc(l)}</span><span class="ht"><i style="width:${v ? Math.max(1, 100 * v / max) : 0}%"></i><b>${v}</b></span>`; return jump ? `<button class="hbar" data-view="${esc(`w=${S.ins.window}&${jump}=${encodeURIComponent(key ?? l)}`)}" ${attrs(l, v, extra)}>${inner}</button>` : `<div class="hbar" tabindex="0" ${attrs(l, v, extra)}>${inner}</div>`; }).join('')}</div>`;
  return `<figure class="panel pad chart"><figcaption><h3>${esc(title)}</h3><p class="sub">${esc(note)}</p></figcaption>${body}</figure>`;
}
function viewInsights() {
  if (never()) return '<section class="view"><div class="panel empty"><h3>No scan has run yet</h3><p>Charts appear after the first scan.</p></div></section>';
  const win = S.ins.window, all = base().filter(x => !x.L.excluded), rows = all.filter(x => !win || (x.L.age != null && x.L.age <= win)), n = rows.length, pct = v => n ? `${Math.round(100 * v / n)}%` : '';
  const tally = pick => { const m = new Map(); rows.forEach(x => [].concat(pick(x.j)).forEach(k => k && m.set(k, (m.get(k) || 0) + 1))); return [...m].sort((a, b) => b[1] - a[1]); };
  const bars = (list, top = 10) => list.slice(0, top).map(([k, v]) => [k, v, k, pct(v) + ' of roles']);
  const tools = tally(j => j.tools), years = rows.map(x => x.j.exp_years?.min).filter(Boolean).sort((a, b) => a - b), flex = rows.filter(x => x.j.work_mode).length;
  const buckets = [['Under 8', 0, 7], ['8–9', 8, 9], ['10–11', 10, 11], ['12–14', 12, 14], ['15+', 15, 99]].map(([l, a, b]) => [l, years.filter(y => y >= a && y <= b).length]);
  const days = [...Array(7)].map((_, i) => { const d = new Date(Date.now() + 5.5 * HOUR - (6 - i) * DAY).toISOString().slice(0, 10); return [new Date(d).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', timeZone: 'UTC'}), all.filter(x => x.j.posted_at && new Date(Date.parse(x.j.posted_at) + 5.5 * HOUR).toISOString().slice(0, 10) === d).length]; });
  const hist = (S.status.history || []).slice(-12).map(h => { const t = IST.format(new Date(h.started)); return [t.split(', ')[1] || t, h.qualified_primary, null, fmtIST(h.started)]; });
  const stat = (v, l, d) => `<div class="kpi"><span class="v">${esc(v)}</span><span class="l">${esc(l)}</span><span class="d">${esc(d)}</span></div>`;
  return `<section class="view">
    <div class="head"><h2 class="h2">What the market is asking for</h2><div class="links"><div class="seg small" role="group" aria-label="Window">${[[30, '30h'], [72, '72h'], [168, '7d'], [0, 'All']].map(([v, l]) => `<button aria-pressed="${win === v}" data-ins="${v}">${l}</button>`).join('')}</div><button class="btn sm" data-act="ins-table" aria-pressed="${S.ins.table}">${S.ins.table ? 'Show charts' : 'Show as tables'}</button></div></div>
    <div class="kpis five">${stat(n, 'Qualifying roles', win ? `Posted in the last ${win === 168 ? '7 days' : win + 'h'}` : 'All dates')}${stat(tools[0]?.[0] || '—', 'Most requested tool', tools[0] ? `${pct(tools[0][1])} of roles` : '')}${stat(years.length ? `${years[Math.floor(years.length / 2)]}+` : '—', 'Typical years asked', `Median of ${plural(years.length, 'role')} stating it`)}${stat(pct(flex) || '—', 'Hybrid or remote', 'Of roles, where stated')}${stat(new Set(rows.map(x => x.j.company)).size, 'Employers', 'With a qualifying role')}</div>
    <p class="sub">Select a bar to see those roles in the shortlist. Charts count every qualifying role; the shortlist leaves out reposts and roles you skipped or applied to.</p>
    <div class="charts">
      ${chart('Tools named', 'Roles naming each tool. A role can name several.', bars(tools, 12), {jump: 'tools'})}
      ${chart('Employers with the most roles', 'Qualifying roles by employer', bars(tally(j => j.company), 12), {jump: 'company'})}
      ${chart('Function', 'Read from the job title', bars(tally(j => j.function)), {jump: 'func'})}
      ${chart('City', 'A role open in several cities counts in each', bars(tally(cityGroups)), {jump: 'city'})}
      ${chart('Level', 'Grade in the title, or stated in the description', bars(tally(j => j.level)), {jump: 'level'})}
      ${chart('Where they were found', 'A role seen in several places counts in each', bars(tally(j => j.platforms)).map(([k, v, , e]) => [pname(k), v, k, e]), {jump: 'platform'})}
      ${chart('Years of experience asked', `${plural(n - years.length, 'role')} did not state a number`, buckets, {columns: true})}
      ${chart('Posted each day', 'Qualifying roles by posting day, last 7 days', days, {columns: true})}
      ${chart('Fresh roles at each scan', `Roles under ${S.cfg.scoring.windows.primary_hours}h old when each scan finished (time of scan, IST)`, hist, {columns: true})}
      ${window.VP?.analytics ? VP.analytics.renderInsightsExtras(rows, win) : ''}
    </div></section>`;
}

/* ---------------------------------------------------------------- employers */
function viewEmployers() {
  const w = S.cfg.scoring.windows, rows = openRoles().filter(x => x.L.age != null), sites = S.status.portals || {}, f = S.empF, q = f.q.trim().toLowerCase();
  const ex = window.VP?.state?.ext?.empExtra || {tier: '', portal: '', watchedOnly: false, hideMuted: false};
  const sort = window.VP?.state?.ext?.empSort || {key: 'category', dir: 1};
  const counts = {};
  rows.forEach(({j, L}) => { if (j.employer_id) { const c = counts[j.employer_id] ||= [0, 0]; if (L.age <= w.primary_hours) c[0]++; if (L.age <= w.secondary_hours) c[1]++; } });
  const portal = e => {
    if (!e.system) return `<span class="tag">LinkedIn and Indeed only</span><div class="sub" style="font-size:12px">${esc(e.feed_note || 'No public job feed found')}</div>`;
    const a = sites[e.id];
    if (!a) return `<span class="tag">${esc(pname(e.system))} · pending</span>`;
    const read = a.state === 'ok' || a.state === 'partial';
    return `<span class="tag ${a.state === 'ok' ? 'good' : 'warn'}" title="${esc(pname(e.system) + (a.error ? ': ' + a.error : ''))}">${ico(a.state === 'ok' ? 'check' : 'alert')}${read ? plural(a.returned, 'listing') + ' read' : a.state === 'blocked' ? 'Refused' : 'No answer'}</span>${read ? '' : `<div class="sub" style="font-size:12px">${a.last_read ? 'Last read ' + esc(rel(a.last_read)) : 'Not read yet'}; also searched on LinkedIn</div>`}`;
  };
  const matchEmp = e => {
    if (f.hiring && !counts[e.id]?.[1]) return false;
    if (f.feed && !e.system) return false;
    if (q && !`${e.name} ${S.cfg.tiers[e.tier]}`.toLowerCase().includes(q)) return false;
    if (ex.tier && e.tier !== ex.tier) return false;
    if (ex.watchedOnly && !window.VP?.state?.isWatched(e.name)) return false;
    if (ex.hideMuted && window.VP?.state?.isMuted(e.name)) return false;
    if (ex.portal === 'ok') { const a = sites[e.id]; if (!a || !['ok', 'partial'].includes(a.state)) return false; }
    if (ex.portal === 'gap') { const a = sites[e.id]; if (!e.system || (a && ['ok', 'partial'].includes(a.state))) return false; }
    if (ex.portal === 'none' && e.system) return false;
    return true;
  };
  const renderRow = e => {
    const [a, b] = counts[e.id] || [0, 0], num = (v, h) => never() ? '—' : v ? `<button class="linkish" data-view="${esc(`w=${h}&company=${encodeURIComponent(e.name)}`)}"><b>${v}</b></button>` : '<span class="muted">0</span>';
    const watched = window.VP?.state?.isWatched(e.name), muted = window.VP?.state?.isMuted(e.name);
    const pulse = window.VP?.analytics ? VP.analytics.employerPulse(e.id) : null;
    return `<tr data-testid="row-employer-${esc(e.id)}"${muted ? ' class="dim"' : ''}><td class="muted num">${e.n}</td>
      <td class="role"><div class="t" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">${window.VP?.analytics ? `<button type="button" class="linkish" data-open-emp="${esc(e.id)}" data-testid="open-emp-${esc(e.id)}">${esc(e.name)}</button>` : esc(e.name)}${pulse && pulse.k !== 'quiet' ? `<span class="tag ${pulse.cls}" style="font-size:10px">${pulse.label}</span>` : ''}${window.VP?.workflow ? `<button type="button" class="btn ghost icon star${watched ? ' on' : ''}" style="width:28px;height:28px;min-height:28px" data-watch-company="${esc(e.name)}" title="${watched ? 'Remove from Watchlist' : 'Watch employer'}" aria-label="${watched ? 'Unwatch' : 'Watch'} ${esc(e.name)}">${ico('star')}</button><button type="button" class="btn ghost icon" style="width:28px;height:28px;min-height:28px;opacity:${muted ? 1 : .55}" data-mute-company="${esc(e.name)}" title="${muted ? 'Unmute employer' : 'Mute employer'}" aria-label="${muted ? 'Unmute' : 'Mute'} ${esc(e.name)}">${ico('eyeOff')}</button>` : ''}</div><div class="c">${esc(e.focus)}</div></td><td><span class="tag" title="${esc(S.cfg.tiers[e.tier])}">${esc(e.tier)}</span></td>
      <td class="num">${num(a, w.primary_hours)}</td><td class="num">${num(b, w.secondary_hours)}</td><td>${portal(e)}<div class="sub" style="font-size:12px">LinkedIn ${e.searched_at ? 'searched ' + esc(rel(e.searched_at)) : 'not yet searched'}</div></td>
      <td><div class="links">${ext(liUrl(e.linkedin_keywords, 86400, '4,5,6', e.linkedin_ids), 'LinkedIn 24h', 'btn sm', `link-li-${esc(e.id)}`)}${ext(indeedUrl(`company:"${e.name}" title:(VP OR director OR "vice president")`, 3), 'Indeed 3d', 'btn sm')}${ext(nkUrl({k: `${e.query} vice president`}), 'Naukri today', 'btn sm', `link-nk-${esc(e.id)}`)}${ext(e.careers_url, 'Careers', 'btn sm')}</div></td></tr>`;
  };
  let body = '', total = 0;
  if (sort.key === 'category') {
    for (const [cat, name] of Object.entries(S.cfg.categories)) {
      if (f.category && f.category !== cat) continue;
      const list = S.cfg.employers.filter(e => e.category === cat && matchEmp(e));
      if (!list.length) continue;
      total += list.length;
      body += `<tr class="grouphead"><td colspan="7">${cat} · ${esc(name)}<span>${plural(list.length, 'employer')}</span></td></tr>` + list.map(renderRow).join('');
    }
  } else {
    const val = {name: e => e.name.toLowerCase(), tier: e => e.tier, h30: e => counts[e.id]?.[0] || 0, h72: e => counts[e.id]?.[1] || 0}[sort.key] || (e => e.n);
    const list = S.cfg.employers.filter(e => (!f.category || e.category === f.category) && matchEmp(e)).sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * sort.dir);
    total = list.length;
    body = list.map(renderRow).join('');
  }
  const eth = (k, l, num) => `<th${num ? ' class="num"' : ''}><button type="button" data-esort="${k}">${l}${sort.key === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  const tiers = Object.entries(S.cfg.tiers || {}).map(([k, v]) => [k, `${k} · ${v}`]);
  return `<section class="view">
    <div class="head"><h2 class="h2">Target employer universe</h2><span class="sub">${total} of ${S.cfg.employers.length} employers across ${Object.keys(S.cfg.categories).length} categories${sort.key !== 'category' ? ' · <button type="button" class="linkish" data-esort="category">Group by category</button>' : ''}</span></div>
    ${window.VP?.analytics ? VP.analytics.renderEmployerKpis(counts, sites) : ''}
    <div class="filters"><div class="chips" role="group" aria-label="Category"><button class="chip" aria-pressed="${!f.category}" data-ecat="">All</button>${Object.entries(S.cfg.categories).map(([k, v]) => `<button class="chip" aria-pressed="${f.category === k}" data-ecat="${k}" data-testid="filter-ecat-${k}" title="${esc(v)}">${k}</button>`).join('')}</div>
      <div class="grow"><label class="sr" for="eq">Search employers</label><input type="search" id="eq" placeholder="Search employers" value="${esc(f.q)}"></div>
      <select data-emp-extra="tier" aria-label="Tier">${options(tiers, ex.tier, 'All tiers')}</select>
      <select data-emp-extra="portal" aria-label="Portal status">${options([['ok', 'Working feed'], ['gap', 'Refused / No answer'], ['none', 'No feed']], ex.portal, 'Any portal')}</select>
      <label class="check"><input type="checkbox" data-et="hiring" data-testid="toggle-hiring"${f.hiring ? ' checked' : ''}>With roles in ${w.secondary_hours}h</label><label class="check"><input type="checkbox" data-et="feed"${f.feed ? ' checked' : ''}>Career site read directly</label>
      <label class="check"><input type="checkbox" data-emp-extra="watchedOnly"${ex.watchedOnly ? ' checked' : ''}>Watched only</label>
      <label class="check"><input type="checkbox" data-emp-extra="hideMuted"${ex.hideMuted ? ' checked' : ''}>Hide muted</label></div>
    <div class="tablewrap"><table data-testid="table-employers"><thead><tr><th class="num">#</th>${eth('name', 'Employer')}${eth('tier', 'Tier')}${eth('h30', w.primary_hours + 'h', true)}${eth('h72', w.secondary_hours + 'h', true)}<th>Career portal</th><th>Open a fresh search</th></tr></thead><tbody>${body || '<tr><td colspan="7" class="empty">No employers match.</td></tr>'}</tbody></table></div>
  </section>`;
}

/* ---------------------------------------------------------------- launcher */
function viewLauncher() {
  const se = S.cfg.search, byId = Object.fromEntries((S.status.queries || []).map(q => [q.id, q])), nk = S.status.sources?.naukri;
  const gapsOnly = !!window.VP?.state?.ext?.launcherGapsOnly;
  const isGap = id => { const q = byId[id]; return !q || q.state !== 'ok' || !!q.capped; };
  const skillQs = gapsOnly ? se.linkedin.skill_queries.filter(q => isGap(q.id)) : se.linkedin.skill_queries;
  const indeedQs = gapsOnly ? se.indeed.queries.filter(q => isGap(q.id)) : se.indeed.queries;
  const res = id => { const q = byId[id]; return !q ? '<span class="muted">—</span>' : q.state !== 'ok' ? `<span class="tag warn">${ico('alert')}Gap</span>` : `<b>${q.senior ?? 0}</b><div class="sub">of ${q.returned}${q.capped ? '+' : ''}</div>`; };
  const due = p => {
    const last = S.checks[p.id];
    const hist = window.VP?.state?.ext?.check_history?.[p.id] || [];
    const tip = hist.length ? ` title="Recent checks: ${esc(hist.map(h => fmtIST(h)).join(', '))}"` : '';
    if (!last) return `<span class="tag warn"${tip}>Due</span>`;
    return (Date.now() - Date.parse(last)) / DAY >= p.cadence_days ? `<span class="tag warn"${tip}>Due · last ${esc(rel(last))}</span>` : `<span class="tag good"${tip}>${ico('check')}Checked ${esc(rel(last))}${hist.length > 1 ? ` (${hist.length}×)` : ''}</span>`;
  };
  return `<section class="view">
    ${window.VP?.analytics ? VP.analytics.renderCustomSearchBuilder() : ''}
    <div class="head"><h2 class="h2">LinkedIn searches</h2><div class="links"><span class="sub">Run automatically each scan · open any of them yourself</span><button type="button" class="btn sm${gapsOnly ? ' primary' : ''}" data-toggle-launcher-gaps="1" data-testid="button-launcher-gaps" aria-pressed="${gapsOnly}">${ico('alert')} ${gapsOnly ? 'Showing gaps & capped' : 'Gaps & capped only'}</button></div></div>
    <div class="tablewrap"><table data-testid="table-skill-queries"><thead><tr><th>ID</th><th>Search</th><th class="hide-sm">Query</th><th class="num">VP/Director found</th><th>Open on LinkedIn</th></tr></thead><tbody>${skillQs.length ? skillQs.map(q => `<tr><td class="muted">${q.id}</td><td><b>${esc(q.label)}</b><div class="sub">${esc(q.set)}${q.location ? ' · ' + esc(q.location.split(',')[0]) : ''}</div></td><td class="mono hide-sm">${esc(q.keywords)}</td><td class="num">${res(q.id)}</td><td><div class="links">${ext(liUrl(q.keywords, 86400, '4,5,6', null, q.location), 'Past 24h', 'btn sm', `link-skill-${q.id}`)}${ext(liUrl(q.keywords, 604800, '4,5,6', null, q.location), 'Past week', 'btn sm')}</div></td></tr>`).join('') : '<tr><td colspan="5" class="sub" style="padding:14px">No gaps or capped searches in LinkedIn skill queries.</td></tr>'}</tbody></table></div>
    <div class="head"><h2 class="h2">Indeed searches</h2><span class="sub">Run automatically each scan</span></div>
    <div class="tablewrap"><table data-testid="table-indeed"><thead><tr><th>ID</th><th>Search</th><th class="hide-sm">Query</th><th class="num">VP/Director found</th><th>Open on Indeed</th></tr></thead><tbody>${indeedQs.length ? indeedQs.map(q => `<tr><td class="muted">${q.id}</td><td><b>${esc(q.label)}</b></td><td class="mono hide-sm">${esc(q.keywords)}</td><td class="num">${res(q.id)}</td><td><div class="links">${ext(indeedUrl(q.keywords), 'Past 24h', 'btn sm')}${ext(indeedUrl(q.keywords, 3), 'Past 3 days', 'btn sm')}</div></td></tr>`).join('') : '<tr><td colspan="5" class="sub" style="padding:14px">No gaps or capped searches in Indeed queries.</td></tr>'}</tbody></table></div>
    <div class="head"><h2 class="h2">Naukri.com searches</h2><span class="sub">Posted today · opens in a new tab</span></div>
    <div class="note${nk?.state === 'ok' ? '' : ' warn'}" data-testid="note-naukri">${ico(nk?.state === 'ok' ? 'info' : 'alert')}<span>${nk?.state === 'ok' ? `Naukri answered the last scan with ${nk.returned} listings.` : 'Naukri asks automated visitors to complete an interactive check, so the scanner does not read it. These links run each search for you with the freshness filter applied. Each employer row has its own Naukri link too.'}</span></div>
    <div class="tablewrap"><table data-testid="table-naukri"><thead><tr><th>Search</th><th>Keywords</th><th>Open</th></tr></thead><tbody>${se.naukri.skill_searches.map((q, i) => `<tr><td><b>${esc(q.label)}</b></td><td class="mono">${esc(q.k)}${q.experience != null ? ` · ${q.experience}+ yrs` : ''}</td><td>${ext(nkUrl(q), 'Posted today', 'btn sm', `link-naukri-${i}`)}</td></tr>`).join('')}</tbody></table></div>
    <div class="head"><h2 class="h2">Weekly and monthly platforms</h2><span class="sub">Manual checks${store.persistent ? '' : ' · tracking resets when this page closes'}</span></div>
    <div class="tablewrap"><table data-testid="table-manual"><thead><tr><th>Platform</th><th>Cadence</th><th>Search</th><th>Status</th><th>Open</th></tr></thead><tbody>${se.manual_platforms.map(p => `<tr><td><b>${esc(p.name)}</b><div class="sub">${esc(p.why)}</div></td><td class="nowrap">${esc(p.cadence)}</td><td class="sub">${esc(p.params)}</td><td>${due(p)}</td><td><div class="links">${p.links.map(l => ext(l.url, esc(l.label), 'btn sm')).join('')}<button class="btn sm" data-check="${esc(p.id)}" data-testid="button-check-${esc(p.id)}">Mark checked</button></div></td></tr>`).join('')}</tbody></table></div>
  </section>`;
}

/* ---------------------------------------------------------------- coverage */
function viewCoverage() {
  const st = S.status, w = S.cfg.scoring.windows;
  if (never()) return '<section class="view"><div class="panel empty"><h3>No scan has run yet</h3><p>Coverage appears after the first scan.</p></div></section>';
  const {linkedin: li = {}, indeed: ind = {}, portals: po = {}, naukri: nk = {}} = st.sources || {}, d = li.details || {}, fn = st.funnel || {}, qs = st.queries || [];
  const skip = new Set(['id', 'name', 'state', 'started', 'seconds']);
  const phaseDetail = p => Object.entries(p).filter(([k]) => !skip.has(k)).map(([k, v]) => k === 'note' ? v : `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? Object.entries(v).map(([a, b]) => `${b} ${a}`).join(', ') : v}`).join(' · ');
  const kind = k => qs.filter(q => q.kind === k), gaps = l => l.filter(q => q.state !== 'ok').length, capped = l => l.filter(q => q.capped).length;
  const qTable = list => `<div class="tablewrap"><table><thead><tr><th>ID</th><th>Search</th><th>Window</th><th>State</th><th class="num">Listings</th><th class="num">VP/Director</th></tr></thead><tbody>${list.map(q => `<tr><td class="muted">${esc(q.id)}</td><td><b>${esc(q.label)}</b>${q.mode === 'keyword' ? ' <span class="tag warn" title="LinkedIn’s id for this employer is not known yet, so its name is matched as a keyword and other employers can appear">Keyword match</span>' : ''}${q.employers?.length > 1 ? `<div class="sub">${esc(q.employers.join(', '))}</div>` : ''}<div class="mono">${esc(q.keywords)}</div></td><td>${q.window_hours}h</td><td>${stateTag(q.state)}${q.error ? `<div class="sub">${esc(q.error)}</div>` : ''}</td><td class="num">${q.returned ?? 0}${q.capped ? '+' : ''}</td><td class="num">${q.senior ?? '—'}</td></tr>`).join('')}</tbody></table></div>`;
  const fold = (id, title, list) => `<details class="fold" data-testid="fold-${id}"><summary>${title} <span>${list.length} planned, ${gaps(list)} with gaps${capped(list) ? `, ${capped(list)} reached the page limit` : ''}</span></summary>${qTable(list)}</details>`;
  const hist = (st.history || []).slice(-14).reverse(), kpi = (v, l, x) => `<div class="kpi"><span class="v">${esc(v)}</span><span class="l">${esc(l)}</span><span class="d">${esc(x)}</span></div>`;
  const sites = Object.entries(st.portals || {}).sort((a, b) => (a[1].state === 'ok') - (b[1].state === 'ok') || a[1].name.localeCompare(b[1].name));
  return `<section class="view">
    <div class="head"><h2 class="h2">Last scan</h2><span class="sub">${esc(fmtIST(st.started))} · trigger: ${esc(st.trigger || '—')}${st.run_url ? ' · ' + ext(st.run_url, 'run log') : ''}</span></div>
    <div class="kpis">${kpi(`${li.ok ?? 0}/${li.queries ?? 0}`, 'LinkedIn queries', `${plural(li.throttle_events || 0, 'rate-limit event')}${li.aborted ? ', stopped early' : ''}`)}${kpi(`${ind.ok ?? 0}/${ind.queries ?? 0}`, 'Indeed searches', `${ind.returned ?? 0} listings, full descriptions`)}${kpi(`${po.ok ?? 0}/${po.configured ?? 0}`, 'Career portals', `${po.returned ?? 0} listings read`)}${kpi(nk.state === 'ok' ? nk.returned : 'Manual', 'Naukri.com', nk.state === 'ok' ? 'Listings read' : 'Interactive check required')}${kpi(d.read ?? 0, 'LinkedIn descriptions read', `${d.unread ?? 0} left for the next scan`)}${kpi(fn.qualified_primary ?? 0, `Qualified, ${w.primary_hours}h`, `${fn.qualified_secondary ?? 0} within ${w.secondary_hours}h`)}</div>
    <div class="note">${ico('info')}<span>${esc(st.coverage_note || '')} Searches that LinkedIn left unanswered go first in the next scan and look further back.${li.employers_searched != null ? ` This scan searched ${li.employers_searched} of ${li.employers_total} target employers on LinkedIn.` : ''}${li.employers_by_name ? ` ${li.employers_by_name} employers can only be searched by name and take turns over ${plural(li.rotate || 1, 'scan')}.` : ''}</span></div>
    <div class="panel pad"><h3 class="h3">From listings to shortlist</h3><div class="funnel">${[[fn.observations, 'listings seen'], [fn.roles_tracked, 'VP/Director roles kept'], [fn.no_tool, 'name no tool'], [fn.tool_unconfirmed, 'tool not confirmed yet'], [fn.qualified_total, 'qualify'], [fn.new_this_scan, 'new in this scan']].map(([v, l]) => `<div><b>${v ?? 0}</b><span>${l}</span></div>`).join('')}</div></div>
    <div class="grid2">
      <div class="panel pad"><h3 class="h3">Phases</h3>${(st.phases || []).map(p => `<div class="phase"><span class="n">${esc(p.id)}</span><div><b>${esc(p.name)}</b><div class="d">${esc(phaseDetail(p))}</div></div><div class="nowrap">${stateTag(p.state)} <span class="muted">${p.seconds != null ? (p.seconds < 90 ? Math.round(p.seconds) + 's' : Math.round(p.seconds / 60) + ' min') : ''}</span></div></div>`).join('')}</div>
      <div class="panel pad"><h3 class="h3">Run history</h3>${hist.length ? `<div class="scrollx"><table style="margin-top:8px"><thead><tr><th>Scan</th><th class="num">${w.primary_hours}h</th><th class="num">${w.secondary_hours}h</th><th class="num">LinkedIn</th><th class="num">Indeed</th><th class="num">Portals</th></tr></thead><tbody>${hist.map(h => `<tr><td>${esc(fmtIST(h.started))}<div class="sub">${esc(h.trigger)}</div></td><td class="num">${h.qualified_primary}</td><td class="num">${h.qualified_secondary}</td><td class="num">${h.linkedin_ok}/${h.linkedin_queries}</td><td class="num">${h.indeed}</td><td class="num">${h.portals_ok}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">No history yet.</p>'}</div>
    </div>
    ${fold('skill-queries', 'LinkedIn level × tool searches', kind('skill'))}${fold('company-queries', 'LinkedIn employer searches', kind('company'))}${fold('indeed-queries', 'Indeed searches', kind('indeed'))}
    ${st.left_out ? `<details class="fold" data-testid="fold-left-out"><summary>Senior-sounding titles left out <span>${st.left_out.reduce((n, g) => n + g.count, 0)} in the last ${w.retain_days} days</span></summary>
      <p class="sub" style="padding:0 var(--s4)">These did not count as VP or Director level, so they are not in the shortlist. If a kind belongs there, the rule is in scanner/rules.py.</p>
      <div class="tablewrap"><table><thead><tr><th>Kind</th><th class="num">Titles</th><th class="num">Known to name a tool</th><th>Examples</th></tr></thead><tbody>${st.left_out.map(g => `<tr><td><b>${esc(g.kind)}</b></td><td class="num">${g.count}</td><td class="num">${g.with_tool}</td><td>${g.examples.map(x => `<div>${ext(x.url, esc(x.title), 'linkish')} <span class="sub">${esc(x.company)}${x.tools?.length ? ' · ' + esc(x.tools.slice(0, 3).join(', ')) : ''}</span></div>`).join('')}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">None so far.</td></tr>'}</tbody></table></div></details>` : ''}
    <details class="fold" data-testid="fold-portals"><summary>Career portals <span>${po.ok ?? 0} of ${po.configured ?? 0} answered</span></summary><div class="tablewrap"><table><thead><tr><th>Employer</th><th>System</th><th>State</th><th class="num">Listings read</th><th>Detail</th></tr></thead><tbody>${sites.map(([, a]) => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(pname(a.type))}</td><td>${stateTag(a.state)}</td><td class="num">${a.returned ?? 0}</td><td class="sub">${esc([a.error, a.state !== 'ok' && a.last_read ? 'last read ' + rel(a.last_read) : ''].filter(Boolean).join('; '))}</td></tr>`).join('')}</tbody></table></div></details>
  </section>`;
}

/* ---------------------------------------------------------------- logic */
function viewLogic() {
  const sc = S.cfg.scoring, w = sc.weights, win = sc.windows, se = S.cfg.search, table = (head, rows) => `<div class="tablewrap"><table><thead><tr>${head.map((h, i) => `<th${i && i === head.length - 1 && /Points|Score/.test(h) ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const pts = obj => Object.entries(obj).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`), loc = sc.location;
  return `<section class="view"><div class="grid2">
  <div class="doc">
    <h2 class="h2">What gets shortlisted</h2>
    <p>A job must meet all three conditions. Score never hides a job that does.</p>
    <ol>
      <li><b>VP or Director level.</b> The title says ${S.cfg.levels.map(l => esc(l)).join(', ')}, or the description states the grade (“Corporate Title: Vice President”), as Deutsche Bank and Barclays do. Titles such as “Executive Assistant to the Director” are left out.</li>
      <li><b>A named tool.</b> At least one of ${S.cfg.tools.map(t => esc(t)).join(', ')}. Plain “MS Excel” or “MS Office” does not count.</li>
      <li><b>Workplace in India.</b></li>
    </ol>
    <h3>What gets filtered out</h3>
    <ul>${sc.exclusions.map(x => `<li><b>${esc(x.label)}.</b> ${esc(x.detail)}</li>`).join('')}</ul>
    <p>Turn on “Show filtered-out” in the shortlist to see these.</p>
    <h3>How the search runs</h3>
    <p>Automatic scan: <b>${esc(se.schedule.label.toLowerCase())}</b> on GitHub Actions. Use Refresh to ask for an extra one.</p>
    <ol>
      <li><b>LinkedIn level × tool searches.</b> ${se.linkedin.skill_queries.length} searches pairing each level with each tool, plus role themes. Each looks back to the last time LinkedIn answered it, up to ${se.linkedin.max_pages_skill} pages, and stops once a page holds nothing new.</li>
      <li><b>LinkedIn employer searches.</b> Limited to the target employers, for ${se.linkedin.company_terms.map(t => `“${esc(t)}”`).join(', ')}. Busy employers get their own search; quiet ones share one, up to ${se.linkedin.group_size} at a time. Employers that LinkedIn can only find by name take turns over ${se.linkedin.rotate} scans.</li>
      <li><b>Search order.</b> Searches left unanswered in the last scan go first, then the ones that find the most new roles per request.</li>
      <li><b>Indeed.</b> ${se.indeed.queries.length} searches over the last ${win.secondary_hours} hours, with full descriptions.</li>
      <li><b>Naukri.com.</b> One probe per scan. Naukri requires an interactive check, so its searches open from the Search launcher instead.</li>
      <li><b>Career portals.</b> ${S.cfg.employers.filter(e => e.system).length} of ${S.cfg.employers.length} employers are read directly, through their own job search, their site map, or systems such as Oracle, SuccessFactors, Phenom and Greenhouse. The rest are searched on LinkedIn and Indeed. Sites that refuse automated reading are left alone and listed as gaps. Workday answers only a few employers per scan, so those take turns.</li>
      <li><b>Merging and reading.</b> The same role on several sites, or in several cities, becomes one entry. Titles that name only a grade, such as “Vice President”, are joined only when their descriptions match. LinkedIn job pages are opened to check the tools, applicants and apply link.</li>
      <li><b>Scoring and digest.</b> Every role is scored, the top 10 go into a daily digest, and this page is republished.</li>
    </ol>
    <h3>Time windows</h3>
    <ul>
      <li><b>Primary: last ${win.primary_hours} hours</b> on LinkedIn. The last ${win.secondary_hours} hours are added when fewer than ${win.secondary_trigger_below} roles qualify.</li>
      <li><b>Verified fresh</b> means inside ${win.primary_hours}h and either found on two or more platforms, or on one platform with an hourly timestamp under ${win.verified_single_platform_hours}h.</li>
      <li><b>Portal dates are not trusted alone.</b> A role seen only on an employer’s site is marked “Portal date · verify”.</li>
      <li>Freshness is recalculated each time the page opens, so scores drift down as a listing ages. Roles stay for ${win.retain_days} days after they were last seen.</li>
    </ul>
    <h3>Reposts and skipped roles</h3>
    <ul>
      <li><b>A repost is not new.</b> When LinkedIn lists a role again more than a day later, the first date counts. A role that has been on the employer’s own site for over two weeks longer than on a job board is marked too. “Hide reposts” is on by default.</li>
      <li><b>Skip lasts.</b> A skipped or applied role is remembered by employer and title, and by its listing addresses, so it stays hidden when a later scan finds it again. To bring one back, set it to New in the Tracker.</li>
    </ul>
    <h3>My fit</h3>
    <p>Separate from the score, and only shown once you save a profile. It compares the role with your tools (50), experience (20), cities (15), functions (15) and levels (10), counting only what you filled in and the posting states.</p>
    <h3>Limits</h3>
    <ul><li>Sources are read without logging in. LinkedIn may limit the scanner; missed searches show as gaps under Coverage.</li><li>Tools are matched by name in the posting. Read it before applying.</li><li>Tracking, notes, profile and saved views stay in this browser.</li></ul>
  </div>
  <div class="doc" style="max-width:none">
    <h2 class="h2">Scoring</h2>
    <div class="formula" data-testid="text-formula">SCORE =
    tools named      (0–${w.tools})
  + function         (0–${w.function})
  + seniority        (0–${w.seniority})
  + employer         (0–${w.employer})
  + location         (0–${w.location})
  + freshness        (0–${w.freshness})
  − coding penalty   (0–${sc.penalties.cap})</div>
    ${table(['Tier', 'Score', 'Meaning'], sc.bands.map(b => `<tr><td><span class="score ${bandCls(b.label)}" style="width:auto;height:auto;padding:4px 8px;display:inline-block">${esc(b.label)}</span></td><td>${esc(b.range.replace('-', '–'))}</td><td>${esc(b.meaning)}</td></tr>`))}
    <h3>Tools, up to ${w.tools}</h3><p>Points add up for each tool named.</p>${table(['Tool', 'Points'], pts(sc.tools))}
    <p>Coding languages outside your list (${Object.keys(sc.penalties.languages).map(esc).join(', ')}) take off <b>${sc.penalties.each}</b> points each, up to ${sc.penalties.cap}.</p>
    <h3>Function, up to ${w.function}</h3>${table(['From the title', 'Points'], pts(sc.function))}
    <h3>Seniority, up to ${w.seniority}</h3>${table(['Level', 'Points'], pts(sc.seniority))}
    <h3>Employer, up to ${w.employer}</h3>${table(['Tier', 'Group', 'Points'], Object.entries(sc.employer.tier_points).map(([t, p]) => `<tr><td><b>${t}</b></td><td>${esc(S.cfg.tiers[t])}</td><td class="num">${p}</td></tr>`).concat([`<tr><td class="muted">—</td><td>Other financial, analytics or consulting employer</td><td class="num">${sc.employer.non_target_financial}</td></tr>`, `<tr><td class="muted">—</td><td>Any other employer</td><td class="num">${sc.employer.non_target_other}</td></tr>`]))}
    <h3>Location and freshness</h3>${table(['Rule', 'Points'], [[Object.keys(loc.primary.cities).join(', '), loc.primary.points], [Object.keys(loc.secondary.cities).join(', '), loc.secondary.points], ['Remote in India', loc.remote.points], ['Only a state given, such as Karnataka', loc.state_only.points], ['Elsewhere in India', loc.other_india.points], ...sc.freshness.age_points.map(a => [`Posted within ${a.max_hours >= 168 ? '7 days' : a.max_hours + 'h'}`, a.points]), ...sc.freshness.applicant_points.map(a => [`Up to ${a.max} applicants`, '+' + a.points])].map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`))}
  </div></div>${window.VP?.analytics ? VP.analytics.renderSimulatorInline() : ''}</section>`;
}
