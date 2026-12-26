/* VP & Director Dashboard: Batch 1 — Advanced Search, Highlighting, Active Pills, Multi-Facets & Smart Presets */
'use strict';

(function () {
  const st = () => window.VP.state;

  const PRESETS = [
    {
      id: 'hidden-gems',
      label: 'Hidden gems',
      desc: 'Score 80+ with under 50 applicants',
      apply() {
        S.f = {...blankFilters(), window: S.f.window || 0, minScore: '80', maxApplicants: '50'};
      },
    },
    {
      id: 'verified-banks',
      label: 'Verified targets',
      desc: 'Verified fresh roles at target employers',
      apply() {
        S.f = {...blankFilters(), window: 30, verified: true, target: true};
      },
    },
    {
      id: 'flex-senior',
      label: 'Hybrid or Remote',
      desc: 'Roles mentioning hybrid or remote work',
      apply() {
        S.f = {...blankFilters(), window: 0, q: 'mode:remote OR mode:hybrid'};
      },
    },
    {
      id: 'high-fit',
      label: 'High fit (75%+)',
      desc: 'Roles matching 75%+ of your saved profile',
      apply() {
        if (!S.profile) {
          toast('Set your profile first to filter by My fit.');
          openProfile();
          return false;
        }
        S.f = {...blankFilters(), window: 0, minFit: '75'};
      },
    },
    {
      id: 'salary-listed',
      label: 'Salary listed',
      desc: 'Roles disclosing compensation',
      apply() {
        S.f = {...blankFilters(), window: 0, hasSalary: true};
      },
    },
    {
      id: 'multi-platform',
      label: 'Multi-platform',
      desc: 'Seen across 2 or more sources',
      apply() {
        S.f = {...blankFilters(), window: 0, multiSource: true};
      },
    },
  ];

  // Cache parsed query to keep filtering fast across hundreds/thousands of roles.
  let _lastRaw = null, _lastParsed = null;

  function tokenize(raw) {
    const out = [];
    const re = /(-?"[^"]*"|\/(?:\\.|[^/\\])+\/[gimsuy]*|[a-zA-Z]+:"[^"]*"|-[a-zA-Z]+:"[^"]*"|\S+)/g;
    let m;
    while ((m = re.exec(raw))) out.push(m[1]);
    return out;
  }

  function parseQuery(raw) {
    const str = String(raw || '').trim();
    if (str === _lastRaw && _lastParsed) return _lastParsed;
    _lastRaw = str;
    if (!str) return (_lastParsed = {empty: true, groups: [], highlightTerms: [], regexes: []});

    const tokens = tokenize(str);
    // Split top-level OR groups while respecting simple left-to-right boolean logic: A B OR C -> (A && B) || C
    const groups = [[]];
    const highlightTerms = [];
    const regexes = [];

    for (let i = 0; i < tokens.length; i++) {
      let tok = tokens[i];
      if (tok === 'OR' || tok === '||') {
        if (groups[groups.length - 1].length) groups.push([]);
        continue;
      }
      if (tok === 'AND' || tok === '&&') continue;

      let neg = false;
      if (tok.startsWith('-') && tok.length > 1 && !/^-\d/.test(tok)) {
        neg = true;
        tok = tok.slice(1);
      }

      // Regex token: /pattern/flags
      const rxMatch = /^\/((?:\\.|[^/\\])+)\/([imsuy]*)$/.exec(tok);
      if (rxMatch) {
        try {
          const flags = rxMatch[2].includes('i') ? rxMatch[2] : rxMatch[2] + 'i';
          const rx = new RegExp(rxMatch[1], flags);
          groups[groups.length - 1].push({kind: 'regex', rx, neg});
          if (!neg) regexes.push(new RegExp(rxMatch[1], flags.includes('g') ? flags : flags + 'g'));
          continue;
        } catch (e) { /* fall through as literal text */ }
      }

      // Field predicate: key:value
      const fMatch = /^([a-zA-Z]+):(.+)$/.exec(tok);
      if (fMatch) {
        const key = fMatch[1].toLowerCase();
        const valRaw = fMatch[2].replace(/^"(.*)"$/, '$1');
        const validKeys = new Set(['company', 'title', 'city', 'tool', 'level', 'func', 'tier', 'score', 'fit', 'applicants', 'salary', 'repost', 'tag', 'priority', 'mode', 'platform']);
        if (validKeys.has(key)) {
          groups[groups.length - 1].push({kind: 'field', key, val: valRaw.toLowerCase(), rawVal: valRaw, neg});
          if (!neg && ['company', 'title', 'city', 'tool', 'level', 'func', 'mode'].includes(key) && valRaw.length >= 2) {
            highlightTerms.push(valRaw);
          }
          continue;
        }
      }

      const phrase = tok.replace(/^"(.*)"$/, '$1');
      if (phrase) {
        groups[groups.length - 1].push({kind: 'text', val: phrase.toLowerCase(), rawVal: phrase, neg});
        if (!neg && phrase.length >= 2) highlightTerms.push(phrase);
      }
    }

    const cleanGroups = groups.filter(g => g.length);
    return (_lastParsed = {
      empty: !cleanGroups.length,
      groups: cleanGroups,
      highlightTerms: [...new Set(highlightTerms)].sort((a, b) => b.length - a.length),
      regexes,
    });
  }

  function cmpNum(actual, expr) {
    if (actual == null || Number.isNaN(actual)) return false;
    const m = /^(>=|<=|>|<|=)?\s*(\d+(?:\.\d+)?)$/.exec(expr.trim());
    if (!m) return false;
    const op = m[1] || '>=', target = +m[2];
    if (op === '>') return actual > target;
    if (op === '>=') return actual >= target;
    if (op === '<') return actual < target;
    if (op === '<=') return actual <= target;
    return Math.round(actual) === Math.round(target);
  }

  function jobSearchText(j) {
    return `${j.title} ${j.company} ${j.company_raw || ''} ${(j.locations || [j.location]).join(' ')} ${cityList(j).join(' ')} ${j.level} ${j.function} ${j.tools.join(' ')}`.toLowerCase();
  }

  function evalClause(c, j, L, fullText) {
    let ok = false;
    if (c.kind === 'text') {
      ok = fullText.includes(c.val);
    } else if (c.kind === 'regex') {
      ok = c.rx.test(fullText);
    } else if (c.kind === 'field') {
      const v = c.val;
      const meta = st().getMeta(j.id);
      switch (c.key) {
        case 'company': ok = `${j.company} ${j.company_raw || ''}`.toLowerCase().includes(v); break;
        case 'title': ok = (j.title || '').toLowerCase().includes(v); break;
        case 'city': ok = cityList(j).join(' ').toLowerCase().includes(v) || (j.location || '').toLowerCase().includes(v); break;
        case 'tool': ok = (j.tools || []).some(t => t.toLowerCase().includes(v)); break;
        case 'level': ok = (j.level || '').toLowerCase().includes(v); break;
        case 'func': ok = (j.function || '').toLowerCase().includes(v); break;
        case 'tier': ok = (j.tier || '').toLowerCase() === v || (L.band || '').toLowerCase().replace(' ', '') === v.replace(' ', '') || (L.band || '').toLowerCase() === v; break;
        case 'mode': ok = (j.work_mode || 'Not stated').toLowerCase().includes(v); break;
        case 'platform': ok = (j.platforms || []).some(p => p.toLowerCase().includes(v) || pname(p).toLowerCase().includes(v)); break;
        case 'score': ok = cmpNum(L.total, v); break;
        case 'fit': ok = cmpNum(L.fit, v); break;
        case 'applicants': ok = cmpNum(j.applicants_n, v); break;
        case 'salary': ok = (v === 'yes' || v === 'true' || v === '1') ? !!(j.salary && String(j.salary).trim()) : !(j.salary && String(j.salary).trim()); break;
        case 'repost': ok = (v === 'yes' || v === 'true' || v === '1') ? !!j.reposted : !j.reposted; break;
        case 'tag': ok = (meta.tags || []).some(t => t.toLowerCase().includes(v)); break;
        case 'priority': {
          const p = (meta.priority || '').toLowerCase();
          const map = {p1: 'high', p2: 'med', p3: 'low', medium: 'med'};
          ok = p === (map[v] || v);
          break;
        }
      }
    }
    return c.neg ? !ok : ok;
  }

  function matchesQuery(j, L, raw) {
    const parsed = parseQuery(raw);
    if (parsed.empty) return true;
    const text = jobSearchText(j);
    return parsed.groups.some(group => group.every(c => evalClause(c, j, L, text)));
  }

  function highlight(text, raw = S.f?.q) {
    const s = String(text ?? '');
    if (!raw || !s) return esc(s);
    const parsed = parseQuery(raw);
    if (!parsed.highlightTerms.length && !parsed.regexes.length) return esc(s);
    const escapedTerms = parsed.highlightTerms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const parts = [];
    if (escapedTerms.length) parts.push(...escapedTerms);
    parsed.regexes.forEach(rx => { if (rx.source && rx.source !== '(?:)') parts.push(`(?:${rx.source})`); });
    if (!parts.length) return esc(s);
    let combined;
    try { combined = new RegExp(`(${parts.join('|')})`, 'gi'); } catch (e) { return esc(s); }
    let out = '', last = 0, m, guard = 0;
    while ((m = combined.exec(s)) && guard++ < 80) {
      if (!m[0]) { combined.lastIndex++; continue; }
      out += esc(s.slice(last, m.index)) + '<mark class="hl-match">' + esc(m[0]) + '</mark>';
      last = m.index + m[0].length;
    }
    return out + esc(s.slice(last));
  }

  function extraFacetMatch(j, L, f) {
    if (f.excludeTools?.size && [...f.excludeTools].some(t => j.tools.includes(t))) return false;
    if (f.minScore && L.total < +f.minScore) return false;
    if (f.minFit && (L.fit == null || L.fit < +f.minFit)) return false;
    if (f.maxApplicants && (j.applicants_n == null || j.applicants_n > +f.maxApplicants)) return false;
    if (f.hasSalary && !(j.salary && String(j.salary).trim())) return false;
    if (f.freshState && L.fs.k !== f.freshState) return false;
    if (f.multiSource && (j.platforms || []).length < 2) return false;
    if (f.tag && !st().getRoleTags(j.id).includes(f.tag)) return false;
    if (f.priority && st().getRolePriority(j.id) !== f.priority) return false;
    if (f.watchedOnly && !st().isWatched(j.company)) return false;
    if (f.unviewedOnly && st().isViewed(j.id)) return false;
    return true;
  }

  function renderActivePills() {
    const f = S.f;
    const pills = [];
    const add = (label, spec) => pills.push(`<span class="filter-pill"><span>${esc(label)}</span><button type="button" data-rm-filter="${esc(spec)}" aria-label="Remove ${esc(label)}">${ico('x')}</button></span>`);
    const defWin = st().getPref('defaultWindow', 30);
    if (f.window !== defWin) add(`Window: ${f.window ? (f.window >= 168 ? '7d' : f.window + 'h') : 'All'}`, 'window');
    if (f.q?.trim()) add(`Search: ${f.q.trim()}`, 'text:q');
    f.bands.forEach(b => add(b, 'band:' + b));
    f.tools.forEach(t => add(`${f.toolMode === 'any' ? 'Any tool: ' : 'Tool: '}${t}`, 'tool:' + t));
    if (f.toolMode === 'any' && f.tools.size > 1) add('Match ANY tool', 'toolMode');
    f.excludeTools?.forEach(t => add(`Not: ${t}`, 'xtool:' + t));
    if (f.category) add(`Category: ${f.category}`, 'text:category');
    if (f.city) add(`City: ${f.city}`, 'text:city');
    if (f.platform) add(`Platform: ${pname(f.platform)}`, 'text:platform');
    if (f.level) add(`Level: ${f.level}`, 'text:level');
    if (f.func) add(`Function: ${f.func}`, 'text:func');
    if (f.mode) add(`Mode: ${f.mode}`, 'text:mode');
    if (f.years) add(`≤ ${f.years} yrs`, 'text:years');
    if (f.company) add(`Employer: ${f.company}`, 'text:company');
    if (f.minScore) add(`Score ≥ ${f.minScore}`, 'text:minScore');
    if (f.minFit) add(`Fit ≥ ${f.minFit}%`, 'text:minFit');
    if (f.maxApplicants) add(`Applicants ≤ ${f.maxApplicants}`, 'text:maxApplicants');
    if (f.freshState) add(`Freshness: ${f.freshState}`, 'text:freshState');
    if (f.tag) add(`Tag: ${f.tag}`, 'text:tag');
    if (f.priority) add(`Priority: ${st().PRIO_LABEL[f.priority] || f.priority}`, 'text:priority');
    const flagLabels = {target: 'Target employers', verified: 'Verified fresh', onlyNew: 'New in 24h', isNew: 'New since visit', excluded: 'Show filtered-out', hasSalary: 'Has salary', multiSource: 'Multi-platform', watchedOnly: 'Watched employers', unviewedOnly: 'Unviewed only', showSnoozed: 'Show snoozed'};
    Object.entries(flagLabels).forEach(([k, l]) => { if (f[k]) add(l, 'flag:' + k); });
    if (!f.hideReposts) add('Showing reposts', 'hide:hideReposts');
    if (!f.hideDone) add('Showing applied/skipped', 'hide:hideDone');
    if (!pills.length) return '';
    return `<div class="active-pills" data-testid="active-filter-pills" role="region" aria-label="Active filters">${pills.join('')}<button type="button" class="linkish pills-clear" data-act="clear">Clear all</button></div>`;
  }

  function removeFilter(spec) {
    if (spec === 'window') S.f.window = st().getPref('defaultWindow', 30);
    else if (spec === 'toolMode') S.f.toolMode = 'all';
    else if (spec.startsWith('text:')) S.f[spec.slice(5)] = '';
    else if (spec.startsWith('band:')) S.f.bands.delete(spec.slice(5));
    else if (spec.startsWith('tool:')) S.f.tools.delete(spec.slice(5));
    else if (spec.startsWith('xtool:')) S.f.excludeTools.delete(spec.slice(6));
    else if (spec.startsWith('flag:')) S.f[spec.slice(5)] = false;
    else if (spec.startsWith('hide:')) S.f[spec.slice(5)] = true;
    refilter();
  }

  function renderMoreBoxExtras() {
    const f = S.f;
    const allTags = st().getAllTags();
    return `
      <div class="more-row">
        <div class="more-subhead">
          <h3 class="h3">Exclude these tools</h3>
          <div class="seg small" role="group" aria-label="Tool matching mode">
            <button type="button" data-tmode="all" aria-pressed="${f.toolMode !== 'any'}" title="Role must name every selected tool">Match ALL</button>
            <button type="button" data-tmode="any" aria-pressed="${f.toolMode === 'any'}" title="Role can name any selected tool">Match ANY</button>
          </div>
        </div>
        <div class="chips">${S.cfg.tools.map(t => `<button type="button" class="chip chip-neg" aria-pressed="${f.excludeTools?.has(t)}" data-xtool="${esc(t)}">${f.excludeTools?.has(t) ? '− ' : ''}${esc(t)}</button>`).join('')}</div>
      </div>
      <div class="filters more-facets" data-testid="more-facets">
        <select data-f="minScore" aria-label="Minimum score" data-testid="filter-min-score">${options([['90', 'Score 90+'], ['80', 'Score 80+ (Tier 1)'], ['70', 'Score 70+'], ['65', 'Score 65+ (Tier 2+)'], ['50', 'Score 50+']], f.minScore, 'Any score')}</select>
        <select data-f="minFit" aria-label="Minimum fit" data-testid="filter-min-fit">${options([['90', 'Fit 90%+'], ['75', 'Fit 75%+'], ['60', 'Fit 60%+'], ['50', 'Fit 50%+']], f.minFit, 'Any fit')}</select>
        <select data-f="maxApplicants" aria-label="Max applicants" data-testid="filter-max-applicants">${options([['25', '≤ 25 applicants'], ['50', '≤ 50 applicants'], ['100', '≤ 100 applicants'], ['200', '≤ 200 applicants']], f.maxApplicants, 'Any applicants')}</select>
        <select data-f="freshState" aria-label="Freshness state" data-testid="filter-fresh-state">${options([['verified', 'Verified fresh'], ['fresh', 'Fresh · one source'], ['portal', 'Portal date · verify'], ['relisted', 'Listed again'], ['recent', 'Recent (30–72h)'], ['older', 'Older (>72h)']], f.freshState, 'Any freshness')}</select>
        <select data-f="priority" aria-label="Priority" data-testid="filter-priority">${options([['high', 'P1 · High'], ['med', 'P2 · Medium'], ['low', 'P3 · Low']], f.priority, 'Any priority')}</select>
        <select data-f="tag" aria-label="Custom tag" data-testid="filter-tag">${options(allTags, f.tag, 'Any tag')}</select>
        <label class="check"><input type="checkbox" data-t="hasSalary" data-testid="toggle-has-salary"${f.hasSalary ? ' checked' : ''}>Salary listed</label>
        <label class="check"><input type="checkbox" data-t="multiSource" data-testid="toggle-multi-source"${f.multiSource ? ' checked' : ''}>2+ platforms</label>
        <label class="check"><input type="checkbox" data-t="watchedOnly" data-testid="toggle-watched-only"${f.watchedOnly ? ' checked' : ''}>Watched employers</label>
        <label class="check"><input type="checkbox" data-t="unviewedOnly" data-testid="toggle-unviewed-only"${f.unviewedOnly ? ' checked' : ''}>Unviewed only</label>
        <label class="check"><input type="checkbox" data-t="showSnoozed" data-testid="toggle-show-snoozed"${f.showSnoozed ? ' checked' : ''}>Show snoozed</label>
      </div>
      <div>
        <h3 class="h3">Smart presets</h3>
        <div class="chips" data-testid="smart-presets">${PRESETS.map(p => `<button type="button" class="chip preset-chip" data-preset="${esc(p.id)}" data-testid="preset-${esc(p.id)}" title="${esc(p.desc)}">${ico('zap')} ${esc(p.label)}</button>`).join('')}</div>
      </div>`;
  }

  function applyPreset(id) {
    const p = PRESETS.find(x => x.id === id);
    if (!p) return;
    if (p.apply() === false) return;
    S.moreFilters = extraFilterCount() > 0;
    S.tab = 'shortlist';
    refilter();
    toast(`Preset applied: ${p.label}`);
  }

  function openSearchHelp() {
    const examples = [
      ['"credit risk" python', 'Exact phrase plus term'],
      ['python OR sas', 'Match either tool or keyword'],
      ['-consulting -intern', 'Exclude terms'],
      ['company:citi score:>=75', 'Employer & score filter'],
      ['applicants:<50 salary:yes', 'Low competition with pay listed'],
      ['mode:remote OR mode:hybrid', 'Flexible work modes'],
      ['/risk|fraud/i', 'Regex matching'],
      ['priority:high tag:Dream', 'Filter by your priority & tag'],
    ];
    openModal('Search syntax', 'Click any example to run it immediately.', `
      <div class="search-help-list">
        ${examples.map(([q, d]) => `<button type="button" class="search-ex" data-apply-q="${esc(q)}"><code>${esc(q)}</code><span class="sub">${esc(d)}</span></button>`).join('')}
      </div>
      <p class="sub" style="margin-top:12px">Supported fields: <code>company:</code> <code>title:</code> <code>city:</code> <code>tool:</code> <code>level:</code> <code>func:</code> <code>tier:</code> <code>score:&gt;80</code> <code>fit:&gt;=70</code> <code>applicants:&lt;50</code> <code>salary:yes|no</code> <code>repost:yes|no</code> <code>mode:</code> <code>platform:</code> <code>tag:</code> <code>priority:high|med|low</code></p>
    `);
  }

  function openViewManager() {
    const views = S.views || [];
    openModal('Manage saved views', 'Rename, update filters, reorder, or pin views to a slim quick bar above the shortlist.', `
      <div class="vm-add">
        <input type="text" id="vm-new-name" placeholder="Name current filters…" maxlength="40" aria-label="New view name">
        <button type="button" class="btn primary sm" data-vm-act="save-current" data-testid="vm-save-current">${ico('plus')} Save current</button>
      </div>
      <div class="vm-list" data-testid="vm-list">
        ${views.length ? views.map((v, i) => `
          <div class="vm-item" data-vm-idx="${i}">
            <div class="vm-main">
              <input type="text" class="vm-name-input" data-vm-rename="${i}" value="${esc(v.name)}" maxlength="40" aria-label="View name">
              <span class="sub mono vm-query">${esc(v.q)}</span>
            </div>
            <div class="vm-actions">
              <button type="button" class="btn sm${v.pinned ? ' primary' : ''}" data-vm-pin="${i}" title="${v.pinned ? 'Unpin from quick bar' : 'Pin to quick bar'}" data-testid="vm-pin-${i}">${ico('pin')} ${v.pinned ? 'Pinned' : 'Pin'}</button>
              <button type="button" class="btn sm" data-vm-apply="${i}">Open</button>
              <button type="button" class="btn sm" data-vm-update="${i}" title="Overwrite with current filters">Update</button>
              <button type="button" class="btn sm ghost" data-vm-move="${i}:-1"${i === 0 ? ' disabled' : ''} aria-label="Move up">↑</button>
              <button type="button" class="btn sm ghost" data-vm-move="${i}:1"${i === views.length - 1 ? ' disabled' : ''} aria-label="Move down">↓</button>
              <button type="button" class="btn sm ghost" data-vm-del="${i}" aria-label="Delete ${esc(v.name)}">${ico('trash')}</button>
            </div>
          </div>`).join('') : '<p class="sub" style="padding:12px 0">No saved views yet. Configure your filters and save them above.</p>'}
      </div>
    `, true);
  }

  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.rmFilter) { removeFilter(d.rmFilter); return; }
    if (d.preset) { applyPreset(d.preset); return; }
    if (d.tmode) { S.f.toolMode = d.tmode; refilter(); return; }
    if (d.xtool) { S.f.excludeTools.has(d.xtool) ? S.f.excludeTools.delete(d.xtool) : S.f.excludeTools.add(d.xtool); refilter(); return; }
    if (d.applyQ != null) { S.f.q = d.applyQ; $('#modal').close(); S.tab = 'shortlist'; refilter(); return; }
    if (d.act === 'search-help') { openSearchHelp(); return; }
    if (d.act === 'manage-views') { openViewManager(); return; }
    if (d.vmAct === 'save-current') {
      const inp = $('#vm-new-name');
      const name = (inp?.value || '').trim().slice(0, 40);
      if (!name) return toast('Enter a name for this view.');
      S.views.push({name, q: encodeView(), pinned: false});
      store.set('views', S.views);
      render();
      openViewManager();
      toast(`View “${name}” saved.`);
      return;
    }
    if (d.vmPin != null) {
      const i = +d.vmPin;
      if (S.views[i]) { S.views[i].pinned = !S.views[i].pinned; store.set('views', S.views); render(); openViewManager(); }
      return;
    }
    if (d.vmApply != null) {
      const v = S.views[+d.vmApply];
      if (v) { $('#modal').close(); decodeView(v.q); S.moreFilters = extraFilterCount() > 0; S.tab = 'shortlist'; render(); }
      return;
    }
    if (d.vmUpdate != null) {
      const i = +d.vmUpdate;
      if (S.views[i]) { S.views[i].q = encodeView(); store.set('views', S.views); render(); openViewManager(); toast(`Updated “${S.views[i].name}”.`); }
      return;
    }
    if (d.vmMove != null) {
      const [idx, dir] = d.vmMove.split(':').map(Number);
      const j = idx + dir;
      if (S.views[idx] && S.views[j]) { [S.views[idx], S.views[j]] = [S.views[j], S.views[idx]]; store.set('views', S.views); render(); openViewManager(); }
      return;
    }
    if (d.vmDel != null) {
      const i = +d.vmDel;
      if (S.views[i]) { const n = S.views[i].name; S.views.splice(i, 1); store.set('views', S.views); render(); openViewManager(); toast(`Deleted “${n}”.`); }
      return;
    }
  });

  document.addEventListener('change', e => {
    const i = e.target.dataset?.vmRename;
    if (i != null && S.views[+i]) {
      const name = e.target.value.trim().slice(0, 40);
      if (name) { S.views[+i].name = name; store.set('views', S.views); render(); }
    }
  });

  window.VP.search = {
    PRESETS,
    parseQuery,
    matchesQuery,
    highlight,
    extraFacetMatch,
    renderActivePills,
    removeFilter,
    renderMoreBoxExtras,
    applyPreset,
    openSearchHelp,
    openViewManager,
  };
})();
