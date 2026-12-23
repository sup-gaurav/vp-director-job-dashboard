/* VP & Director Dashboard: state, storage, scoring and filters. The page is static and reads data/*.json published by the scanner. */
'use strict';
const meta = n => document.querySelector(`meta[name="${n}"]`)?.content || '';
const OWNER = meta('repo-owner'), REPO = meta('repo-name'), WORKFLOW = 'scan.yml';
const PAGES = `https://${OWNER}.github.io/${REPO}/`, GH = `https://github.com/${OWNER}/${REPO}`, API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const DATA = location.protocol === 'file:' ? PAGES + 'data/' : 'data/';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const ext = (url, label, cls = '', tid = '') => safeUrl(url) ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer"${tid ? ` data-testid="${tid}"` : ''}>${label}</a>` : '';
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const ICONS = {
  refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 21v-5h5"/>',
  out: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  down: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  up: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 21h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  keys: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.5-1.5"/>',
  prev: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>',
};
const ico = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

/* localStorage is unavailable in some previews; fall back to memory. github.io is one shared origin, hence the prefix. */
const store = (() => {
  const mem = {}, key = k => 'vpdir.' + k;
  let ok = false;
  try { localStorage.setItem(key('t'), '1'); localStorage.removeItem(key('t')); ok = true; } catch (e) { /* memory only */ }
  return {
    persistent: ok,
    get(k, d) { try { const v = ok ? localStorage.getItem(key(k)) : mem[k]; return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { const s = JSON.stringify(v); mem[k] = s; if (ok) try { localStorage.setItem(key(k), s); } catch (e) { /* storage full */ } },
    del(k) { delete mem[k]; if (ok) try { localStorage.removeItem(key(k)); } catch (e) { /* ignore */ } },
  };
})();

const blankFilters = () => ({window: 0, bands: new Set(), tools: new Set(), category: '', city: '', platform: '', level: '', func: '', mode: '', years: '', company: '', target: false, verified: false, isNew: false, hideDone: false, excluded: false, q: ''});
const S = {
  tab: 'shortlist', jobs: [], status: null, cfg: null, loadError: null, loaded: false, run: null,
  f: {...blankFilters(), window: 30, hideDone: true}, sort: {key: 'score', dir: -1}, limit: 50, moreFilters: false,
  layout: store.get('layout', null),
  track: store.get('track', {}), checks: store.get('checks', {}), views: store.get('views', []), profile: store.get('profile', null),
  selected: new Set(), empF: {category: '', hiring: false, feed: false, q: ''}, ins: {window: 72, table: false}, cursor: -1, since: null,
};

const narrow = matchMedia('(max-width: 860px)');
const layoutNow = () => S.layout || (narrow.matches ? 'cards' : 'table');         // the user's choice, else what fits

/* ---------------------------------------------------------------- time */
const HOUR = 3600e3, DAY = 24 * HOUR;
const IST = new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false});
const fmtIST = iso => iso ? IST.format(new Date(iso)) + ' IST' : '—';
const rel = iso => { if (!iso) return 'never'; const h = (Date.now() - Date.parse(iso)) / HOUR; return h < 1 ? `${Math.max(1, Math.round(h * 60))}m ago` : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`; };
const ageOf = j => j.posted_at ? Math.max(0, (Date.now() - Date.parse(j.posted_at)) / HOUR) : null;
// Listings that only say "1 day ago" are shown in days, the way the source states them, not as an invented hour count.
const fmtAge = (h, precision) => h == null ? 'Date unknown' : h < 1 ? 'Under 1h ago' : (precision === 'day' && h >= 20) || h >= 48 ? `${Math.max(1, Math.floor(h / 24))}d ago` : `${Math.round(h)}h ago`;
const today = () => new Date(Date.now() + 5.5 * HOUR).toISOString().slice(0, 10);

/* ---------------------------------------------------------------- scoring in the browser: only freshness changes with time */
function live(j) {
  const sc = S.cfg.scoring, w = sc.windows, fr = sc.freshness, age = ageOf(j);
  let pts = fr.unknown_age_points, bonus = fr.unknown_applicant_points;
  if (age != null) pts = (fr.age_points.find(b => age <= b.max_hours) || {points: 0}).points;
  if (j.applicants_n != null) bonus = (fr.applicant_points.find(b => j.applicants_n <= b.max) || {points: 0}).points;
  const fresh = Math.min(sc.weights.freshness, pts + bonus), total = Math.min(100, j.score.base + fresh);
  const band = j.excluded ? null : (sc.bands.find(b => total >= b.min) || {}).label;
  let fs;
  if (age == null) fs = {k: 'unknown', label: 'Date unknown', cls: 'warn', icon: 'alert', why: 'No source gave a usable posting time.'};
  else if (age <= w.primary_hours) {
    if (j.portal_only) fs = {k: 'portal', label: 'Portal date · verify', cls: 'warn', icon: 'alert', why: 'Seen on the employer’s own site only. Those dates can be stale; confirm before relying on them.'};
    else if (j.platforms.length >= 2) fs = {k: 'verified', label: 'Verified fresh', cls: 'good', icon: 'check', why: `Posted within ${w.primary_hours}h and found on ${j.platforms.length} platforms.`};
    else if (age < w.verified_single_platform_hours && j.precision === 'hour') fs = {k: 'verified', label: 'Verified fresh', cls: 'good', icon: 'check', why: `One platform, with a timestamp under ${w.verified_single_platform_hours}h.`};
    else fs = {k: 'fresh', label: 'Fresh · one source', cls: 'info', icon: 'clock', why: `Within ${w.primary_hours}h on one platform only; not independently confirmed.`};
  } else if (age <= w.secondary_hours) fs = {k: 'recent', label: 'Recent', cls: '', icon: 'clock', why: `Between ${w.primary_hours}h and ${w.secondary_hours}h old.`};
  else fs = {k: 'older', label: 'Older', cls: '', icon: 'clock', why: `More than ${w.secondary_hours}h old.`};
  return {age, fresh, total, excluded: j.excluded, band, fs, isNew: !!(S.since && j.first_seen > S.since), fit: fitOf(j)};
}

/* "My fit" compares a role with the profile saved in this browser. Only parts the user filled in, and the posting states, count. */
function fitParts(j) {
  const p = S.profile; if (!p) return [];
  const parts = [];
  if (p.tools?.length && j.tools.length) { const n = j.tools.filter(t => p.tools.includes(t)).length; parts.push(['Tools', 50, n / j.tools.length, `You have ${n} of the ${j.tools.length} tools named`]); }
  if (p.years && j.exp_years) { const lo = j.exp_years.min, hi = j.exp_years.max, y = +p.years; parts.push(['Experience', 20, y < lo ? Math.max(0, 1 - (lo - y) / 5) : hi && y > hi + 3 ? .7 : 1, `Asks for ${j.exp_years.text}; you have ${y}`]); }
  if (p.cities?.length) parts.push(['City', 15, j.city === 'Remote' || j.work_mode === 'Remote' || (j.cities || []).some(c => p.cities.includes(c)) ? 1 : 0, j.city]);
  if (p.levels?.length) parts.push(['Level', 10, p.levels.includes(j.level) ? 1 : 0, j.level]);
  if (p.functions?.length) parts.push(['Function', 15, p.functions.includes(j.function) ? 1 : 0, j.function]);
  return parts;
}
function fitOf(j) { const parts = fitParts(j), w = parts.reduce((a, x) => a + x[1], 0); return w ? Math.round(100 * parts.reduce((a, x) => a + x[1] * x[2], 0) / w) : null; }

/* ---------------------------------------------------------------- names and links */
const PLATFORM = {linkedin: 'LinkedIn', indeed: 'Indeed', naukri: 'Naukri', workday: 'Workday', greenhouse: 'Greenhouse', lever: 'Lever', oracle: 'Oracle', ashby: 'Ashby', successfactors: 'SuccessFactors', career_site: 'Employer site', own_site: 'Own site'};
const pname = p => PLATFORM[p] || p;
const exLabel = id => (S.cfg.scoring.exclusions.find(x => x.id === id) || {}).label || id;
const emp = id => S.cfg.employers.find(e => e.id === id);
const bandCls = b => b === 'Tier 1' ? 't1' : b === 'Tier 2' ? 't2' : b === 'Tier 3' ? 't3' : 'x';
const applyUrl = j => safeUrl(j.apply_url) || safeUrl((j.sources.find(s => s.platform === 'linkedin') || j.sources[0] || {}).url);
const liUrl = (keywords, seconds = 86400, levels = '4,5,6', ids = null) =>
  'https://www.linkedin.com/jobs/search/?' + new URLSearchParams({keywords, location: 'India', ...(ids?.length ? {f_C: ids.join(',')} : {}), f_TPR: 'r' + seconds, sortBy: 'DD', ...(levels ? {f_E: levels} : {})});
const indeedUrl = (q, days = 1) => 'https://in.indeed.com/jobs?' + new URLSearchParams({q, l: 'India', fromage: days, sort: 'date'});
const google = q => 'https://www.google.com/search?' + new URLSearchParams({q});
function nkUrl({k, l, experience}) {
  const slug = s => s.toLowerCase().replace(/&/g, 'and').replace(/['+]/g, '').trim().split(/\s+/).join('-');
  let u = `https://www.naukri.com/${encodeURIComponent(slug(k) + '-jobs' + (l ? '-in-' + slug(l) : ''))}?k=${encodeURIComponent(k)}`;
  if (l) u += `&l=${encodeURIComponent(l)}`;
  if (experience != null) u += `&experience=${experience}`;
  return u + '&jobAge=1';
}
const viaText = via => {
  const label = Object.fromEntries((S.status?.queries || []).map(q => [q.id, q.kind === 'company' ? `${q.label} employer search` : `“${q.label}” search`]));
  const names = [...new Set((via || []).map(v => label[v] || (v.startsWith('site:') ? 'employer career site' : v === 'naukri' ? 'Naukri search' : v)))];
  return names.length ? `found by ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : '';
};

/* ---------------------------------------------------------------- tracking (kept in this browser only) */
const STAGES = [['saved', 'Saved'], ['applied', 'Applied'], ['interview', 'Interview'], ['offer', 'Offer'], ['rejected', 'Closed']];
const MARKS = [['', 'New'], ...STAGES, ['skip', 'Skip']];
const DONE = new Set(['applied', 'interview', 'offer', 'rejected', 'skip']);
const markOf = id => S.track[id]?.s || '';
const markName = v => (MARKS.find(m => m[0] === v) || MARKS[0])[1];
function setMark(id, value) {
  const now = new Date().toISOString(), old = S.track[id], j = S.jobs.find(x => x.id === id);
  if (!value) { if (old?.note || old?.follow) S.track[id] = {...old, s: ''}; else delete S.track[id]; }
  else {
    // A short copy is kept, so a tracked role stays in the tracker after the listing disappears from the scan.
    const snap = j ? {title: j.title, company: j.company, city: j.city, url: applyUrl(j), level: j.level, tools: j.tools, score: live(j).total} : old?.snap;
    S.track[id] = {...old, s: value, at: old?.s === value ? old.at : now, log: [...(old?.log || []), [value, now]].slice(-12), snap};
  }
  store.set('track', S.track);
}
function setTrackField(id, field, value) {
  const j = S.jobs.find(x => x.id === id), old = S.track[id] || {s: ''};
  if (!old.snap && j) old.snap = {title: j.title, company: j.company, city: j.city, url: applyUrl(j), level: j.level, tools: j.tools, score: live(j).total};
  S.track[id] = {...old, [field]: value || undefined};
  if (!S.track[id].s && !S.track[id].note && !S.track[id].follow) delete S.track[id];
  store.set('track', S.track);
}
const followDue = () => Object.entries(S.track).filter(([, t]) => t.follow && t.follow <= today() && !['rejected', 'skip'].includes(t.s));

/* ---------------------------------------------------------------- filters */
function base() { return S.jobs.filter(j => !j.closed).map(j => ({j, L: live(j)})); }
const SORTS = {
  score: r => r.L.total, posted: r => -(r.L.age ?? 1e9), company: r => r.j.company.toLowerCase(), applicants: r => -(r.j.applicants_n ?? 1e9), fit: r => r.L.fit ?? -1, tools: r => r.j.tools.length,
};
function filtered() {
  const f = S.f, words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = base().filter(({j, L}) => {
    if (!f.excluded && L.excluded) return false;
    if (f.window && (L.age == null || L.age > f.window)) return false;
    if (f.bands.size && !f.bands.has(L.band)) return false;
    if (f.tools.size && ![...f.tools].every(t => j.tools.includes(t))) return false;
    if (f.category && j.category !== f.category) return false;
    if (f.company && j.company !== f.company) return false;
    if (f.city && !(j.cities || []).includes(f.city) && j.city !== f.city) return false;
    if (f.platform && !j.platforms.includes(f.platform)) return false;
    if (f.level && j.level !== f.level) return false;
    if (f.func && j.function !== f.func) return false;
    if (f.mode && (j.work_mode || 'Not stated') !== f.mode) return false;
    if (f.years && j.exp_years && j.exp_years.min > +f.years) return false;
    if (f.target && !j.employer_id) return false;
    if (f.verified && L.fs.k !== 'verified') return false;
    if (f.isNew && !L.isNew) return false;
    if (f.hideDone && DONE.has(markOf(j.id))) return false;
    if (words.length) { const text = `${j.title} ${j.company} ${j.company_raw || ''} ${j.location} ${j.city} ${j.level} ${j.function} ${j.tools.join(' ')}`.toLowerCase(); if (!words.every(w => text.includes(w))) return false; }
    return true;
  });
  const {key, dir} = S.sort, val = SORTS[key] || SORTS.score;
  return rows.sort((a, b) => (a.L.excluded ? 1 : 0) - (b.L.excluded ? 1 : 0) || (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * dir || (a.L.age ?? 1e9) - (b.L.age ?? 1e9));
}
const extraFilterCount = () => { const f = S.f; return f.tools.size + ['level', 'func', 'mode', 'years', 'company'].filter(k => f[k]).length; };

/* Filters live in the address bar, so a view can be bookmarked, saved or sent to someone. */
const FLAGS = ['target', 'verified', 'isNew', 'hideDone', 'excluded'], TEXTS = ['category', 'city', 'platform', 'level', 'func', 'mode', 'years', 'company', 'q'];
function encodeView() {
  const f = S.f, p = new URLSearchParams();
  p.set('w', f.window);
  if (f.bands.size) p.set('tier', [...f.bands].map(b => b.slice(5)).join(','));
  if (f.tools.size) p.set('tools', [...f.tools].join(','));
  TEXTS.forEach(k => f[k] && p.set(k, f[k]));
  const on = FLAGS.filter(k => f[k]); if (on.length) p.set('on', on.join(','));
  if (S.sort.key !== 'score' || S.sort.dir !== -1) p.set('sort', (S.sort.dir < 0 ? '-' : '') + S.sort.key);
  return p.toString();
}
function decodeView(text) {
  const p = new URLSearchParams(text), f = blankFilters(), list = k => (p.get(k) || '').split(',').filter(Boolean);
  f.window = [30, 72, 168].includes(+p.get('w')) ? +p.get('w') : 0;
  f.bands = new Set(list('tier').filter(n => '123'.includes(n)).map(n => 'Tier ' + n)); f.tools = new Set(list('tools'));
  TEXTS.forEach(k => { f[k] = p.get(k) || ''; });
  list('on').forEach(k => { if (FLAGS.includes(k)) f[k] = true; });
  S.f = f; S.limit = 50;
  const sort = p.get('sort') || '-score', key = sort.replace('-', '');
  S.sort = {key: SORTS[key] ? key : 'score', dir: sort[0] === '-' ? -1 : 1};
}
function syncHash() {
  const hash = '#' + S.tab + (S.tab === 'shortlist' ? '?' + encodeView() : '');
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

/* ---------------------------------------------------------------- data */
async function getJSON(name) {
  const r = await fetch(`${DATA}${name}?t=${Date.now()}`, {cache: 'no-store'});
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}
async function load() {
  try {
    const [cfg, status, jobs] = await Promise.all(['config.json', 'status.json', 'jobs.json'].map(getJSON));
    const changed = !S.status || S.status.finished !== status.finished || S.status.rescored_at !== status.rescored_at;
    Object.assign(S, {cfg, status, jobs: jobs.jobs || [], loadError: null, loaded: true});
    return changed;
  } catch (e) { S.loadError = e.message; S.loaded = true; return false; }
}
