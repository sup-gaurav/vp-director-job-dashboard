/* VP & Director Dashboard: Batches 6 & 7 — Visual Analytics, Skill-Gap, What-If Simulator, Employer Intel, Custom Search Builder & Tracker Funnel */
'use strict';

(function () {
  const st = () => window.VP.state;

  /* ---------------------------------------------------------------- #26 Score Distribution Histogram */
  function renderScoreHistogram(rows, win) {
    if (!rows.length) return '';
    const bins = [
      ['<50', 0, 49, 't3'],
      ['50–54', 50, 54, 't3'],
      ['55–59', 55, 59, 't3'],
      ['60–64', 60, 64, 't3'],
      ['65–69', 65, 69, 't2'],
      ['70–74', 70, 74, 't2'],
      ['75–79', 75, 79, 't2'],
      ['80–84', 80, 84, 't1'],
      ['85–89', 85, 89, 't1'],
      ['90–100', 90, 100, 't1'],
    ];
    const counts = bins.map(([l, lo, hi, cls]) => ({
      l, lo, hi, cls,
      v: rows.filter(x => x.L.total >= lo && x.L.total <= hi).length,
    }));
    const max = Math.max(1, ...counts.map(b => b.v));
    const scores = rows.map(x => x.L.total).sort((a, b) => a - b);
    const med = scores[Math.floor(scores.length / 2)];
    const p90 = scores[Math.min(scores.length - 1, Math.floor(scores.length * 0.9))];
    const body = S.ins.table
      ? `<table class="mini"><tbody>${counts.map(b => `<tr><td>${esc(b.l)}</td><td class="num"><b>${b.v}</b></td></tr>`).join('')}</tbody></table>`
      : `<div class="hist-wrap" style="--n:${counts.length}">${counts.map(b => {
          const h = b.v ? Math.max(4, Math.round(150 * b.v / max)) : 0;
          const q = `w=${win}&q=${encodeURIComponent(`score:>=${b.lo} score:<=${b.hi}`)}`;
          return `<button type="button" class="hist-bar ${b.cls}" data-view="${esc(q)}" data-tip="${esc(`Score ${b.l}: ${b.v} roles`)}"><span class="hval">${b.v || ''}</span><i style="height:${h}px"></i><span class="hlbl">${esc(b.l)}</span></button>`;
        }).join('')}</div>`;
    return `<figure class="panel pad chart" data-testid="chart-score-histogram"><figcaption><h3>Score distribution</h3><p class="sub">Median: <b>${med}</b> · 90th percentile: <b>${p90}</b>. Click any bar to filter the shortlist.</p></figcaption>${body}</figure>`;
  }

  /* ---------------------------------------------------------------- #27 Tool Co-Occurrence Heatmap & Pairs */
  function renderToolMatrix(rows, win) {
    if (!rows.length) return '';
    const tally = new Map();
    const pairMap = new Map();
    rows.forEach(({j}) => {
      const ts = [...new Set(j.tools || [])].sort();
      ts.forEach(t => tally.set(t, (tally.get(t) || 0) + 1));
      for (let i = 0; i < ts.length; i++) {
        for (let k = i + 1; k < ts.length; k++) {
          const key = `${ts[i]}|||${ts[k]}`;
          pairMap.set(key, (pairMap.get(key) || 0) + 1);
        }
      }
    });
    const topTools = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 7).map(x => x[0]);
    const topPairs = [...pairMap].sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (!topTools.length) return '';
    const matrixVal = (a, b) => a === b ? (tally.get(a) || 0) : (pairMap.get([a, b].sort().join('|||')) || 0);
    const maxPair = Math.max(1, ...topPairs.map(x => x[1]));
    const short = t => t.length > 9 ? t.slice(0, 8) + '…' : t;

    const heat = `<div class="scrollx"><table class="heatmap"><thead><tr><th></th>${topTools.map(t => `<th title="${esc(t)}">${esc(short(t))}</th>`).join('')}</tr></thead><tbody>
      ${topTools.map(r => `<tr><th title="${esc(r)}" style="text-align:right">${esc(short(r))}</th>${topTools.map(c => {
        const v = matrixVal(r, c);
        const alpha = r === c ? 0.14 : (v ? Math.min(0.85, 0.15 + 0.7 * v / maxPair) : 0);
        const bg = r === c ? 'var(--surface-2)' : (v ? `color-mix(in srgb, var(--accent) ${Math.round(alpha * 100)}%, transparent)` : 'transparent');
        const q = r === c ? `w=${win}&tools=${encodeURIComponent(r)}` : `w=${win}&tools=${encodeURIComponent(`${r},${c}`)}`;
        return `<td class="hm-cell" style="background:${bg}" data-view="${esc(q)}" title="${esc(r === c ? `${r}: ${v} roles` : `${r} + ${c}: ${v} roles`)}">${v || '·'}</td>`;
      }).join('')}</tr>`).join('')}
    </tbody></table></div>`;

    const pairs = topPairs.length ? `<div class="chips" style="margin-top:12px">${topPairs.map(([k, v]) => {
      const [a, b] = k.split('|||');
      return `<button type="button" class="chip" data-view="${esc(`w=${win}&tools=${encodeURIComponent(`${a},${b}`)}`)}">${esc(a)} + ${esc(b)} <b>(${v})</b></button>`;
    }).join('')}</div>` : '';
    return `<figure class="panel pad chart" data-testid="chart-tool-matrix"><figcaption><h3>Tool co-occurrence matrix</h3><p class="sub">Click any cell or bundle pair to open roles requiring both tools.</p></figcaption>${heat}${pairs}</figure>`;
  }

  /* ---------------------------------------------------------------- #28 Scan Velocity SVG Trend & Freshness Quality */
  function renderVelocityTrend() {
    const hist = (S.status?.history || []).slice(-16);
    if (hist.length < 2) return '';
    const W = 520, H = 180, padL = 34, padR = 16, padT = 16, padB = 28;
    const iw = W - padL - padR, ih = H - padT - padB;
    const maxV = Math.max(1, ...hist.flatMap(h => [h.qualified_primary || 0, h.tier1 || 0, h.new || 0]));
    const xAt = i => padL + (i / (hist.length - 1)) * iw;
    const yAt = v => padT + ih - (v / maxV) * ih;
    const poly = (key, color) => {
      const pts = hist.map((h, i) => `${xAt(i).toFixed(1)},${yAt(h[key] || 0).toFixed(1)}`).join(' ');
      const dots = hist.map((h, i) => `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(h[key] || 0).toFixed(1)}" r="3" fill="${color}" data-tip="${esc(`${fmtIST(h.started)} · ${key}: ${h[key] || 0}`)}"/>`).join('');
      return `<polyline fill="none" stroke="${color}" stroke-width="2" points="${pts}"/>${dots}`;
    };
    const grid = [0, 0.5, 1].map(t => {
      const y = padT + ih * (1 - t);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${Math.round(maxV * t)}</text>`;
    }).join('');
    const labels = [0, Math.floor((hist.length - 1) / 2), hist.length - 1].map(i => `<text x="${xAt(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc((IST.format(new Date(hist[i].started)).split(', ')[0] || ''))}</text>`).join('');
    const svg = `<svg class="svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scan velocity trend">${grid}${poly('qualified_primary', 'var(--accent)')}${poly('new', 'var(--info)')}${poly('tier1', 'var(--warn)')}${labels}</svg>`;
    const legend = `<div class="chart-legend"><span><i style="background:var(--accent)"></i>Qualified (30h)</span><span><i style="background:var(--info)"></i>New per scan</span><span><i style="background:var(--warn)"></i>Tier 1</span></div>`;
    return `<figure class="panel pad chart" data-testid="chart-velocity"><figcaption><h3>Scan velocity trend</h3><p class="sub">Last ${hist.length} automated scans (IST)</p></figcaption>${svg}${legend}</figure>`;
  }

  function renderFreshnessBreakdown(rows, win) {
    if (!rows.length) return '';
    const map = new Map([['verified', 'Verified fresh'], ['fresh', 'Fresh · 1 source'], ['portal', 'Portal date · verify'], ['relisted', 'Reposted'], ['recent', 'Recent (30–72h)'], ['older', 'Older (>72h)'], ['unknown', 'Date unknown']]);
    const counts = [...map].map(([k, l]) => [l, rows.filter(x => x.L.fs.k === k).length, k, `${Math.round(100 * rows.filter(x => x.L.fs.k === k).length / rows.length)}%`]).filter(r => r[1] > 0);
    return chart('Freshness quality & reposts', 'Breakdown of source verification status in this window', counts, {jump: 'freshState'});
  }

  /* ---------------------------------------------------------------- #29 Profile Skill-Gap & Fit Impact Analyzer */
  function renderSkillGapAnalyzer(rows) {
    if (!S.profile) {
      return `<div class="panel pad chart" data-testid="skill-gap-cta">
        <h3 class="h3">Personal skill-gap analyzer</h3>
        <p class="sub" style="margin:8px 0 12px">Set your profile to see your average fit score and which single missing tool would unlock the most high-fit roles across <b>${rows.length}</b> active openings.</p>
        <button type="button" class="btn sm primary" data-act="profile">${ico('user')} Set up profile</button>
      </div>`;
    }
    const curFit = rows.map(r => r.L.fit).filter(v => v != null);
    const avg = curFit.length ? Math.round(curFit.reduce((a, b) => a + b, 0) / curFit.length) : 0;
    const highCount = curFit.filter(v => v >= 75).length;
    const myTools = new Set(S.profile.tools || []);
    const missing = (S.cfg.tools || []).filter(t => !myTools.has(t));
    const impact = missing.map(tool => {
      const saved = S.profile;
      const sim = {...saved, tools: [...(saved.tools || []), tool]};
      let gained = 0;
      rows.forEach(({j, L}) => {
        if ((L.fit ?? 0) >= 75 || !j.tools.includes(tool)) return;
        S.profile = sim;
        const nf = fitOf(j);
        S.profile = saved;
        if (nf != null && nf >= 75) gained++;
      });
      const demand = rows.filter(r => r.j.tools.includes(tool)).length;
      return {tool, gained, demand};
    }).sort((a, b) => b.gained - a.gained || b.demand - a.demand).slice(0, 6);

    return `<div class="panel pad chart" data-testid="skill-gap-panel">
      <div class="head"><h3 class="h3">Personal skill-gap analyzer</h3><span class="sub">Avg fit: <b>${avg}%</b> · <b>${highCount}</b> roles ≥75%</span></div>
      <p class="sub" style="margin:6px 0 10px">Missing tools ranked by how many additional roles reach 75%+ fit if added to your profile:</p>
      <div class="tablewrap"><table class="mini"><thead><tr><th>Tool</th><th class="num">Roles naming it</th><th class="num">+New ≥75% fit</th><th></th></tr></thead><tbody>
        ${impact.map(x => `<tr><td><b>${esc(x.tool)}</b></td><td class="num">${x.demand}</td><td class="num">${x.gained ? `<span class="tag good">+${x.gained}</span>` : '<span class="muted">0</span>'}</td><td style="text-align:right"><button type="button" class="btn sm" data-add-profile-tool="${esc(x.tool)}">+ Add</button></td></tr>`).join('')}
      </tbody></table></div>
    </div>`;
  }

  function renderInsightsExtras(rows, win) {
    return `${renderScoreHistogram(rows, win)}${renderToolMatrix(rows, win)}${renderVelocityTrend()}${renderFreshnessBreakdown(rows, win)}${renderSkillGapAnalyzer(rows)}`;
  }

  /* ---------------------------------------------------------------- #30 Interactive What-If Score Weight Simulator */
  function simScore(j, L, weights) {
    const off = S.cfg.scoring.weights;
    const scale = (val, offW, newW) => offW ? (val / offW) * newW : 0;
    const basePts = scale(j.score.tools, off.tools, weights.tools)
      + scale(j.score.function, off.function, weights.function)
      + scale(j.score.seniority, off.seniority, weights.seniority)
      + scale(j.score.employer, off.employer, weights.employer)
      + scale(j.score.location, off.location, weights.location)
      + scale(L.fresh, off.freshness, weights.freshness);
    const penScale = S.cfg.scoring.penalties.each ? (weights.penalty / S.cfg.scoring.penalties.each) : 1;
    const pen = (j.score.penalty || 0) * penScale;
    const maxSum = Math.max(1, weights.tools + weights.function + weights.seniority + weights.employer + weights.location + weights.freshness);
    return Math.max(0, Math.min(100, Math.round((basePts - pen) * (100 / maxSum))));
  }

  function getActiveWeights() {
    const off = S.cfg.scoring.weights;
    const saved = st().ext.prefs.customWeights;
    return saved ? {...saved} : {
      tools: off.tools,
      function: off.function,
      seniority: off.seniority,
      employer: off.employer,
      location: off.location,
      freshness: off.freshness,
      penalty: S.cfg.scoring.penalties.each,
    };
  }

  function renderSimulatorInline(focusJobId = null) {
    const w = getActiveWeights();
    const off = S.cfg.scoring.weights;
    const pool = openRoles();
    const offTop = [...pool].sort((a, b) => b.L.total - a.L.total || (a.L.age ?? 1e9) - (b.L.age ?? 1e9)).slice(0, 10);
    const offRank = Object.fromEntries(offTop.map((x, i) => [x.j.id, i + 1]));
    const simTop = [...pool].map(x => ({...x, sim: simScore(x.j, x.L, w)})).sort((a, b) => b.sim - a.sim || (a.L.age ?? 1e9) - (b.L.age ?? 1e9)).slice(0, 10);
    const sliders = [
      ['tools', 'Tools', 0, 50],
      ['function', 'Function', 0, 40],
      ['seniority', 'Seniority', 0, 40],
      ['employer', 'Employer', 0, 30],
      ['location', 'Location', 0, 20],
      ['freshness', 'Freshness', 0, 30],
      ['penalty', 'Coding penalty', 0, 15],
    ];
    const focusHtml = focusJobId ? (() => {
      const j = S.jobs.find(x => x.id === focusJobId);
      if (!j) return '';
      const L = live(j);
      const s = simScore(j, L, w);
      return `<div class="note" style="margin-bottom:12px"><span>Official score: <b>${L.total}</b> → Simulated score: <b>${s}</b> (${s - L.total >= 0 ? '+' : ''}${s - L.total})</span></div>`;
    })() : '';

    return `<div class="panel pad" data-testid="what-if-simulator">
      <div class="head"><h3 class="h3">What-If score weight simulator</h3><button type="button" class="btn sm ghost" data-sim-act="reset" data-testid="sim-reset">Reset official weights</button></div>
      <p class="sub" style="margin:6px 0 12px">Adjust weights below to preview how Top 10 rankings shift. Official <code>config/scoring.json</code> is never modified.</p>
      ${focusHtml}
      <div style="display:grid;gap:8px">
        ${sliders.map(([k, l, min, max]) => `<div class="slider-row"><span>${esc(l)}</span><input type="range" min="${min}" max="${max}" value="${w[k]}" data-sim-weight="${k}" data-testid="sim-slider-${k}" aria-label="${esc(l)} weight"><b>${w[k]}</b></div>`).join('')}
      </div>
      <div class="grid2" style="margin-top:16px">
        <div><h4 class="h3" style="margin-bottom:6px">Official Top 10</h4><ol style="margin:0;padding-left:18px;font-size:var(--text-sm)">${offTop.map(x => `<li style="margin-bottom:4px"><b>${x.L.total}</b> · ${esc(x.j.title)} <span class="sub">(${esc(x.j.company)})</span></li>`).join('')}</ol></div>
        <div><h4 class="h3" style="margin-bottom:6px">Simulated Top 10</h4><ol style="margin:0;padding-left:18px;font-size:var(--text-sm)">${simTop.map((x, i) => {
          const prev = offRank[x.j.id];
          const delta = !prev ? '<span class="tag good">NEW</span>' : prev > i + 1 ? `<span class="tag good">↑${prev - i - 1}</span>` : prev < i + 1 ? `<span class="tag warn">↓${i + 1 - prev}</span>` : '';
          return `<li style="margin-bottom:4px"><b>${x.sim}</b> · ${esc(x.j.title)} ${delta}</li>`;
        }).join('')}</ol></div>
      </div>
      <div class="links" style="margin-top:12px">
        <label class="check"><input type="checkbox" id="sim-apply-shortlist"${st().ext.prefs.useCustomWeights ? ' checked' : ''}>Preview custom score order on Shortlist</label>
        <span class="sub" style="margin-left:auto">Official sum: ${off.tools + off.function + off.seniority + off.employer + off.location + off.freshness}</span>
      </div>
    </div>`;
  }

  function openSimulator() {
    openModal('What-If score weight simulator', 'Test personalized ranking priorities without modifying official weights.', renderSimulatorInline(), true);
  }

  /* ---------------------------------------------------------------- #31 Employer Intelligence Drawer & Pulse */
  function employerPulse(empId) {
    const w = S.cfg.scoring.windows;
    const roles = base().filter(x => !x.L.excluded && !DONE.has(markOf(x.j.id)) && x.j.employer_id === empId);
    const in72 = roles.filter(x => x.L.age != null && x.L.age <= w.secondary_hours).length;
    const in7d = roles.filter(x => x.L.age != null && x.L.age <= 168).length;
    if (in72 >= 3) return {k: 'hot', label: 'Hot', cls: 'good'};
    if (in7d >= 1) return {k: 'active', label: 'Active', cls: 'info'};
    return {k: 'quiet', label: 'Quiet', cls: ''};
  }

  function openEmployerDrawer(empId) {
    const e = emp(empId);
    if (!e) return;
    const roles = base().filter(x => !x.L.excluded && !DONE.has(markOf(x.j.id)) && x.j.employer_id === empId).sort((a, b) => (a.L.age ?? 1e9) - (b.L.age ?? 1e9));
    const pulse = employerPulse(empId);
    const watched = st().isWatched(e.name), muted = st().isMuted(e.name);
    const avgScore = roles.length ? Math.round(roles.reduce((a, r) => a + r.L.total, 0) / roles.length) : 0;
    const toolMap = new Map();
    const cityMap = new Map();
    roles.forEach(({j}) => {
      (j.tools || []).forEach(t => toolMap.set(t, (toolMap.get(t) || 0) + 1));
      cityList(j).forEach(c => cityMap.set(c, (cityMap.get(c) || 0) + 1));
    });
    const topTools = [...toolMap].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const topCities = [...cityMap].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const portal = S.status?.portals?.[e.id];
    const empNote = st().ext.emp_notes[e.id] || '';
    const d = $('#drawer');
    d.innerHTML = `<div class="in" data-testid="drawer-employer">
      <div class="dhead"><div><h2>${esc(e.name)}</h2><div class="sub">${esc(S.cfg.categories[e.category])} · ${esc(S.cfg.tiers[e.tier])} (${esc(e.tier)})</div></div><button class="btn ghost icon x" data-act="close-drawer" data-testid="button-close-drawer" aria-label="Close">${ico('x')}</button></div>
      <div class="tags">
        <span class="tag ${pulse.cls}">Pulse: ${pulse.label}</span>
        <span class="tag">${plural(roles.length, 'open role')}</span>
        ${avgScore ? `<span class="tag">Avg score ${avgScore}</span>` : ''}
        ${portal ? `<span class="tag ${portal.state === 'ok' ? 'good' : 'warn'}">${esc(pname(e.system))}: ${esc(portal.state)}</span>` : `<span class="tag">${e.system ? esc(pname(e.system)) : 'No feed'}</span>`}
      </div>
      <p class="sub">${esc(e.focus)}</p>
      <div class="links">
        <button type="button" class="btn sm${watched ? ' primary' : ''}" data-watch-company="${esc(e.name)}">${ico('star')} ${watched ? 'Watching' : 'Watch'}</button>
        <button type="button" class="btn sm${muted ? ' primary' : ''}" data-mute-company="${esc(e.name)}">${ico('eyeOff')} ${muted ? 'Muted' : 'Mute'}</button>
        ${ext(liUrl(e.linkedin_keywords, 86400, '4,5,6', e.linkedin_ids), 'LinkedIn 24h ' + ico('out'), 'btn sm')}
        ${ext(e.careers_url, 'Careers ' + ico('out'), 'btn sm')}
      </div>
      <div class="panel pad">
        <h3 class="h3">Employer notes</h3>
        <textarea id="emp-note-input" data-emp-note="${esc(e.id)}" rows="3" placeholder="Culture, hiring managers, referrals, interview tips…" style="margin-top:8px">${esc(empNote)}</textarea>
      </div>
      ${topTools.length ? `<div><h3 class="h3">Top tools requested</h3><div class="chips" style="margin-top:8px">${topTools.map(([t, c]) => `<span class="tag good">${esc(t)} (${c})</span>`).join('')}</div></div>` : ''}
      ${topCities.length ? `<div><h3 class="h3">Active cities</h3><div class="chips" style="margin-top:8px">${topCities.map(([c, n]) => `<span class="tag">${esc(c)} (${n})</span>`).join('')}</div></div>` : ''}
      <div><h3 class="h3">Open qualifying roles (${roles.length})</h3>
        ${roles.length ? roles.slice(0, 20).map(x => `<button type="button" class="simrow" data-open="${esc(x.j.id)}">${scoreBox(x.j, x.L)}<span><b>${esc(x.j.title)}</b><br><span class="sub">${esc(x.j.city)} · ${esc(fmtAge(x.L.age, x.j.precision))}</span></span></button>`).join('') : '<p class="sub" style="margin-top:8px">No active qualifying roles in the latest scan.</p>'}
      </div>
    </div>`;
    d.dataset.id = '';
    if (!d.open) d.showModal();
  }

  /* ---------------------------------------------------------------- #32 Employers Tab KPIs & Enhanced Filters */
  function renderEmployerKpis(counts, sites) {
    const w = S.cfg.scoring.windows;
    const hiring = Object.values(counts).filter(c => c[1] > 0).length;
    const okFeeds = Object.values(sites).filter(p => p.state === 'ok' || p.state === 'partial').length;
    const stat = (v, l, d) => `<div class="kpi"><span class="v">${v}</span><span class="l">${l}</span><span class="d">${d}</span></div>`;
    return `<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))" data-testid="employer-kpis">
      ${stat(hiring, `Hiring in ${w.secondary_hours}h`, `of ${S.cfg.employers.length} tracked`)}
      ${stat(okFeeds, 'Working job feeds', 'Portals answering ok/partial')}
      ${stat(st().ext.watchlist.length, 'Watched', 'Starred employers')}
      ${stat(st().ext.blocklist.length, 'Muted', 'Hidden from shortlist')}
    </div>`;
  }

  /* ---------------------------------------------------------------- #33 Custom Search Builder on Launcher */
  function buildCustomQueryUrl(cs) {
    const lvl = cs.level ? `"${cs.level}"` : '("vice president" OR "VP" OR "director")';
    const toolsPart = (cs.tools || []).length ? `(${cs.tools.map(t => `"${t}"`).join(' OR ')})` : '';
    const kw = [lvl, toolsPart, cs.city ? `"${cs.city}"` : ''].filter(Boolean).join(' AND ');
    const days = +cs.days || 1;
    if (cs.platform === 'indeed') return {kw, url: indeedUrl(kw, days)};
    if (cs.platform === 'naukri') return {kw, url: nkUrl({k: [cs.level || 'VP director', ...(cs.tools || [])].join(' '), l: cs.city || ''})};
    if (cs.platform === 'ats') {
      const q = `(site:greenhouse.io OR site:lever.co OR site:myworkdayjobs.com) "India" ${lvl} ${toolsPart}`;
      return {kw: q, url: google(q)};
    }
    return {kw, url: liUrl(kw, days * 86400)};
  }

  function renderCustomSearchBuilder() {
    const saved = st().ext.custom_searches || [];
    const loc = S.cfg.scoring.location;
    const cities = [...Object.keys(loc.primary.cities), ...Object.keys(loc.secondary.cities)];
    return `<div class="panel pad" data-testid="custom-search-builder">
      <h3 class="h3">Custom search builder</h3>
      <p class="sub" style="margin:4px 0 12px">Generate Boolean searches across LinkedIn, Indeed, Naukri, or Google ATS dorks (Greenhouse / Lever / Workday).</p>
      <form id="custom-search-form" class="form-grid">
        <label>Platform
          <select name="platform" id="cs-platform"><option value="linkedin">LinkedIn</option><option value="indeed">Indeed</option><option value="naukri">Naukri</option><option value="ats">Google ATS Dork</option></select>
        </label>
        <label>Level
          <select name="level" id="cs-level"><option value="">Any VP / Director</option>${S.cfg.levels.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}</select>
        </label>
        <label>City
          <select name="city" id="cs-city"><option value="">All India</option>${cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
        </label>
        <label>Freshness
          <select name="days" id="cs-days"><option value="1">Past 24 hours</option><option value="3">Past 3 days</option><option value="7">Past 7 days</option></select>
        </label>
        <div class="full"><span class="sub">Tools (optional):</span><div class="chips" style="margin-top:6px">${S.cfg.tools.slice(0, 12).map(t => `<label class="pickbox"><input type="checkbox" name="tools" value="${esc(t)}"><span>${esc(t)}</span></label>`).join('')}</div></div>
        <div class="full links">
          <button type="submit" class="btn primary sm" data-testid="cs-launch">${ico('out')} Build &amp; Open</button>
          <button type="button" class="btn sm" data-cs-act="save" data-testid="cs-save">${ico('plus')} Save query</button>
        </div>
      </form>
      ${saved.length ? `<div style="margin-top:14px"><h4 class="h3" style="margin-bottom:6px">My saved searches (${saved.length})</h4><div class="chips">${saved.map((cs, i) => {
        const res = buildCustomQueryUrl(cs);
        return `<span class="chip on">${ext(res.url, esc(cs.label))} <button type="button" data-cs-del="${i}" aria-label="Delete saved search">${ico('x')}</button></span>`;
      }).join('')}</div></div>` : ''}
    </div>`;
  }

  /* ---------------------------------------------------------------- #34 Launcher Overdue Count */
  function launcherDueCount() {
    return (S.cfg?.search?.manual_platforms || []).filter(p => {
      const last = S.checks[p.id];
      return !last || (Date.now() - Date.parse(last)) / DAY >= p.cadence_days;
    }).length;
  }

  /* ---------------------------------------------------------------- #35 Tracker Conversion Funnel Analytics */
  function renderTrackerFunnel(items) {
    const ever = s => items.filter(t => (t.log || []).some(l => l[0] === s) || t.s === s).length;
    const saved = ever('saved'), applied = ever('applied'), interview = ever('interview'), offer = ever('offer');
    const pct = (num, den) => den ? `${Math.round(100 * num / den)}%` : '—';
    const stages = [
      ['Saved', saved, ''],
      ['Applied', applied, pct(applied, saved)],
      ['Interview', interview, pct(interview, applied)],
      ['Offer', offer, pct(offer, interview)],
    ];
    // Closure reason tally
    const reasons = new Map();
    items.filter(t => t.s === 'rejected').forEach(t => {
      const r = st().getMeta(t.id).closeReason || 'Unspecified';
      reasons.set(r, (reasons.get(r) || 0) + 1);
    });
    // Median days Saved -> Applied and Applied -> Interview
    const deltas = (fromS, toS) => {
      const arr = [];
      items.forEach(t => {
        const a = (t.log || []).find(l => l[0] === fromS)?.[1];
        const b = (t.log || []).find(l => l[0] === toS)?.[1];
        if (a && b) arr.push(Math.max(0, (Date.parse(b) - Date.parse(a)) / DAY));
      });
      arr.sort((x, y) => x - y);
      return arr.length ? `${arr[Math.floor(arr.length / 2)].toFixed(1)}d` : '—';
    };
    const catMap = new Map();
    items.filter(t => (t.log || []).some(l => l[0] === 'applied') || t.s === 'applied').forEach(t => {
      const c = t.job?.category || 'Other';
      catMap.set(c, (catMap.get(c) || 0) + 1);
    });
    return `<div class="panel pad" data-testid="tracker-funnel">
      <div class="head"><h3 class="h3">Conversion funnel &amp; velocity</h3><span class="sub">Saved→Applied median: <b>${deltas('saved', 'applied')}</b> · Applied→Interview: <b>${deltas('applied', 'interview')}</b></span></div>
      <div class="funnel" style="margin-top:10px">${stages.map(([l, v, p]) => `<div><b>${v}</b><span>${l}${p ? ` (${p})` : ''}</span></div>`).join('')}</div>
      ${reasons.size ? `<div style="margin-top:12px"><span class="sub" style="font-weight:600">Closure reasons:</span> <span class="tags" style="margin-top:4px">${[...reasons].map(([r, c]) => `<span class="tag">${esc(r)}: ${c}</span>`).join('')}</span></div>` : ''}
      ${catMap.size ? `<div style="margin-top:10px"><span class="sub" style="font-weight:600">Applications by category:</span> <span class="tags" style="margin-top:4px">${[...catMap].sort((a, b) => b[1] - a[1]).map(([c, n]) => `<span class="tag info">${esc(S.cfg.categories[c] || c)}: ${n}</span>`).join('')}</span></div>` : ''}
    </div>`;
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.addProfileTool) {
      const cur = S.profile || {tools: [], cities: [], levels: [], functions: [], years: ''};
      if (!cur.tools.includes(d.addProfileTool)) cur.tools.push(d.addProfileTool);
      S.profile = cur;
      store.set('profile', cur);
      render();
      toast(`Added ${d.addProfileTool} to your profile.`);
      return;
    }
    if (d.openEmp) { openEmployerDrawer(d.openEmp); return; }
    if (d.simAct === 'reset') {
      st().setPref('customWeights', null);
      st().setPref('useCustomWeights', false);
      if ($('#modal').open) openSimulator();
      else render();
      toast('Simulator reset to official weights.');
      return;
    }
    if (d.csAct === 'save') {
      const f = $('#custom-search-form');
      if (!f) return;
      const fd = new FormData(f);
      const cs = {platform: fd.get('platform'), level: fd.get('level'), city: fd.get('city'), days: fd.get('days'), tools: fd.getAll('tools')};
      cs.label = `${pname(cs.platform)} · ${cs.level || 'VP/Dir'}${cs.tools.length ? ' · ' + cs.tools.slice(0, 2).join('/') : ''}${cs.city ? ' · ' + cs.city : ''}`;
      st().ext.custom_searches.push(cs);
      st().saveExt('custom_searches');
      render();
      toast(`Saved search: ${cs.label}`);
      return;
    }
    if (d.csDel != null) {
      st().ext.custom_searches.splice(+d.csDel, 1);
      st().saveExt('custom_searches');
      render();
      return;
    }
    if (d.toggleLauncherGaps != null) {
      st().ext.launcherGapsOnly = !st().ext.launcherGapsOnly;
      render();
      return;
    }
    if (d.esort) {
      const cur = st().ext.empSort;
      st().ext.empSort = cur.key === d.esort ? {key: d.esort, dir: -cur.dir} : {key: d.esort, dir: d.esort === 'name' ? 1 : -1};
      render();
      return;
    }
  });

  document.addEventListener('input', e => {
    if (e.target.dataset?.simWeight) {
      const k = e.target.dataset.simWeight;
      const w = getActiveWeights();
      w[k] = +e.target.value;
      st().setPref('customWeights', w);
      const box = e.target.closest('[data-testid="what-if-simulator"]');
      const focusId = $('#drawer').open ? $('#drawer').dataset.id : null;
      if (box) box.outerHTML = renderSimulatorInline(focusId);
    }
    if (e.target.dataset?.empNote) {
      const id = e.target.dataset.empNote;
      st().ext.emp_notes[id] = e.target.value;
      st().saveExt('emp_notes');
    }
  });

  document.addEventListener('change', e => {
    if (e.target.id === 'sim-apply-shortlist') {
      st().setPref('useCustomWeights', e.target.checked);
      render();
    }
    if (e.target.dataset?.empExtra) {
      st().ext.empExtra[e.target.dataset.empExtra] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      render();
    }
  });

  document.addEventListener('submit', e => {
    if (e.target.id === 'custom-search-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = buildCustomQueryUrl({platform: fd.get('platform'), level: fd.get('level'), city: fd.get('city'), days: fd.get('days'), tools: fd.getAll('tools')});
      window.open(res.url, '_blank', 'noopener');
      toast('Opened custom search in a new tab.');
    }
  });

  window.VP.analytics = {
    renderScoreHistogram,
    renderToolMatrix,
    renderVelocityTrend,
    renderFreshnessBreakdown,
    renderSkillGapAnalyzer,
    renderInsightsExtras,
    renderSimulatorInline,
    openSimulator,
    simScore,
    getActiveWeights,
    employerPulse,
    openEmployerDrawer,
    renderEmployerKpis,
    renderCustomSearchBuilder,
    buildCustomQueryUrl,
    launcherDueCount,
    renderTrackerFunnel,
  };
})();
