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
    return Object.entries(st().ext.snooze).filter(([, s]) => s?.until && s.until <= today()).map(([id, s]) => ({id, ...s}));
  }

  function getActiveSnoozeCount() {
    return Object.keys(st().ext.snooze).filter(id => st().isSnoozedActive(id)).length;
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
    const mutedRoles = st().ext.blocklist.length ? base().filter(({j, L}) => !L.excluded && st().isMuted(j.company)).length : 0;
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
    if (!j) { _triage.idx++; return renderTriage(); }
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
    if (act === 'prev') { _triage.idx = Math.max(0, _triage.idx - 1); return renderTriage(); }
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
    setPriority,
    toggleTag,
    snoozeRole,
    unsnoozeRole,
    toggleWatch,
    toggleMute,
    openMutedManager,
    openTriage,
    openBulkTagModal,
    renderCompare,
    getSnoozeDueList,
    getActiveSnoozeCount,
  };
})();
