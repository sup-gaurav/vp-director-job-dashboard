/* VP & Director Dashboard: Batches 3, 4 & 5 — Workflow, Tags/Priority, Snooze, Triage, Watch/Mute, Smart Compare, Prep Toolkit & Tracker Powerhouse */
'use strict';

(function () {
  const st = () => window.VP.state;

  const addDays = (n) => new Date(Date.now() + 5.5 * HOUR + n * DAY).toISOString().slice(0, 10);

  /* ---------------------------------------------------------------- #11 Custom Role Tags & Priority Matrix */
  function renderRoleMetaBadges(id) {
    const m = st().getMeta(id);
    const out = [];
    if (m.priority && st().PRIO_LABEL[m.priority]) {
      out.push(`<span class="tag ${st().PRIO_CLASS[m.priority]}" data-testid="badge-prio-${esc(id)}">${st().PRIO_LABEL[m.priority]}</span>`);
    }
    if (st().isSnoozeDue(id)) {
      out.push(`<span class="tag warn" data-testid="badge-snooze-due-${esc(id)}">${ico('clock')}Snooze due</span>`);
    } else if (st().isSnoozedActive(id)) {
      out.push(`<span class="tag" title="Snoozed until ${esc(st().ext.snooze[id].until)}">${ico('clock')}Snoozed ${esc(st().ext.snooze[id].until.slice(5))}</span>`);
    }
    (m.tags || []).forEach(t => {
      out.push(`<span class="tag" data-testid="badge-tag">${ico('tag')}${esc(t)}</span>`);
    });
    if (Array.isArray(m.checklist) && m.checklist.length) {
      const done = m.checklist.filter(c => c.done).length;
      if (done > 0) out.push(`<span class="tag ${done === m.checklist.length ? 'good' : ''}" title="Prep checklist">${done}/${m.checklist.length} prep</span>`);
    }
    return out.join('');
  }

  function renderMetaControls(id) {
    const m = st().getMeta(id);
    const tags = m.tags || [];
    const allTags = st().getAllTags();
    const sn = st().ext.snooze[id];
    return `<div class="panel pad meta-box" data-testid="role-meta-controls">
      <div class="row" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="sub" style="font-weight:600">Priority:</span>
          <div class="seg small" role="group" aria-label="Role priority">
            ${[['', 'None'], ['high', 'P1'], ['med', 'P2'], ['low', 'P3']].map(([v, l]) => `<button type="button" data-set-prio="${esc(id)}:${v}" data-testid="prio-${v || 'none'}" aria-pressed="${(m.priority || '') === v}">${l}</button>`).join('')}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="sub" style="font-weight:600">Snooze:</span>
          <button type="button" class="btn sm" data-snooze="${esc(id)}:1">1d</button>
          <button type="button" class="btn sm" data-snooze="${esc(id)}:3" data-testid="snooze-3d">3d</button>
          <button type="button" class="btn sm" data-snooze="${esc(id)}:7">7d</button>
          ${sn ? `<button type="button" class="btn sm ghost" data-unsnooze="${esc(id)}">Wake (${esc(sn.until.slice(5))})</button>` : ''}
        </div>
      </div>
      <div style="margin-top:10px">
        <div class="chips">${allTags.map(t => `<button type="button" class="chip" aria-pressed="${tags.includes(t)}" data-toggle-tag="${esc(id)}|${esc(t)}">${tags.includes(t) ? '✓ ' : ''}${esc(t)}</button>`).join('')}</div>
        <div style="display:flex;gap:6px;margin-top:8px">
          <input type="text" id="custom-tag-input" data-custom-tag-for="${esc(id)}" placeholder="Add custom tag…" maxlength="24" style="min-height:32px;flex:1">
          <button type="button" class="btn sm" data-add-custom-tag="${esc(id)}" data-testid="button-add-tag">Add tag</button>
        </div>
      </div>
    </div>`;
  }

  function setPriority(id, prio) {
    const before = window.VP?.ux?.snapAll();
    st().setMeta(id, {priority: prio || ''});
    if (window.VP?.ux) VP.ux.pushUndo(`Priority ${st().PRIO_LABEL[prio] || 'None'}`, before, VP.ux.snapAll());
    render();
    if ($('#drawer').open && $('#drawer').dataset.id === id) openDrawer(id);
  }

  function toggleTag(id, tag) {
    const clean = String(tag || '').trim().slice(0, 24);
    if (!clean) return;
    const before = window.VP?.ux?.snapAll();
    const cur = [...(st().getMeta(id).tags || [])];
    const idx = cur.indexOf(clean);
    if (idx >= 0) cur.splice(idx, 1); else cur.push(clean);
    st().setMeta(id, {tags: cur});
    if (window.VP?.ux) VP.ux.pushUndo(`${idx >= 0 ? 'Remove' : 'Add'} tag “${clean}”`, before, VP.ux.snapAll());
    render();
    if ($('#drawer').open && $('#drawer').dataset.id === id) openDrawer(id);
  }

  function openBulkTagModal() {
    const ids = filtered().map(({j}) => j.id).filter(id => S.selected.has(id));
    if (!ids.length) return toast('Select at least one role first.');
    const allTags = st().getAllTags();
    openModal(`Tag & prioritize ${plural(ids.length, 'role')}`, 'Applies to all currently selected roles.', `
      <form id="bulk-tag-form" style="display:grid;gap:14px">
        <div><h3 class="h3">Set priority</h3>
          <select name="priority" style="margin-top:6px"><option value="__keep__">Keep unchanged</option><option value="high">P1 · High</option><option value="med">P2 · Medium</option><option value="low">P3 · Low</option><option value="">Clear priority</option></select>
        </div>
        <div><h3 class="h3">Add tags</h3>
          <div class="chips" style="margin-top:6px">${allTags.map(t => `<label class="pickbox"><input type="checkbox" name="tags" value="${esc(t)}"><span>${esc(t)}</span></label>`).join('')}</div>
          <input type="text" name="newTag" placeholder="Or new custom tag…" maxlength="24" style="margin-top:8px;width:100%">
        </div>
        <div class="links"><button type="submit" class="btn primary" data-testid="bulk-tag-submit">Apply to ${ids.length}</button></div>
      </form>
    `);
  }

  /* ---------------------------------------------------------------- #12 Snooze / Remind Later */
  function snoozeRole(id, daysOrDate) {
    const before = window.VP?.ux?.snapAll();
    const j = S.jobs.find(x => x.id === id);
    const until = /^\d{4}-\d{2}-\d{2}$/.test(String(daysOrDate)) ? String(daysOrDate) : addDays(+daysOrDate || 3);
    st().ext.snooze[id] = {until, at: new Date().toISOString(), title: j?.title || S.track[id]?.snap?.title || 'Role', company: j?.company || S.track[id]?.snap?.company || ''};
    st().saveExt('snooze');
    if (window.VP?.ux) VP.ux.pushUndo(`Snooze role until ${until}`, before, VP.ux.snapAll());
    render();
    if ($('#drawer').open && $('#drawer').dataset.id === id) openDrawer(id);
    toast(`Snoozed until ${until}.`);
  }

  function unsnoozeRole(id) {
    const before = window.VP?.ux?.snapAll();
    delete st().ext.snooze[id];
    st().saveExt('snooze');
    if (window.VP?.ux) VP.ux.pushUndo('Wake snoozed role', before, VP.ux.snapAll());
    render();
    if ($('#drawer').open && $('#drawer').dataset.id === id) openDrawer(id);
    toast('Snooze cleared.');
  }

  function getSnoozeDueList() {
    return Object.entries(st().ext.snooze).filter(([id, s]) => s?.until && s.until <= today() && markOf(id) !== 'skip').map(([id, s]) => ({id, ...s}));
  }

  function getActiveSnoozeCount() {
    return Object.keys(st().ext.snooze).filter(id => st().isSnoozedActive(id) && markOf(id) !== 'skip').length;
  }

  /* ---------------------------------------------------------------- #14 Company Watchlist & Mute/Blocklist */
  function toggleWatch(company) {
    const k = st().coKey(company); if (!k) return;
    const before = window.VP?.ux?.snapAll();
    const list = st().ext.watchlist;
    const i = list.indexOf(k);
    if (i >= 0) list.splice(i, 1); else list.push(k);
    st().saveExt('watchlist');
    if (window.VP?.ux) VP.ux.pushUndo(`${i >= 0 ? 'Unwatch' : 'Watch'} ${company}`, before, VP.ux.snapAll());
    render();
    if ($('#drawer').open && $('#drawer').dataset.id) openDrawer($('#drawer').dataset.id);
    toast(i >= 0 ? `Removed ${company} from Watchlist.` : `Added ${company} to Watchlist.`);
  }

  function toggleMute(company) {
    const k = st().coKey(company); if (!k) return;
    const before = window.VP?.ux?.snapAll();
    const list = st().ext.blocklist;
    const i = list.indexOf(k);
    if (i >= 0) list.splice(i, 1); else list.push(k);
    st().saveExt('blocklist');
    if (window.VP?.ux) VP.ux.pushUndo(`${i >= 0 ? 'Unmute' : 'Mute'} ${company}`, before, VP.ux.snapAll());
    render();
    if ($('#drawer').open && $('#drawer').dataset.id) openDrawer($('#drawer').dataset.id);
    toast(i >= 0 ? `Unmuted ${company}.` : `Muted ${company} — hidden from shortlist.`);
  }

  function openMutedManager() {
    const muted = st().ext.blocklist;
    const watched = st().ext.watchlist;
    openModal('Watchlist & muted companies', 'Watched employers get highlighted. Muted employers stay hidden from Shortlist & Top 10.', `
      <h3 class="h3">Watched (${watched.length})</h3>
      <div class="chips" style="margin:8px 0 16px">${watched.length ? watched.map(k => `<span class="chip on">${esc(k)} <button type="button" data-unwatch-key="${esc(k)}" aria-label="Unwatch ${esc(k)}">${ico('x')}</button></span>`).join('') : '<span class="sub">None yet. Star an employer in the Employers tab or Role Drawer.</span>'}</div>
      <h3 class="h3">Muted (${muted.length})</h3>
      <div class="chips" style="margin-top:8px">${muted.length ? muted.map(k => `<span class="chip on">${esc(k)} <button type="button" data-unmute-key="${esc(k)}" aria-label="Unmute ${esc(k)}">${ico('x')}</button></span>`).join('') : '<span class="sub">No muted employers.</span>'}</div>
    `);
  }

  function renderShortlistNotes() {
    const out = [];
    const due = getSnoozeDueList();
    if (due.length) {
      out.push(`<div class="note warn" data-testid="note-snooze-due">${ico('clock')}<span>${plural(due.length, 'snoozed role')} resurfaced today. ${due.slice(0, 3).map(d => `<button type="button" class="linkish" data-open="${esc(d.id)}">${esc(d.title)}</button>`).join(', ')} · <button type="button" class="linkish" data-dismiss-due-snoozes="1">Dismiss all</button></span></div>`);
    }
    const mutedRoles = st().ext.blocklist.length ? base().filter(({j, L}) => !L.excluded && !DONE.has(markOf(j.id)) && st().isMuted(j.company)).length : 0;
    if (mutedRoles) {
      out.push(`<div class="note" data-testid="note-muted-hidden">${ico('eyeOff')}<span>${plural(mutedRoles, 'role')} from muted employers hidden. <button type="button" class="linkish" data-act="muted-manager">Manage list</button></span></div>`);
    }
    return out.join('');
  }

  /* ---------------------------------------------------------------- #13 Rapid Triage / Focus Mode */
  let _triage = null;

  function openTriage() {
    const queue = filtered().map(r => r.j.id);
    if (!queue.length) return toast('No roles match current filters to triage.');
    _triage = {queue, idx: 0, reviewed: 0, saved: 0, skipped: 0, applied: 0, snoozed: 0};
    renderTriage();
  }

  function renderTriage() {
    if (!_triage) return;
    while (_triage.idx < _triage.queue.length) {
      const candId = _triage.queue[_triage.idx];
      const cand = S.jobs.find(x => x.id === candId);
      if (cand && markOf(candId) !== 'skip') break;
      _triage.idx++;
    }
    if (_triage.idx >= _triage.queue.length) {
      openModal('Triage complete', 'You walked through the current shortlist queue.', `
        <div class="kpis" style="grid-template-columns:repeat(4,1fr)">
          <div class="kpi"><span class="v">${_triage.reviewed}</span><span class="l">Reviewed</span></div>
          <div class="kpi"><span class="v">${_triage.saved}</span><span class="l">Saved</span></div>
          <div class="kpi"><span class="v">${_triage.applied}</span><span class="l">Applied</span></div>
          <div class="kpi"><span class="v">${_triage.skipped}</span><span class="l">Skipped</span></div>
        </div>
        <div class="links" style="margin-top:16px"><button type="button" class="btn primary" data-act="close-modal">Done</button></div>
      `, true);
      _triage = null;
      return;
    }
    const id = _triage.queue[_triage.idx];
    const j = S.jobs.find(x => x.id === id);
    const L = live(j), prio = st().getRolePriority(id);
    openModal(`Rapid Triage · ${_triage.idx + 1} of ${_triage.queue.length}`, 'Use keyboard shortcuts or buttons for rapid executive review.', `
      <div class="triage-meta" data-testid="triage-stats">
        <span>Reviewed: <b>${_triage.reviewed}</b></span>
        <span>Saved: <b>${_triage.saved}</b></span>
        <span>Applied: <b>${_triage.applied}</b></span>
        <span>Skipped: <b>${_triage.skipped}</b></span>
        <span>Snoozed: <b>${_triage.snoozed}</b></span>
      </div>
      <div class="triage-body" data-testid="triage-card">
        <div class="dhead">${scoreBox(j, L)}<div><h2>${esc(j.title)}</h2><div class="sub">${esc(j.company)} · ${esc(cityList(j).join(', '))} · ${esc(fmtAge(L.age, j.precision))}${j.applicants_text ? ' · ' + esc(j.applicants_text) : ''}</div></div></div>
        <div class="tags">${freshTag(L)}${fitTag(L)}${levelTags(j)}${j.salary ? `<span class="tag">${esc(j.salary)}</span>` : ''}${prio ? `<span class="tag ${st().PRIO_CLASS[prio]}">${st().PRIO_LABEL[prio]}</span>` : ''}${toolTags(j, 8)}</div>
        ${j.evidence?.length ? `<div><h3 class="h3">Tool evidence</h3>${j.evidence.slice(0, 3).map(q => `<p class="quote">${esc(q.text)}</p>`).join('')}</div>` : ''}
        ${j.excerpt ? `<div><h3 class="h3">Excerpt</h3><p class="excerpt">${esc(j.excerpt.slice(0, 700))}${j.excerpt.length > 700 ? '…' : ''}</p></div>` : ''}
      </div>
      <div class="triage-bar">
        <button type="button" class="btn sm primary" data-triage-act="save" data-testid="triage-save"><kbd>S</kbd> Save</button>
        <button type="button" class="btn sm" data-triage-act="applied" data-testid="triage-applied"><kbd>A</kbd> Applied</button>
        <button type="button" class="btn sm" data-triage-act="skip" data-testid="triage-skip"><kbd>X</kbd> Skip</button>
        <button type="button" class="btn sm" data-triage-act="snooze" data-testid="triage-snooze"><kbd>Z</kbd> Snooze 3d</button>
        <span class="seg small"><button type="button" data-triage-prio="high">1 P1</button><button type="button" data-triage-prio="med">2 P2</button><button type="button" data-triage-prio="low">3 P3</button></span>
        ${ext(applyUrl(j), 'Apply ' + ico('out'), 'btn sm')}
        <span style="margin-left:auto;display:flex;gap:4px">
          <button type="button" class="btn sm ghost" data-triage-act="prev"${_triage.idx === 0 ? ' disabled' : ''}>← Prev</button>
          <button type="button" class="btn sm ghost" data-triage-act="next">Next →</button>
        </span>
      </div>
    `, true);
  }

  function triageAct(act) {
    if (!_triage) return;
    const id = _triage.queue[_triage.idx];
    if (act === 'prev') {
      let i = _triage.idx - 1;
      while (i >= 0 && (!S.jobs.some(x => x.id === _triage.queue[i]) || markOf(_triage.queue[i]) === 'skip')) i--;
      if (i >= 0) _triage.idx = i;
      return renderTriage();
    }
    if (act === 'next') { _triage.idx++; _triage.reviewed++; return renderTriage(); }
    if (act === 'save') { markMany([id], 'saved'); _triage.saved++; _triage.reviewed++; _triage.idx++; return renderTriage(); }
    if (act === 'applied') { markMany([id], 'applied'); _triage.applied++; _triage.reviewed++; _triage.idx++; return renderTriage(); }
    if (act === 'skip') { markMany([id], 'skip'); _triage.skipped++; _triage.reviewed++; _triage.idx++; return renderTriage(); }
    if (act === 'snooze') { snoozeRole(id, 3); _triage.snoozed++; _triage.reviewed++; _triage.idx++; return renderTriage(); }
    if (act === 'open') { const j = S.jobs.find(x => x.id === id); if (j) window.open(applyUrl(j), '_blank', 'noopener'); }
  }

  /* ---------------------------------------------------------------- #15 Smart Role Comparison Upgrade */
  function renderCompare() {
    const rows = [...S.selected].map(id => S.jobs.find(j => j.id === id)).filter(Boolean).slice(0, 4).map(j => ({j, L: live(j)}));
    if (rows.length < 2) return;
    const bestOf = (vals, lowerIsBetter = false) => {
      const nums = vals.filter(v => typeof v === 'number' && !Number.isNaN(v));
      if (nums.length < 2) return -1;
      const target = lowerIsBetter ? Math.min(...nums) : Math.max(...nums);
      return vals.filter(v => v === target).length < rows.length ? target : -1;
    };
    const scores = rows.map(x => x.L.total), bestScore = bestOf(scores);
    const fits = rows.map(x => x.L.fit ?? -1), bestFit = S.profile ? bestOf(fits.map(v => v >= 0 ? v : null)) : -1;
    const ages = rows.map(x => x.L.age), bestAge = bestOf(ages, true);
    const apps = rows.map(x => x.j.applicants_n), bestApp = bestOf(apps, true);
    const toolCounts = rows.map(x => x.j.tools.length), bestToolCnt = bestOf(toolCounts);

    const sharedTools = rows[0].j.tools.filter(t => rows.every(r => r.j.tools.includes(t)));
    const allTools = [...new Set(rows.flatMap(r => r.j.tools))];

    const line = (label, pick, bestArr = null, bestVal = -1) => `<tr><th scope="row">${label}</th>${rows.map((x, i) => {
      const isBest = bestArr && bestVal !== -1 && bestArr[i] === bestVal;
      const content = pick(x, i);
      return `<td${isBest ? ' class="best-cell"' : ''}>${content || '<span class="muted">—</span>'}${isBest ? ' <span class="best-badge">Best</span>' : ''}</td>`;
    }).join('')}</tr>`;

    const body = `
      <div class="links" style="margin-bottom:12px">
        <button type="button" class="btn sm" data-wf-act="copy-compare-md" data-testid="button-copy-compare-md">${ico('copy')} Copy Markdown</button>
        <button type="button" class="btn sm" data-wf-act="open-compare-links">${ico('out')} Open all apply links</button>
        <button type="button" class="btn sm" onclick="window.print()" data-testid="button-print-compare">${ico('printer')} Print</button>
        ${sharedTools.length ? `<span class="sub" style="margin-left:auto">Shared tools: <b>${esc(sharedTools.join(', '))}</b></span>` : ''}
      </div>
      <div class="tablewrap"><table class="compare"><tbody>
        ${line('Role', x => `<b>${esc(x.j.title)}</b><div class="sub">${esc(x.j.company)}</div>`)}
        ${line('Score', x => scoreBox(x.j, x.L), scores, bestScore)}
        ${S.profile ? line('My fit', x => x.L.fit != null ? `<b>${x.L.fit}%</b>` : '', fits.map(v => v >= 0 ? v : null), bestFit) : ''}
        ${line('Level', x => esc(x.j.level))}
        ${line('Function', x => esc(x.j.function))}
        ${line('Tools (' + allTools.length + ' unique)', x => `<div class="tags">${x.j.tools.map(t => `<span class="tag ${sharedTools.includes(t) ? 'good' : 'info'}">${esc(t)}</span>`).join('')}</div>`, toolCounts, bestToolCnt)}
        ${line('Score: Tools', x => `${x.j.score.tools} / ${S.cfg.scoring.weights.tools}`)}
        ${line('Score: Function', x => `${x.j.score.function} / ${S.cfg.scoring.weights.function}`)}
        ${line('Score: Seniority', x => `${x.j.score.seniority} / ${S.cfg.scoring.weights.seniority}`)}
        ${line('Score: Employer', x => `${x.j.score.employer} / ${S.cfg.scoring.weights.employer}`)}
        ${line('Score: Location', x => `${x.j.score.location} / ${S.cfg.scoring.weights.location}`)}
        ${line('Score: Freshness', x => `${Math.round(x.L.fresh)} / ${S.cfg.scoring.weights.freshness}`)}
        ${line('Experience', x => esc(x.j.exp_years?.text))}
        ${line('City', x => esc(cityList(x.j).join(', ')))}
        ${line('Work mode', x => esc(x.j.work_mode))}
        ${line('Pay', x => esc(x.j.salary))}
        ${line('Posted', x => esc(fmtAge(x.L.age, x.j.precision)), ages, bestAge)}
        ${line('Applicants', x => esc(x.j.applicants_text), apps, bestApp)}
        ${line('Employer group', x => x.j.tier ? esc(S.cfg.tiers[x.j.tier]) : 'Outside the target list')}
        ${line('Priority & Tags', x => renderRoleMetaBadges(x.j.id))}
        ${line('Notes', x => esc(S.track[x.j.id]?.note || ''))}
        ${line('Track', x => markSel(x.j.id, x.j.title))}
        ${line('', x => ext(applyUrl(x.j), 'Apply ' + ico('out'), 'btn sm primary'))}
      </tbody></table></div>`;
    openModal('Compare roles', 'A dash means the posting does not say. Shared tools are highlighted green; unique tools blue.', body, true);
  }

  function copyCompareMarkdown() {
    const rows = [...S.selected].map(id => S.jobs.find(j => j.id === id)).filter(Boolean).slice(0, 4).map(j => ({j, L: live(j)}));
    if (!rows.length) return;
    const cols = ['Metric', ...rows.map(r => `${r.j.title} (${r.j.company})`)];
    const line = (lbl, fn) => `| ${lbl} | ${rows.map(fn).join(' | ')} |`;
    const md = [
      `| ${cols.join(' | ')} |`,
      `| ${cols.map(() => '---').join(' | ')} |`,
      line('Score', r => `${r.L.total} (${r.L.band || 'OUT'})`),
      line('Fit', r => r.L.fit != null ? `${r.L.fit}%` : '—'),
      line('Level', r => r.j.level),
      line('Function', r => r.j.function),
      line('Tools', r => r.j.tools.join(', ')),
      line('City', r => cityList(r.j).join(', ')),
      line('Pay', r => r.j.salary || '—'),
      line('Apply', r => applyUrl(r.j) || '—'),
    ].join('\n');
    copy(md, 'Comparison table copied as Markdown.');
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.setPrio) { const [id, prio] = d.setPrio.split(':'); setPriority(id, prio); return; }
    if (d.toggleTag) { const [id, tag] = d.toggleTag.split('|'); toggleTag(id, tag); return; }
    if (d.addCustomTag) {
      const inp = $('#custom-tag-input');
      const v = (inp?.value || '').trim();
      if (v) toggleTag(d.addCustomTag, v);
      return;
    }
    if (d.snooze) { const [id, days] = d.snooze.split(':'); snoozeRole(id, days); return; }
    if (d.unsnooze) { unsnoozeRole(d.unsnooze); return; }
    if (d.dismissDueSnoozes) {
      getSnoozeDueList().forEach(x => delete st().ext.snooze[x.id]);
      st().saveExt('snooze');
      render();
      toast('Snooze reminders dismissed.');
      return;
    }
    if (d.watchCompany) { toggleWatch(d.watchCompany); return; }
    if (d.muteCompany) { toggleMute(d.muteCompany); return; }
    if (d.unwatchKey) { st().ext.watchlist = st().ext.watchlist.filter(k => k !== d.unwatchKey); st().saveExt('watchlist'); render(); openMutedManager(); return; }
    if (d.unmuteKey) { st().ext.blocklist = st().ext.blocklist.filter(k => k !== d.unmuteKey); st().saveExt('blocklist'); render(); openMutedManager(); return; }
    if (d.triageAct) { triageAct(d.triageAct); return; }
    if (d.triagePrio && _triage) { setPriority(_triage.queue[_triage.idx], d.triagePrio); renderTriage(); return; }
    if (d.act === 'triage') { openTriage(); return; }
    if (d.act === 'bulk-tag') { openBulkTagModal(); return; }
    if (d.act === 'muted-manager') { openMutedManager(); return; }
    if (d.wfAct === 'copy-compare-md') { copyCompareMarkdown(); return; }
    if (d.wfAct === 'open-compare-links') {
      [...S.selected].map(id => S.jobs.find(j => j.id === id)).filter(Boolean).slice(0, 4).forEach(j => { const u = applyUrl(j); if (u) window.open(u, '_blank', 'noopener'); });
      return;
    }
    // Drawer inner tab switching
    if (d.drawerTab) {
      st().ext.drawerTab = d.drawerTab;
      if ($('#drawer').open && $('#drawer').dataset.id) openDrawer($('#drawer').dataset.id);
      return;
    }
    // #16 Checklist actions
    if (d.chkAdd) {
      const inp = $('#chk-new-input');
      const text = (inp?.value || '').trim().slice(0, 80);
      if (text) {
        const list = ensureChecklist(d.chkAdd);
        list.push({text, done: false});
        st().setMeta(d.chkAdd, {checklist: list});
        openDrawer(d.chkAdd);
      }
      return;
    }
    if (d.chkDel) {
      const [id, idx] = d.chkDel.split(':');
      const list = ensureChecklist(id);
      list.splice(+idx, 1);
      st().setMeta(id, {checklist: list});
      openDrawer(id);
      return;
    }
    // #17 Contact delete
    if (d.ctDel) {
      const [id, idx] = d.ctDel.split(':');
      const list = [...(st().getMeta(id).contacts || [])];
      list.splice(+idx, 1);
      st().setMeta(id, {contacts: list});
      openDrawer(id);
      return;
    }
    // #19 Interview delete
    if (d.ivDel) {
      const [id, idx] = d.ivDel.split(':');
      const list = [...(st().getMeta(id).interviews || [])];
      list.splice(+idx, 1);
      st().setMeta(id, {interviews: list});
      openDrawer(id);
      render();
      return;
    }
    // #20 Outreach actions
    if (d.tplPick) {
      const [id, tplId] = d.tplPick.split(':');
      const j = S.jobs.find(x => x.id === id);
      const all = allTemplates();
      const tpl = all.find(t => t.id === tplId) || all[0];
      const ta = $('#outreach-body');
      if (ta && j && tpl) {
        ta.value = interpolate(tpl.body, j);
        updateOutreachCount();
        $$('[data-tpl-pick]').forEach(b => b.setAttribute('aria-pressed', b === t ? 'true' : 'false'));
      }
      return;
    }
    if (d.outreachCopy) {
      const ta = $('#outreach-body');
      if (ta) copy(ta.value, 'Outreach message copied.');
      return;
    }
    if (d.outreachSaveTpl) {
      const name = ($('#tpl-save-name')?.value || '').trim().slice(0, 40);
      const body = ($('#outreach-body')?.value || '').trim();
      if (!name || !body) return toast('Enter a template name and message body.');
      st().ext.templates.push({id: 'custom-' + Date.now(), label: name, body});
      st().saveExt('templates');
      openDrawer(d.outreachSaveTpl);
      toast(`Saved template “${name}”.`);
      return;
    }
    if (d.tplDel) {
      st().ext.templates = st().ext.templates.filter(t => t.id !== d.tplDel);
      st().saveExt('templates');
      if ($('#drawer').open && $('#drawer').dataset.id) openDrawer($('#drawer').dataset.id);
      return;
    }
    if (d.act === 'comp-compare') { openCompCompare(); return; }
  });

  document.addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (d.chkToggle) {
      const [id, idx] = d.chkToggle.split(':');
      const list = ensureChecklist(id);
      if (list[+idx]) list[+idx].done = t.checked;
      st().setMeta(id, {checklist: list});
      openDrawer(id);
      render();
      return;
    }
    if (d.compField) {
      const [id, field] = d.compField.split(':');
      const comp = {...(st().getMeta(id).comp || {}), [field]: t.value.trim()};
      st().setMeta(id, {comp});
      const total = totalCTC(comp);
      const out = $('#ctc-total-val');
      if (out) out.textContent = total > 0 ? `₹ ${total.toFixed(1)} L` : '—';
      return;
    }
    if (d.subStatus) {
      st().setMeta(d.subStatus, {subStatus: t.value});
      render();
      return;
    }
    if (d.closeReason) {
      st().setMeta(d.closeReason, {closeReason: t.value});
      render();
      return;
    }
    if (d.ivOutcome) {
      const [id, idx] = d.ivOutcome.split(':');
      const list = [...(st().getMeta(id).interviews || [])];
      if (list[+idx]) list[+idx].outcome = t.value;
      st().setMeta(id, {interviews: list});
      openDrawer(id);
      return;
    }
    if (d.ctStatus) {
      const [id, idx] = d.ctStatus.split(':');
      const list = [...(st().getMeta(id).contacts || [])];
      if (list[+idx]) list[+idx].status = t.value;
      st().setMeta(id, {contacts: list});
      openDrawer(id);
      return;
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'outreach-body') updateOutreachCount();
  });

  document.addEventListener('submit', e => {
    if (e.target.id === 'bulk-tag-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const prio = fd.get('priority');
      const addTags = fd.getAll('tags');
      const newTag = String(fd.get('newTag') || '').trim().slice(0, 24);
      if (newTag) addTags.push(newTag);
      const ids = filtered().map(({j}) => j.id).filter(id => S.selected.has(id));
      const before = window.VP?.ux?.snapAll();
      ids.forEach(id => {
        const patch = {};
        if (prio !== '__keep__') patch.priority = prio;
        if (addTags.length) patch.tags = [...new Set([...(st().getMeta(id).tags || []), ...addTags])];
        st().setMeta(id, patch);
      });
      if (window.VP?.ux) VP.ux.pushUndo(`Tag/priority ${plural(ids.length, 'role')}`, before, VP.ux.snapAll());
      $('#modal').close();
      render();
      toast(`Updated tags/priority on ${plural(ids.length, 'role')}.`);
      return;
    }
    if (e.target.id === 'contact-add-form') {
      e.preventDefault();
      const id = e.target.dataset.roleId;
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      if (!name) return;
      const list = [...(st().getMeta(id).contacts || [])];
      list.push({name, role: fd.get('role'), channel: String(fd.get('channel') || '').trim(), status: fd.get('status') || 'To Reach', lastContact: today()});
      st().setMeta(id, {contacts: list});
      openDrawer(id);
      toast(`Added contact ${name}.`);
      return;
    }
    if (e.target.id === 'interview-add-form') {
      e.preventDefault();
      const id = e.target.dataset.roleId;
      const fd = new FormData(e.target);
      const list = [...(st().getMeta(id).interviews || [])];
      list.push({stage: fd.get('stage'), date: fd.get('date') || today(), interviewer: String(fd.get('interviewer') || '').trim(), outcome: fd.get('outcome') || 'Scheduled', notes: String(fd.get('notes') || '').trim()});
      list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      st().setMeta(id, {interviews: list});
      openDrawer(id);
      render();
      toast('Interview round added.');
      return;
    }
  });

  /* ---------------------------------------------------------------- #16 Prep Checklist */
  const DEFAULT_CHECKLIST = [
    'Tailored resume for role',
    'Checked referral / warm intro',
    'Submitted application',
    'Messaged recruiter on LinkedIn',
    'Researched hiring manager',
    'Prepared case study / narrative',
  ];

  function ensureChecklist(id) {
    const existing = st().getMeta(id).checklist;
    if (Array.isArray(existing) && existing.length) return existing.map(c => ({...c}));
    return DEFAULT_CHECKLIST.map(text => ({text, done: false}));
  }

  /* ---------------------------------------------------------------- #18 Compensation Helpers */
  const totalCTC = c => !c ? 0 : (+c.fixed || 0) + (+c.variable || 0) + (+c.equity || 0);

  function openCompCompare() {
    const items = Object.entries(st().ext.meta).filter(([id, m]) => markOf(id) !== 'skip' && m.comp && totalCTC(m.comp) > 0).map(([id, m]) => {
      const j = S.jobs.find(x => x.id === id);
      const snap = S.track[id]?.snap;
      return {id, title: j?.title || snap?.title || 'Role', company: j?.company || snap?.company || '', comp: m.comp, total: totalCTC(m.comp)};
    }).sort((a, b) => b.total - a.total);
    openModal('Compensation & offer comparison', 'All amounts in ₹ Lakhs per annum (LPA).', items.length ? `
      <div class="tablewrap"><table><thead><tr><th>Role</th><th class="num">Fixed</th><th class="num">Variable</th><th class="num">Equity/yr</th><th class="num">Total CTC</th><th>Buyout / Notes</th></tr></thead><tbody>
        ${items.map(x => `<tr><td><button type="button" class="linkish" data-open="${esc(x.id)}">${esc(x.title)}</button><div class="sub">${esc(x.company)}</div></td><td class="num">${esc(x.comp.fixed || 0)}L</td><td class="num">${esc(x.comp.variable || 0)}L</td><td class="num">${esc(x.comp.equity || 0)}L</td><td class="num"><b>₹ ${x.total.toFixed(1)}L</b></td><td class="sub">${esc([x.comp.buyout, x.comp.notes].filter(Boolean).join(' · ') || '—')}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="sub">No compensation estimates entered yet. Open any role → Prep & Pipeline tab to enter numbers.</p>', true);
  }

  /* ---------------------------------------------------------------- #19 Next Interview Helper */
  function nextInterview(id) {
    const list = st().getMeta(id).interviews || [];
    return list.filter(r => r.date && r.date >= today() && r.outcome !== 'Rejected').sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  }

  /* ---------------------------------------------------------------- #20 Outreach Generator */
  const BUILTIN_TEMPLATES = [
    {
      id: 'recruiter-inmail',
      label: 'Recruiter InMail',
      body: 'Hi, I noticed the {{title}} opening at {{company}} ({{city}}). I bring {{years}} years of senior analytics leadership with hands-on strength in {{matchingTools}}. Would welcome a brief chat on how I can support your {{function}} agenda.',
    },
    {
      id: 'warm-referral',
      label: 'Warm Referral Ask',
      body: 'Hi — hope you are doing well. I saw {{company}} is hiring a {{title}} in {{city}}. Given my experience across {{tools}} and {{function}}, I believe it is a strong match. Would you be comfortable sharing a referral or pointing me to the hiring team?',
    },
    {
      id: 'hm-pitch',
      label: 'Hiring Manager Pitch',
      body: 'Hi, I am reaching out regarding the {{level}} role — {{title}} at {{company}}. My background combines {{function}} delivery with {{tools}} at scale. Happy to share a short 2-bullet summary of comparable transformations I have led.',
    },
    {
      id: 'follow-up',
      label: 'Follow-Up Nudge',
      body: 'Hi, following up on my application for {{title}} at {{company}} ({{city}}). I remain very interested in the scope around {{tools}} and would be glad to connect at your convenience.',
    },
  ];
  const allTemplates = () => [...BUILTIN_TEMPLATES, ...(st().ext.templates || [])];

  function interpolate(tpl, j) {
    const p = S.profile || {};
    const match = (p.tools || []).filter(t => j.tools.includes(t));
    const map = {
      title: j.title,
      company: j.company,
      city: cityList(j).join(', ') || j.city || 'India',
      level: j.level || 'senior',
      function: j.function || 'Analytics',
      tools: (j.tools || []).join(', ') || 'analytics tools',
      matchingTools: match.length ? match.join(', ') : (j.tools || []).slice(0, 3).join(', ') || 'Python, SQL',
      years: p.years || '12+',
    };
    return String(tpl || '').replace(/\{\{(\w+)\}\}/g, (_, k) => map[k] ?? '');
  }

  function updateOutreachCount() {
    const ta = $('#outreach-body'), el = $('#outreach-char-count');
    if (!ta || !el) return;
    const len = ta.value.length;
    el.innerHTML = `${len} chars · ${len <= 300 ? '<span class="tag good">Fits 300-char LinkedIn note</span>' : '<span class="tag warn">Over 300-char invite note (use InMail / email)</span>'}`;
  }

  /* ---------------------------------------------------------------- Drawer Inner Tabs & Views */
  const SUB_STATUSES = ['', 'Resume Sent', 'Recruiter Screen', 'Phone Screen', 'Case Round', 'Final Panel', 'Verbal Offer'];
  const CLOSE_REASONS = ['', 'No Response', 'Role Closed', 'Comp Mismatch', 'Rejected - Screen', 'Rejected - Panel', 'Withdrew', 'Accepted Elsewhere'];

  function renderDrawerTabs(id) {
    const cur = st().ext.drawerTab || 'overview';
    const m = st().getMeta(id);
    const prepCount = (m.contacts?.length || 0) + (m.interviews?.length || 0) + (m.checklist?.filter(c => c.done).length || 0);
    const tabs = [
      ['overview', 'Overview'],
      ['prep', `Prep & Pipeline${prepCount ? ` (${prepCount})` : ''}`],
      ['outreach', 'Outreach'],
      ['scorelab', 'Score Lab'],
    ];
    return `<nav class="d-tabs" role="tablist" aria-label="Role sections">${tabs.map(([k, l]) => `<button type="button" class="d-tab" role="tab" aria-selected="${cur === k}" data-drawer-tab="${esc(k)}" data-testid="drawer-tab-${esc(k)}">${esc(l)}</button>`).join('')}</nav>`;
  }

  function renderPrepTab(j) {
    const id = j.id, m = st().getMeta(id);
    const chk = ensureChecklist(id);
    const done = chk.filter(c => c.done).length;
    const pct = chk.length ? Math.round(100 * done / chk.length) : 0;
    const contacts = m.contacts || [];
    const comp = m.comp || {};
    const ctc = totalCTC(comp);
    const interviews = m.interviews || [];
    const stage = markOf(id);

    return `<div style="display:grid;gap:16px" data-testid="drawer-prep-panel">
      <div class="panel pad">
        <div class="head"><h3 class="h3">Pipeline stage details</h3></div>
        <div class="form-grid" style="margin-top:8px">
          <label>Sub-status<select data-sub-status="${esc(id)}" data-testid="select-sub-status">${SUB_STATUSES.map(s => `<option value="${esc(s)}"${(m.subStatus || '') === s ? ' selected' : ''}>${s || 'None'}</option>`).join('')}</select></label>
          <label>Closure reason${stage === 'rejected' ? '' : ' (if closed)'}<select data-close-reason="${esc(id)}" data-testid="select-close-reason">${CLOSE_REASONS.map(r => `<option value="${esc(r)}"${(m.closeReason || '') === r ? ' selected' : ''}>${r || '—'}</option>`).join('')}</select></label>
        </div>
      </div>

      <div class="panel pad">
        <div class="head"><h3 class="h3">Application prep checklist</h3><span class="sub" data-testid="checklist-progress">${done}/${chk.length} (${pct}%)</span></div>
        <div class="progress-bar"><i style="width:${pct}%"></i></div>
        <div class="check-list" style="margin-top:10px">
          ${chk.map((c, i) => `<div class="check-item${c.done ? ' done' : ''}"><input type="checkbox" data-chk-toggle="${esc(id)}:${i}" data-testid="chk-item-${i}"${c.done ? ' checked' : ''}><span style="flex:1">${esc(c.text)}</span><button type="button" class="btn ghost sm" data-chk-del="${esc(id)}:${i}" aria-label="Remove item">${ico('x')}</button></div>`).join('')}
        </div>
        <div style="display:flex;gap:6px;margin-top:8px">
          <input type="text" id="chk-new-input" placeholder="Add prep step…" maxlength="80" style="flex:1;min-height:32px">
          <button type="button" class="btn sm" data-chk-add="${esc(id)}" data-testid="chk-add-btn">Add</button>
        </div>
      </div>

      <div class="panel pad">
        <div class="head"><h3 class="h3">Contacts &amp; referrals (${contacts.length})</h3>
          <div class="links">
            ${ext('https://www.linkedin.com/search/results/people/?' + new URLSearchParams({keywords: `"${j.company}" "${j.function}" ("VP" OR "Director" OR "Head") India`}), 'Find HM ' + ico('out'), 'btn sm')}
            ${ext('https://www.linkedin.com/search/results/people/?' + new URLSearchParams({keywords: `${j.company} recruiter India`}), 'Recruiters ' + ico('out'), 'btn sm')}
          </div>
        </div>
        ${contacts.length ? `<div class="tablewrap" style="margin:10px 0"><table class="mini"><tbody>${contacts.map((c, i) => `<tr><td><b>${esc(c.name)}</b><div class="sub">${esc(c.role)}${c.channel ? ' · ' + (safeUrl(c.channel) ? ext(c.channel, 'Link') : esc(c.channel)) : ''}</div></td><td><select data-ct-status="${esc(id)}:${i}" style="min-height:28px;font-size:12px">${['To Reach', 'Messaged', 'Replied', 'Intro Made'].map(s => `<option${c.status === s ? ' selected' : ''}>${s}</option>`).join('')}</select></td><td><button type="button" class="btn ghost sm" data-ct-del="${esc(id)}:${i}">${ico('trash')}</button></td></tr>`).join('')}</tbody></table></div>` : ''}
        <form id="contact-add-form" data-role-id="${esc(id)}" class="form-grid" style="margin-top:10px">
          <label>Name<input type="text" name="name" required placeholder="Recruiter / referral name"></label>
          <label>Role<select name="role"><option>Recruiter</option><option>Hiring Manager</option><option>Referral</option><option>Executive Search</option></select></label>
          <label>LinkedIn URL or email<input type="text" name="channel" placeholder="https://linkedin.com/in/…"></label>
          <label>Status<select name="status"><option>To Reach</option><option>Messaged</option><option>Replied</option><option>Intro Made</option></select></label>
          <div class="full"><button type="submit" class="btn sm" data-testid="contact-add-btn">${ico('plus')} Add contact</button></div>
        </form>
      </div>

      <div class="panel pad">
        <div class="head"><h3 class="h3">Compensation worksheet (₹ LPA)</h3><span class="ctc-total" id="ctc-total-val">${ctc > 0 ? `₹ ${ctc.toFixed(1)} L` : '—'}</span></div>
        <div class="comp-grid" style="margin-top:10px">
          <label>Fixed (LPA)<input type="number" step="0.5" data-comp-field="${esc(id)}:fixed" data-testid="comp-fixed" value="${esc(comp.fixed || '')}"></label>
          <label>Variable / Bonus (LPA)<input type="number" step="0.5" data-comp-field="${esc(id)}:variable" data-testid="comp-variable" value="${esc(comp.variable || '')}"></label>
          <label>Annualized Equity (LPA)<input type="number" step="0.5" data-comp-field="${esc(id)}:equity" value="${esc(comp.equity || '')}"></label>
          <label>Notice buyout / Sign-on<input type="text" data-comp-field="${esc(id)}:buyout" value="${esc(comp.buyout || '')}" placeholder="e.g. 2 months"></label>
          <label class="full" style="grid-column:1/-1">Notes<input type="text" data-comp-field="${esc(id)}:notes" value="${esc(comp.notes || '')}" placeholder="Band, relocation, ESOP cliff…"></label>
        </div>
      </div>

      <div class="panel pad">
        <div class="head"><h3 class="h3">Interview rounds (${interviews.length})</h3>${interviews.length && window.VP?.data?.exportICS ? `<button type="button" class="btn sm" data-export-ics="${esc(id)}">${ico('calendar')} .ics</button>` : ''}</div>
        ${interviews.length ? `<div class="timeline" style="margin:12px 0">${interviews.map((iv, i) => `<div class="tl-item"><div class="head"><b>${esc(iv.stage)}</b><span class="sub">${esc(iv.date)}${iv.interviewer ? ' · ' + esc(iv.interviewer) : ''}</span></div>${iv.notes ? `<p class="sub" style="margin-top:4px">${esc(iv.notes)}</p>` : ''}<div class="links" style="margin-top:6px"><select data-iv-outcome="${esc(id)}:${i}" style="min-height:28px;font-size:12px">${['Scheduled', 'Passed', 'Waiting', 'Rejected'].map(o => `<option${iv.outcome === o ? ' selected' : ''}>${o}</option>`).join('')}</select><button type="button" class="btn ghost sm" data-iv-del="${esc(id)}:${i}">${ico('trash')}</button></div></div>`).join('')}</div>` : ''}
        <form id="interview-add-form" data-role-id="${esc(id)}" class="form-grid" style="margin-top:10px">
          <label>Stage<select name="stage"><option>Screening</option><option>HM Technical</option><option>Case Study</option><option>Panel</option><option>Executive</option><option>HR / Offer</option></select></label>
          <label>Date<input type="date" name="date" value="${esc(today())}"></label>
          <label>Interviewer<input type="text" name="interviewer" placeholder="Name / title"></label>
          <label>Outcome<select name="outcome"><option>Scheduled</option><option>Passed</option><option>Waiting</option><option>Rejected</option></select></label>
          <label class="full">Notes<input type="text" name="notes" placeholder="Topics, questions, feedback…"></label>
          <div class="full"><button type="submit" class="btn sm" data-testid="interview-add-btn">${ico('plus')} Add round</button></div>
        </form>
      </div>
    </div>`;
  }

  function renderOutreachTab(j) {
    const tpls = allTemplates();
    const initial = interpolate(tpls[0].body, j);
    const len = initial.length;
    return `<div class="panel pad" style="display:grid;gap:12px" data-testid="drawer-outreach-panel">
      <div class="head"><h3 class="h3">Outreach &amp; cover-note generator</h3></div>
      <div class="chips">${tpls.map((t, i) => `<button type="button" class="chip" data-tpl-pick="${esc(j.id)}:${esc(t.id)}" aria-pressed="${i === 0}">${esc(t.label)}</button>`).join('')}</div>
      <textarea id="outreach-body" data-testid="outreach-body" rows="6">${esc(initial)}</textarea>
      <div id="outreach-char-count" class="sub">${len} chars · ${len <= 300 ? '<span class="tag good">Fits 300-char LinkedIn note</span>' : '<span class="tag warn">Over 300-char invite note (use InMail / email)</span>'}</div>
      <div class="links">
        <button type="button" class="btn sm primary" data-outreach-copy="1" data-testid="outreach-copy">${ico('copy')} Copy message</button>
        ${ext('https://www.linkedin.com/search/results/people/?' + new URLSearchParams({keywords: `${j.company} recruiter India`}), 'Open recruiter search ' + ico('out'), 'btn sm')}
      </div>
      <div style="display:flex;gap:6px;padding-top:8px;border-top:1px solid var(--border)">
        <input type="text" id="tpl-save-name" placeholder="Save edited draft as template…" maxlength="40" style="flex:1;min-height:32px">
        <button type="button" class="btn sm" data-outreach-save-tpl="${esc(j.id)}">Save template</button>
      </div>
      ${st().ext.templates.length ? `<div class="chips">${st().ext.templates.map(t => `<span class="chip on">${esc(t.label)} <button type="button" data-tpl-del="${esc(t.id)}" aria-label="Delete template">${ico('x')}</button></span>`).join('')}</div>` : ''}
    </div>`;
  }

  function renderScoreLabTab(j) {
    if (window.VP?.analytics?.renderSimulatorInline) return VP.analytics.renderSimulatorInline(j.id);
    return '<div class="panel pad"><p class="sub">Score simulator loads with the Analytics module.</p></div>';
  }

  /* ---------------------------------------------------------------- #23 Stale Application Alerts */
  const STALE_DAYS = {saved: 3, applied: 10, interview: 7};
  function daysInStage(t) {
    if (!t?.at) return 0;
    return Math.max(0, Math.floor((Date.now() - Date.parse(t.at)) / DAY));
  }
  function isStaleItem(t) {
    const lim = STALE_DAYS[t?.s];
    return !!(lim && daysInStage(t) > lim);
  }

  function renderTrackerCardMeta(t) {
    const m = st().getMeta(t.id);
    const out = [];
    if (m.priority && st().PRIO_LABEL[m.priority]) out.push(`<span class="tag ${st().PRIO_CLASS[m.priority]}">${st().PRIO_LABEL[m.priority]}</span>`);
    if (m.subStatus) out.push(`<span class="tag info" data-testid="badge-substatus">${esc(m.subStatus)}</span>`);
    if (t.s === 'rejected' && m.closeReason) out.push(`<span class="tag bad" data-testid="badge-closereason">${esc(m.closeReason)}</span>`);
    const nextIv = nextInterview(t.id);
    if (nextIv) out.push(`<span class="tag good">${ico('calendar')}${esc(nextIv.stage)} ${esc(nextIv.date.slice(5))}</span>`);
    const d = daysInStage(t);
    if (isStaleItem(t)) {
      out.push(`<span class="tag warn" data-testid="badge-stale">Stale · ${d}d</span>`);
    }
    if (Array.isArray(m.checklist) && m.checklist.length) {
      const done = m.checklist.filter(c => c.done).length;
      if (done > 0) out.push(`<span class="tag">${done}/${m.checklist.length} prep</span>`);
    }
    (m.tags || []).slice(0, 2).forEach(tag => out.push(`<span class="tag">${esc(tag)}</span>`));
    return out.join('');
  }

  /* ---------------------------------------------------------------- #25 Weekly Goals & Streak Bar */
  function weekStartISO() {
    const istNow = new Date(Date.now() + 5.5 * HOUR);
    const day = istNow.getUTCDay() || 7; // Mon=1..Sun=7
    const mon = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() - (day - 1)));
    return mon.toISOString().slice(0, 10);
  }

  function renderGoalsBar() {
    const ws = weekStartISO();
    const g = st().ext.goals || st().DEFAULT_GOALS;
    let apps = 0, saved = 0, outreach = 0;
    const activeDays = new Set();
    Object.values(S.track).forEach(t => {
      (t.log || []).forEach(([s, at]) => {
        if (!at) return;
        const d = new Date(Date.parse(at) + 5.5 * HOUR).toISOString().slice(0, 10);
        if (d >= ws) {
          activeDays.add(d);
          if (s === 'applied') apps++;
          if (s === 'saved') saved++;
        }
      });
    });
    Object.values(st().ext.meta).forEach(m => {
      (m.contacts || []).forEach(c => {
        if (c.lastContact && c.lastContact >= ws) { outreach++; activeDays.add(c.lastContact); }
      });
    });
    const card = (label, cur, target, key) => {
      const pct = target ? Math.min(100, Math.round(100 * cur / target)) : 0;
      return `<div class="goal-card"><div class="gt"><span>${esc(label)}</span><b>${cur} / ${target}</b></div><div class="progress-bar"><i style="width:${pct}%"></i></div><div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center"><span class="sub" style="font-size:11px">${pct}% this week</span><input type="number" min="1" max="200" value="${target}" data-goal-key="${key}" aria-label="${esc(label)} target" style="width:58px;min-height:24px;padding:2px 6px;font-size:11px"></div></div>`;
    };
    return `<div class="panel pad" data-testid="tracker-goals">
      <div class="head" style="margin-bottom:8px"><h3 class="h3">Weekly goals (since ${esc(ws)})</h3><span class="tag good">${activeDays.size} active day${activeDays.size === 1 ? '' : 's'} this week</span></div>
      <div class="goals-bar">
        ${card('Applications', apps, g.applications || 5, 'applications')}
        ${card('Outreach / Contacts', outreach, g.outreach || 10, 'outreach')}
        ${card('Roles Saved', saved, g.saved || 15, 'saved')}
      </div>
    </div>`;
  }

  /* ---------------------------------------------------------------- #21 & #22 Tracker Controls, Table & Agenda Views */
  function filterTrackerItems(items) {
    const f = st().ext.trackerF;
    const q = (f.q || '').trim().toLowerCase();
    return items.filter(t => {
      if (!t.s || t.s === 'skip') return false;
      const x = t.job || t.snap || {};
      const m = st().getMeta(t.id);
      if (f.priority && (m.priority || '') !== f.priority) return false;
      if (f.tag && !(m.tags || []).includes(f.tag)) return false;
      if (f.staleOnly && !isStaleItem(t)) return false;
      if (q && !`${x.title || ''} ${x.company || ''} ${t.note || ''} ${m.subStatus || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderTrackerFilterBar() {
    const f = st().ext.trackerF;
    const tv = st().ext.trackerView || 'board';
    return `<div class="filters" data-testid="tracker-filters">
      <div class="seg small" role="group" aria-label="Tracker layout">
        ${[['board', 'Board'], ['table', 'Table'], ['agenda', 'Agenda']].map(([v, l]) => `<button type="button" data-tview="${v}" data-testid="tracker-view-${v}" aria-pressed="${tv === v}">${l}</button>`).join('')}
      </div>
      <input type="search" id="tr-q" placeholder="Filter tracked roles…" value="${esc(f.q || '')}" style="min-height:36px;flex:1 1 180px">
      <select data-tf="priority" aria-label="Priority filter" style="min-height:36px">${options([['high', 'P1 · High'], ['med', 'P2 · Med'], ['low', 'P3 · Low']], f.priority || '', 'Any priority')}</select>
      <select data-tf="tag" aria-label="Tag filter" style="min-height:36px">${options(st().getAllTags(), f.tag || '', 'Any tag')}</select>
      <label class="check"><input type="checkbox" data-tf-chk="staleOnly"${f.staleOnly ? ' checked' : ''}>Stale only</label>
    </div>`;
  }

  function renderTrackerTable(items) {
    const sel = st().ext.trackerSelected;
    const sort = st().ext.trackerSort;
    const vals = {
      stage: t => STAGES.findIndex(s => s[0] === t.s),
      company: t => (t.job?.company || t.snap?.company || '').toLowerCase(),
      score: t => t.job ? live(t.job).total : (t.snap?.score || 0),
      days: t => daysInStage(t),
      follow: t => t.follow || '9999-99-99',
      ctc: t => totalCTC(st().getMeta(t.id).comp),
    };
    const fn = vals[sort.key] || vals.follow;
    const sorted = [...items].sort((a, b) => (fn(a) < fn(b) ? -1 : fn(a) > fn(b) ? 1 : 0) * sort.dir);
    const th = (k, l, num) => `<th${num ? ' class="num"' : ''}><button type="button" data-tsort="${k}">${l}${sort.key === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
    return `<div class="bulk-actions" style="margin-bottom:8px">
      <span class="sub">${sel.size} selected</span>
      <button type="button" class="btn sm" data-tbulk="applied"${!sel.size ? ' disabled' : ''}>→ Applied</button>
      <button type="button" class="btn sm" data-tbulk="interview"${!sel.size ? ' disabled' : ''}>→ Interview</button>
      <button type="button" class="btn sm" data-tbulk="rejected"${!sel.size ? ' disabled' : ''}>→ Closed</button>
      <button type="button" class="btn sm" data-tbulk-follow="+1"${!sel.size ? ' disabled' : ''}>Follow-up +1d</button>
      <button type="button" class="btn sm ghost" data-tbulk="clear"${!sel.size ? ' disabled' : ''}>Clear</button>
    </div>
    <div class="tablewrap" data-testid="tracker-table"><table><thead><tr><th></th>${th('stage', 'Stage')}<th>Role</th>${th('company', 'Company')}${th('score', 'Score', true)}${th('days', 'Days', true)}${th('ctc', 'CTC', true)}${th('follow', 'Follow-up')}<th>Status / Tags</th></tr></thead><tbody>
      ${sorted.length ? sorted.map(t => {
        const x = t.job || t.snap || {}, m = st().getMeta(t.id), ctc = totalCTC(m.comp);
        return `<tr>
          <td><input type="checkbox" data-tsel="${esc(t.id)}"${sel.has(t.id) ? ' checked' : ''} aria-label="Select ${esc(x.title || '')}"></td>
          <td>${markSel(t.id, x.title || '')}</td>
          <td><button type="button" class="linkish" data-open="${esc(t.id)}">${esc(x.title || 'Untitled')}</button></td>
          <td>${esc(x.company || '')}</td>
          <td class="num">${t.job ? live(t.job).total : (x.score || '—')}</td>
          <td class="num">${daysInStage(t)}d${isStaleItem(t) ? ' <span class="tag warn">Stale</span>' : ''}</td>
          <td class="num">${ctc > 0 ? `₹${ctc.toFixed(1)}L` : '—'}</td>
          <td class="nowrap">${t.follow ? esc(t.follow) : '<span class="muted">—</span>'} <button type="button" class="btn ghost sm" data-bump-follow="${esc(t.id)}" title="Set follow-up to tomorrow">+1d</button></td>
          <td><div class="tags">${renderTrackerCardMeta(t)}</div></td>
        </tr>`;
      }).join('') : '<tr><td colspan="9" class="empty">No tracked roles match these filters.</td></tr>'}
    </tbody></table></div>`;
  }

  function renderTrackerAgenda(items) {
    const td = today(), week = addDays(7);
    const groups = [
      ['Overdue', items.filter(t => t.follow && t.follow < td), 'warn'],
      ['Due Today', items.filter(t => t.follow === td), 'good'],
      ['Next 7 Days', items.filter(t => t.follow && t.follow > td && t.follow <= week), 'info'],
      ['Upcoming Later', items.filter(t => t.follow && t.follow > week), ''],
      ['No Follow-Up Scheduled', items.filter(t => !t.follow), ''],
    ];
    return `<div style="display:grid;gap:14px" data-testid="tracker-agenda">
      ${groups.map(([lbl, list, cls]) => `<div class="panel pad"><div class="head" style="margin-bottom:8px"><h3 class="h3">${esc(lbl)}</h3><span class="tag ${cls}">${list.length}</span></div>
        ${list.length ? `<div class="agenda-group">${list.map(t => {
          const x = t.job || t.snap || {};
          return `<div class="agenda-row"><div><button type="button" class="linkish" data-open="${esc(t.id)}">${esc(x.title || 'Untitled')}</button><div class="sub">${esc(x.company || '')} · ${esc(markName(t.s))}${t.follow ? ' · Due ' + esc(t.follow) : ''}</div></div>
            <div class="links">${renderTrackerCardMeta(t)}<button type="button" class="btn sm" data-bump-follow="${esc(t.id)}">+1d</button><button type="button" class="btn sm" data-snooze="${esc(t.id)}:3">Snooze 3d</button></div></div>`;
        }).join('')}</div>` : '<p class="sub">Nothing here.</p>'}
      </div>`).join('')}
    </div>`;
  }

  function renderSnoozedTrackerSection() {
    const entries = Object.entries(st().ext.snooze || {}).filter(([id]) => markOf(id) !== 'skip');
    if (!entries.length) return '';
    return `<details class="fold" data-testid="tracker-snoozed"><summary>Snoozed <span>${plural(entries.length, 'role')}</span></summary><div class="tablewrap"><table><tbody>${entries.map(([id, sn]) => `<tr><td><b>${esc(sn.title || id)}</b><div class="sub">${esc(sn.company || '')} · until ${esc(sn.until)}</div></td><td style="text-align:right"><button type="button" class="btn sm" data-unsnooze="${esc(id)}">Wake now</button></td></tr>`).join('')}</tbody></table></div></details>`;
  }

  /* ---------------------------------------------------------------- Tracker events */
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.tview) { st().ext.trackerView = d.tview; render(); return; }
    if (d.tsort) {
      const cur = st().ext.trackerSort;
      st().ext.trackerSort = cur.key === d.tsort ? {key: d.tsort, dir: -cur.dir} : {key: d.tsort, dir: 1};
      render();
      return;
    }
    if (d.bumpFollow) {
      setTrackField(d.bumpFollow, 'follow', addDays(1));
      render();
      toast('Follow-up moved to tomorrow.');
      return;
    }
    if (d.tbulk) {
      const ids = [...st().ext.trackerSelected];
      st().ext.trackerSelected.clear();
      if (d.tbulk !== 'clear' && ids.length) markMany(ids, d.tbulk);
      else render();
      return;
    }
    if (d.tbulkFollow) {
      const ids = [...st().ext.trackerSelected];
      const dt = addDays(1);
      ids.forEach(id => setTrackField(id, 'follow', dt));
      st().ext.trackerSelected.clear();
      render();
      toast(`Set follow-up to ${dt} on ${plural(ids.length, 'role')}.`);
      return;
    }
  });

  document.addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (d.tf) { st().ext.trackerF[d.tf] = t.value; render(); return; }
    if (d.tfChk) { st().ext.trackerF[d.tfChk] = t.checked; render(); return; }
    if (d.tsel) { t.checked ? st().ext.trackerSelected.add(d.tsel) : st().ext.trackerSelected.delete(d.tsel); render(); return; }
    if (d.goalKey) { st().ext.goals[d.goalKey] = Math.max(1, +t.value || 1); st().saveExt('goals'); setTimeout(() => render(), 0); return; }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'tr-q') {
      st().ext.trackerF.q = e.target.value;
      clearTimeout(S._trq);
      S._trq = setTimeout(() => {
        const pos = e.target.selectionStart;
        render();
        const el = $('#tr-q');
        if (el) { el.focus(); el.setSelectionRange(pos, pos); }
      }, 150);
    }
  });

  document.addEventListener('keydown', e => {
    if (!_triage || !$('#modal')?.open || e.target.closest?.('input,textarea,select')) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); triageAct('save'); }
    else if (k === 'a') { e.preventDefault(); triageAct('applied'); }
    else if (k === 'x') { e.preventDefault(); triageAct('skip'); }
    else if (k === 'z') { e.preventDefault(); triageAct('snooze'); }
    else if (k === 'o') { e.preventDefault(); triageAct('open'); }
    else if (k === 'arrowright') { e.preventDefault(); triageAct('next'); }
    else if (k === 'arrowleft') { e.preventDefault(); triageAct('prev'); }
    else if (k === '1') { setPriority(_triage.queue[_triage.idx], 'high'); renderTriage(); }
    else if (k === '2') { setPriority(_triage.queue[_triage.idx], 'med'); renderTriage(); }
    else if (k === '3') { setPriority(_triage.queue[_triage.idx], 'low'); renderTriage(); }
  });

  window.VP.workflow = {
    renderRoleMetaBadges,
    renderMetaControls,
    renderShortlistNotes,
    renderDrawerTabs,
    renderPrepTab,
    renderOutreachTab,
    renderScoreLabTab,
    renderTrackerCardMeta,
    renderGoalsBar,
    renderTrackerFilterBar,
    filterTrackerItems,
    renderTrackerTable,
    renderTrackerAgenda,
    renderSnoozedTrackerSection,
    daysInStage,
    isStaleItem,
    setPriority,
    toggleTag,
    snoozeRole,
    unsnoozeRole,
    toggleWatch,
    toggleMute,
    openMutedManager,
    openTriage,
    openBulkTagModal,
    openCompCompare,
    renderCompare,
    ensureChecklist,
    totalCTC,
    nextInterview,
    getSnoozeDueList,
    getActiveSnoozeCount,
    SUB_STATUSES,
    CLOSE_REASONS,
  };
})();
