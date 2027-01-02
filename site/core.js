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

const blankFilters = () => ({window: 0, bands: new Set(), tools: new Set(), toolMode: 'all', excludeTools: new Set(), category: '', city: '', platform: '', level: '', func: '', mode: '', years: '', company: '', minScore: '', minFit: '', maxApplicants: '', freshState: '', tag: '', priority: '', target: false, verified: false, onlyNew: false, isNew: false, hasSalary: false, multiSource: false, watchedOnly: false, unviewedOnly: false, showSnoozed: false, hideDone: true, hideReposts: true, excluded: false, q: ''});
const NEWEST = () => ({key: 'posted', dir: -1});
const S = {
  tab: 'shortlist', jobs: [], status: null, cfg: null, loadError: null, loaded: false, run: null,
  f: {...blankFilters(), window: 30}, sort: NEWEST(), limit: 50, moreFilters: false,
  layout: store.get('layout', null),
  track: store.get('track', {}), fps: store.get('mark_fps', {}), checks: store.get('checks', {}), views: store.get('views', []), profile: store.get('profile', null), _aliasMark: {},
  selected: new Set(), empF: {category: '', hiring: false, feed: false, q: ''}, ins: {window: 72, table: false}, cursor: -1, since: null,
};

const narrow = matchMedia('(max-width: 860px)');
const layoutNow = () => S.layout || (narrow.matches ? 'cards' : 'table');         // the user's choice, else what fits

/* ---------------------------------------------------------------- time */
const HOUR = 3600e3, DAY = 24 * HOUR;
const IST = new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false});
const IST12 = new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true});
const fmtIST = iso => {
  if (!iso) return '—';
  const tf = window.VP?.state?.getPref('timeFormat', 'ist24');
  if (tf === 'relative') return rel(iso);
  if (tf === 'ist12') return IST12.format(new Date(iso)) + ' IST';
  return IST.format(new Date(iso)) + ' IST';
};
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
    if (j.reposted) fs = {k: 'relisted', label: 'Listed again', cls: 'warn', icon: 'alert', why: 'The listing is recent, but the role was first posted earlier.'};
    else if (j.portal_only) fs = {k: 'portal', label: 'Portal date · verify', cls: 'warn', icon: 'alert', why: 'Seen on the employer’s own site only. Those dates can be stale; confirm before relying on them.'};
    else if (j.platforms.length >= 2) fs = {k: 'verified', label: 'Verified fresh', cls: 'good', icon: 'check', why: `Posted within ${w.primary_hours}h and found on ${j.platforms.length} platforms.`};
    else if (age < w.verified_single_platform_hours && j.precision === 'hour') fs = {k: 'verified', label: 'Verified fresh', cls: 'good', icon: 'check', why: `One platform, with a timestamp under ${w.verified_single_platform_hours}h.`};
    else fs = {k: 'fresh', label: 'Fresh · one source', cls: 'info', icon: 'clock', why: `Within ${w.primary_hours}h on one platform only; not independently confirmed.`};
  } else if (age <= w.secondary_hours) fs = {k: 'recent', label: 'Recent', cls: '', icon: 'clock', why: `Between ${w.primary_hours}h and ${w.secondary_hours}h old.`};
  else fs = {k: 'older', label: 'Older', cls: '', icon: 'clock', why: `More than ${w.secondary_hours}h old.`};
  return {age, fresh, total, excluded: j.excluded, band, fs, isNew: !!(S.since && j.first_seen > S.since), new24: !j.reposted && Date.now() - Date.parse(j.first_seen) < DAY, fit: fitOf(j)};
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
const PLATFORM = {linkedin: 'LinkedIn', indeed: 'Indeed', naukri: 'Naukri', workday: 'Workday', greenhouse: 'Greenhouse', lever: 'Lever', oracle: 'Oracle', ashby: 'Ashby', successfactors: 'SuccessFactors', phenom: 'Phenom', sitemap: 'Own site map', avature: 'Avature', smartrecruiters: 'SmartRecruiters', peoplestrong: 'PeopleStrong', deutsche: 'Own site', amazon: 'Own site', career_site: 'Employer site', own_site: 'Own site'};
const pname = p => PLATFORM[p] || p;
const exLabel = id => (S.cfg.scoring.exclusions.find(x => x.id === id) || {}).label || id;
const emp = id => S.cfg.employers.find(e => e.id === id);
const bandCls = b => b === 'Tier 1' ? 't1' : b === 'Tier 2' ? 't2' : b === 'Tier 3' ? 't3' : 'x';
const applyUrl = j => safeUrl(j.apply_url) || safeUrl((j.sources.find(s => s.platform === 'linkedin') || j.sources[0] || {}).url);
const liUrl = (keywords, seconds = 86400, levels = '4,5,6', ids = null, location = 'India') =>
  'https://www.linkedin.com/jobs/search/?' + new URLSearchParams({keywords, location: location || 'India', ...(ids?.length ? {f_C: ids.join(',')} : {}), f_TPR: 'r' + seconds, sortBy: 'DD', ...(levels ? {f_E: levels} : {})});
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
  const label = {...Object.fromEntries((S.status?.queries || []).filter(q => q.kind !== 'company').map(q => [q.id, `“${q.label}” search`])),
    ...Object.fromEntries(S.cfg.employers.map(e => ['C' + String(e.n).padStart(3, '0'), `${e.name} employer search`]))};
  const names = [...new Set((via || []).map(v => label[v] || (v.startsWith('site:') ? 'employer career site' : v === 'naukri' ? 'Naukri search' : v)))];
  return names.length ? `found by ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : '';
};

/* ---------------------------------------------------------------- tracking (kept in this browser only)
   S.track holds the marks by job id. A job's id can change between scans, so each mark also leaves fingerprints in S.fps:
   the id, the ids merged into it, the role (employer + title) and the listing addresses. Any of them brings the mark back. */
const STAGES = [['saved', 'Saved'], ['applied', 'Applied'], ['interview', 'Interview'], ['offer', 'Offer'], ['rejected', 'Closed']];
const MARKS = [['', 'New'], ...STAGES, ['skip', 'Skip']];
const DONE = new Set(['applied', 'interview', 'offer', 'rejected', 'skip']);
const markOf = id => S.track[id]?.s || S._aliasMark?.[id]?.s || '';
const markName = v => (MARKS.find(m => m[0] === v) || MARKS[0])[1];

const TRACKING = /^(utm_\w+|trk|refid|trackingid|position|pagenum|currentpage|source)$/i;
const JOB_PARAM = /[?&](?:jk|j|gh_jid|ashby_jid|jobid|reqid|requisitionid)=[^&]{4,}/i;
const CO_SUFFIX = /\b(?:private|pvt|limited|ltd|llp|llc|inc|incorporated|corp|corporation|plc|co|company|group|india|services|service|technologies|technology|solutions|global)\b/g;
const GRADE_WORDS = new Set('senior junior lead leader principal expert specialist manager analyst associate assistant deputy officer executive consultant advisor director vp avp svp evp dvp president head chief managing general group staff team member level grade band role position i ii iii iv v 1 2 3 4 5 of the and for in at to hybrid remote onsite office full time permanent contract india'.split(' '));
const MOVE_GRADE = new Set(['vp', 'avp', 'svp', 'evp', 'dvp', 'director']);
const DIR_QUAL = new Set(['associate', 'assistant', 'managing', 'executive', 'senior', 'deputy']);
const MODE_NOISE = new Set(['hybrid', 'remote', 'onsite', 'wfh']);
const BASE_PLACES = ['gurugram', 'gurgaon', 'noida', 'bangalore', 'bengaluru', 'mumbai', 'navi mumbai', 'pune', 'hyderabad', 'chennai', 'delhi', 'ncr', 'kolkata', 'ahmedabad', 'gandhinagar', 'jaipur', 'kochi', 'thiruvananthapuram', 'coimbatore', 'chandigarh', 'mohali', 'indore', 'vadodara', 'india'];
let _placesCfg = null, _placesRx = null;

function normText(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function normCo(name) {
  const base = normText(name);
  const stripped = base.replace(CO_SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  return (stripped || base).replace(/\s+/g, '');
}
function placeRegex() {
  if (_placesCfg === S.cfg && _placesRx) return _placesRx;
  const loc = S.cfg?.scoring?.location;
  const all = new Set(BASE_PLACES);
  if (loc) {
    Object.keys(loc.primary?.cities || {}).forEach(c => all.add(normText(c)));
    Object.keys(loc.secondary?.cities || {}).forEach(c => all.add(normText(c)));
    (loc.state_only?.states || []).forEach(st => all.add(normText(st)));
  }
  const terms = [...all].filter(Boolean).sort((a, b) => b.length - a.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  _placesCfg = S.cfg;
  _placesRx = terms.length ? new RegExp(`\\b(?:${terms.join('|')})\\b`, 'g') : null;
  return _placesRx;
}
function normTitleCore(title) {
  let s = normText(title)
    .replace(/\b(sr|snr)\b/g, 'senior')
    .replace(/\bmodelling\b/g, 'modeling')
    .replace(/\b(?:([ased]) )?v p\b/g, (_, p) => (p || '') + 'vp')
    .replace(/\bdir\b/g, 'director')
    .replace(/\bvice president\b/g, 'vp')
    .replace(/\b(?:assistant|associate|deputy)\s+vp\b/g, 'avp')
    .replace(/\b(?:senior|executive)\s+vp\b/g, 'svp')
    .replace(/\b\d{4,}\b/g, ' ');
  const rx = placeRegex();
  if (rx) s = s.replace(rx, ' ');
  return s.split(/\s+/).filter(w => w && !MODE_NOISE.has(w));
}
function ctPrint(company, title) {
  const co = normCo(company), words = normTitleCore(title);
  if (!co || !words.some(w => !GRADE_WORDS.has(w))) return null;
  const grades = [], domain = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (DIR_QUAL.has(w) && words[i + 1] === 'director') { grades.push(w + ' director'); i++; }
    else if (MOVE_GRADE.has(w)) grades.push(w);
    else domain.push(w);
  }
  if (!domain.some(w => !GRADE_WORDS.has(w))) return null;
  return `ct:${co}|${domain.join(' ')}|${[...new Set(grades)].sort().join(' ')}`;
}
function hash64(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
function descPrint(j) {
  if (!j || ctPrint(j.company, j.title)) return null;
  const co = normCo(j.company), ex = normText(j.excerpt);
  if (!co || ex.length < 60) return null;
  return `desc:${co}|${hash64(ex.slice(0, 600))}`;
}

function normUrl(url) {                                 // the same rules as norm_url() in scanner/common.py
  let u; try { u = new URL(url); } catch (e) { return ''; }
  u.hash = '';
  if (/(^|\.)linkedin\.com$/i.test(u.hostname) && u.pathname.includes('/jobs/view/')) {
    const m = u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/);
    if (m) return `https://www.linkedin.com/jobs/view/${m[1]}`;
    u.search = '';
  } else for (const [k, v] of [...u.searchParams]) if (TRACKING.test(k) && !(k.toLowerCase() === 'position' && /^\d{5,}$/.test(v))) u.searchParams.delete(k);
  return u.href;
}
const jobUrls = j => [...new Set([...(j.sources || []).map(s => s.url), j.apply_url].map(normUrl).filter(Boolean))];
let sharedUrls = new Set();                             // addresses on more than one job, such as a general careers page
function findSharedUrls(jobs) {
  const seen = new Set(), shared = new Set();
  jobs.forEach(j => jobUrls(j).forEach(u => (seen.has(u) ? shared : seen).add(u)));
  return shared;
}
function srcPrints(u) {
  if (!u || sharedUrls.has(u)) return [];
  let p; try { p = new URL(u); } catch (e) { return []; }
  const out = [];
  if (/(^|\.)linkedin\.com$/i.test(p.hostname)) {
    const m = p.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/);
    if (m) out.push('src:linkedin:' + m[1]);
  } else if (/(^|\.)indeed\./i.test(p.hostname)) {
    const jk = p.searchParams.get('jk');
    if (jk) out.push('src:indeed:' + jk.toLowerCase());
  } else if (/(^|\.)jobvite\.com$/i.test(p.hostname)) {
    const jv = p.searchParams.get('j');
    if (jv) out.push('src:jobvite:' + jv.toLowerCase());
  }
  return out;
}
// A page address without any number or job-id parameter names no particular job, even when only one job uses it today.
function urlPrint(u) {
  if (!u || sharedUrls.has(u)) return [];
  const rest = u.replace(/^\w+:\/\/[^/]*/, '');
  const out = (/\d/.test(rest) || JOB_PARAM.test(rest)) ? ['url:' + u] : [];
  return [...out, ...srcPrints(u)];
}
const jobIds = j => [j.id, ...(j.alt_ids || [])];
function prints(j) {
  const out = [
    ...jobIds(j).map(i => 'id:' + i),
    ...[j.role_key, ...(j.alt_role_keys || [])].filter(Boolean).map(r => 'role:' + r),
    ...jobUrls(j).flatMap(urlPrint),
  ];
  const ct = ctPrint(j.company, j.title);
  if (ct) out.push(ct);
  if (j.company_raw) {
    const ctRaw = ctPrint(j.company_raw, j.title);
    if (ctRaw && ctRaw !== ct) out.push(ctRaw);
  }
  const dp = descPrint(j);
  if (dp) out.push(dp);
  return [...new Set(out)];
}
function snapOf(j) {
  const df = descPrint(j);
  return {title: j.title, company: j.company, city: j.city, url: applyUrl(j), level: j.level, tools: j.tools, score: live(j).total, ...(j.role_key ? {role_key: j.role_key} : {}), ...(df ? {desc_fp: df} : {})};
}
function snapPrints(id, t) {
  const s = t?.snap;
  const out = ['id:' + id, ...urlPrint(normUrl(s?.url))];
  if (s?.role_key) out.push('role:' + s.role_key);
  if (s?.company && s?.title) {
    const ct = ctPrint(s.company, s.title);
    if (ct) out.push(ct);
  }
  if (s?.desc_fp) out.push(s.desc_fp);
  return [...new Set(out)];
}
const saveMarks = () => { store.set('track', S.track); store.set('mark_fps', S.fps); };

function joinMarks(a, b) {                              // two records of one role: the latest stage wins, notes are kept
  if (!a || !b) return a || b;
  const [top, low] = (b.s && (!a.s || (b.at || '') > (a.at || ''))) ? [b, a] : [a, b];
  const note = [...new Set([top.note, low.note].filter(Boolean))].join('\n') || undefined, log = [...(low.log || []), ...(top.log || [])].sort((x, y) => x[1] < y[1] ? -1 : 1).slice(-12);
  return {...low, ...top, note, follow: top.follow || low.follow, snap: top.snap || low.snap, log: log.length ? log : undefined};
}
const remember = (j, id = j.id) => { const t = S.track[id]; prints(j).forEach(k => { S.fps[k] = {s: t.s, id, at: t.at}; }); };
function forget(ids) { for (const [k, f] of Object.entries(S.fps)) if (ids.has(f.id) || ids.has(k.slice(3)) && k.startsWith('id:')) delete S.fps[k]; }
function rebuildAliases(linkFps = false) {
  const alias = {};
  for (const j of S.jobs) {
    if (S.track[j.id]?.s) continue;
    const hit = prints(j).map(k => S.fps[k]).find(f => f?.s);
    if (!hit) continue;
    alias[j.id] = {s: hit.s, id: hit.id, at: hit.at};
    if (linkFps && S.track[hit.id]?.s) remember(j, hit.id);
  }
  S._aliasMark = alias;
}

/* Read the stored marks and attach them to the jobs now loaded. Runs after every load, before every change, and when another tab changes them. */
function syncMarks({save = false} = {}) {
  S.track = store.get('track', {}) || {}; S.fps = store.get('mark_fps', {}) || {};
  const track = S.track, fps = S.fps, before = JSON.stringify([track, fps]), here = new Set(S.jobs.map(j => j.id));
  const adopt = (j, old) => {                           // the record kept under an earlier id moves to the job's present id
    track[j.id] = joinMarks(track[j.id], track[old]);
    if (!here.has(old)) { delete track[old]; Object.values(fps).forEach(f => { if (f.id === old) f.id = j.id; }); }
  };
  sharedUrls = findSharedUrls(S.jobs);
  for (const [id, t] of Object.entries(track)) if (t.s && !here.has(id)) {      // roles no longer listed under this id
    for (const k of snapPrints(id, t)) fps[k] ||= {s: t.s, id, at: t.at};
  }
  for (const j of S.jobs) {
    (j.alt_ids || []).forEach(a => { if (track[a] && !here.has(a)) adopt(j, a); });
    if (!track[j.id]?.s) {
      const hit = prints(j).map(k => fps[k]).find(f => f?.s);
      if (hit && hit.id !== j.id) {
        if (track[hit.id]?.s && !here.has(hit.id)) adopt(j, hit.id);
        else if (!track[hit.id]?.s && !here.has(hit.id)) {
          track[j.id] = joinMarks({s: hit.s, at: hit.at, log: [[hit.s, hit.at]], snap: snapOf(j)}, track[j.id]);
          Object.values(fps).forEach(f => { if (f.id === hit.id) f.id = j.id; });
        }
      } else if (hit && hit.id === j.id) {
        track[j.id] = joinMarks({s: hit.s, at: hit.at, log: [[hit.s, hit.at]], snap: snapOf(j)}, track[j.id]);
      }
    }
    if (track[j.id]?.s) remember(j);
  }
  rebuildAliases(true);
  if (save && JSON.stringify([track, fps]) !== before) saveMarks();
}
function setMarks(ids, value) {
  syncMarks();
  const now = new Date().toISOString();
  for (const rawId of ids) {
    const alias = S._aliasMark?.[rawId];
    const canonical = (alias && S.track[alias.id]?.s) ? alias.id : rawId;
    const old = S.track[rawId] || S.track[canonical], j = S.jobs.find(x => x.id === rawId);
    if (!value) {                                       // back to New: nothing may bring the old mark back
      const all = new Set([rawId, canonical]);
      const addJob = x => { if (x) jobIds(x).forEach(i => all.add(i)); };
      addJob(j); addJob(S.jobs.find(x => x.id === canonical));
      for (const [sid, am] of Object.entries(S._aliasMark || {})) if (all.has(am.id)) { all.add(sid); addJob(S.jobs.find(x => x.id === sid)); }
      const deadPrints = new Set();
      for (const x of S.jobs) if (all.has(x.id)) prints(x).forEach(k => deadPrints.add(k));
      if (S.track[canonical]) snapPrints(canonical, S.track[canonical]).forEach(k => deadPrints.add(k));
      if (S.track[rawId]) snapPrints(rawId, S.track[rawId]).forEach(k => deadPrints.add(k));
      for (const [otherId, ot] of Object.entries(S.track)) {
        if (all.has(otherId) || ot?.s !== 'skip') continue;
        const oj = S.jobs.find(x => x.id === otherId);
        const ops = [...(oj ? prints(oj) : []), ...snapPrints(otherId, ot)];
        if (ops.some(k => deadPrints.has(k))) {
          all.add(otherId);
          addJob(oj);
          ops.forEach(k => deadPrints.add(k));
        }
      }
      forget(all); deadPrints.forEach(k => delete S.fps[k]);
      all.forEach(i => delete S.track[i]);
      if (old?.note || old?.follow) S.track[canonical] = {...old, s: ''};
      continue;
    }
    if (canonical !== rawId && S.track[canonical]?.s) {
      S.track[rawId] = joinMarks(S.track[canonical], S.track[rawId]);
      delete S.track[canonical];
      Object.values(S.fps).forEach(f => { if (f.id === canonical) f.id = rawId; });
    }
    const prev = S.track[rawId];
    // A short copy is kept, so a tracked role stays in the tracker after the listing disappears from the scan.
    S.track[rawId] = {...prev, s: value, at: prev?.s === value ? prev.at : now, log: [...(prev?.log || []), [value, now]].slice(-12), snap: j ? snapOf(j) : prev?.snap};
    if (j) remember(j); else Object.values(S.fps).forEach(f => { if (f.id === rawId) Object.assign(f, {s: value, at: S.track[rawId].at}); });
  }
  rebuildAliases(true);
  saveMarks();
}
const setMark = (id, value) => setMarks([id], value);
function setTrackField(id, field, value) {
  syncMarks();
  const j = S.jobs.find(x => x.id === id), old = S.track[id] || {s: ''};
  if (!old.snap && j) old.snap = snapOf(j);
  S.track[id] = {...old, [field]: value || undefined};
  if (!S.track[id].s && !S.track[id].note && !S.track[id].follow) delete S.track[id];
  saveMarks();
}
const followDue = () => Object.entries(S.track).filter(([, t]) => t.follow && t.follow <= today() && !['rejected', 'skip'].includes(t.s));

/* ---------------------------------------------------------------- cities */
const cityList = j => { const all = [...new Set([j.city, ...(j.cities || [])])].filter(Boolean); return all.length > 1 ? all.filter(c => c !== 'Elsewhere in India') : all; };
// Small towns share one entry in the city filter.
const cityGroup = c => { const l = S.cfg.scoring.location; return l.primary.cities[c] || l.secondary.cities[c] || l.state_only.states.includes(c) || c === 'Remote' ? c : 'Elsewhere in India'; };
const cityGroups = j => [...new Set(cityList(j).map(cityGroup))];
const inCity = (j, c) => !c || cityList(j).includes(c) || cityGroups(j).includes(c);

/* ---------------------------------------------------------------- filters */
/* Roles still open to you: qualifying, not skipped or applied to, and not a repost while those are hidden. Every count uses this. */
const openRoles = () => base().filter(({j, L}) => !L.excluded && !DONE.has(markOf(j.id)) && !(S.f.hideReposts && j.reposted) && !window.VP?.state?.isMuted(j.company) && !window.VP?.state?.isSnoozedActive(j.id));
function base() { return S.jobs.filter(j => !j.closed).map(j => ({j, L: live(j)})); }
const SORTS = {
  score: r => (window.VP?.state?.ext?.prefs?.useCustomWeights && VP.state.ext.prefs.customWeights && window.VP?.analytics) ? VP.analytics.simScore(r.j, r.L, VP.state.ext.prefs.customWeights) : r.L.total,
  posted: r => -(r.L.age ?? 1e9), company: r => r.j.company.toLowerCase(), applicants: r => -(r.j.applicants_n ?? 1e9), fit: r => r.L.fit ?? -1, tools: r => r.j.tools.length,
};
function filtered(f = S.f) {
  const qRaw = (f.q || '').trim();
  const words = window.VP?.search ? null : qRaw.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = base().filter(({j, L}) => {
    if (!f.excluded && L.excluded) return false;
    if (f.window && (L.age == null || L.age > f.window)) return false;
    if (f.bands.size && !f.bands.has(L.band)) return false;
    if (f.tools.size) {
      const ok = f.toolMode === 'any' ? [...f.tools].some(t => j.tools.includes(t)) : [...f.tools].every(t => j.tools.includes(t));
      if (!ok) return false;
    }
    if (f.category && j.category !== f.category) return false;
    if (f.company && j.company !== f.company) return false;
    if (!f.company && window.VP?.state?.isMuted(j.company)) return false;
    if (!f.showSnoozed && window.VP?.state?.isSnoozedActive(j.id)) return false;
    if (!inCity(j, f.city)) return false;
    if (f.platform && !j.platforms.includes(f.platform)) return false;
    if (f.level && j.level !== f.level) return false;
    if (f.func && j.function !== f.func) return false;
    if (f.mode && (j.work_mode || 'Not stated') !== f.mode) return false;
    if (f.years && j.exp_years && j.exp_years.min > +f.years) return false;
    if (f.target && !j.employer_id) return false;
    if (f.verified && L.fs.k !== 'verified') return false;
    if (f.isNew && !L.isNew) return false;
    if (f.onlyNew && !L.new24) return false;
    if (f.hideReposts && j.reposted) return false;
    if (f.hideDone && DONE.has(markOf(j.id))) return false;
    if (window.VP?.search && !VP.search.extraFacetMatch(j, L, f)) return false;
    if (qRaw) {
      if (window.VP?.search) { if (!VP.search.matchesQuery(j, L, qRaw)) return false; }
      else { const text = `${j.title} ${j.company} ${j.company_raw || ''} ${(j.locations || [j.location]).join(' ')} ${cityList(j).join(' ')} ${j.level} ${j.function} ${j.tools.join(' ')}`.toLowerCase(); if (!words.every(w => text.includes(w))) return false; }
    }
    return true;
  });
  const {key, dir} = S.sort, val = SORTS[key] || SORTS.posted;
  return rows.sort((a, b) => (a.L.excluded ? 1 : 0) - (b.L.excluded ? 1 : 0) || (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * dir || (a.L.age ?? 1e9) - (b.L.age ?? 1e9));
}
const extraFilterCount = () => {
  const f = S.f;
  return f.tools.size + (f.excludeTools?.size || 0) + (f.toolMode === 'any' ? 1 : 0)
    + ['level', 'func', 'mode', 'years', 'company', 'minScore', 'minFit', 'maxApplicants', 'freshState', 'tag', 'priority'].filter(k => f[k]).length
    + ['hasSalary', 'multiSource', 'watchedOnly', 'unviewedOnly', 'showSnoozed'].filter(k => f[k]).length;
};

/* Filters live in the address bar, so a view can be bookmarked, saved or sent to someone. */
// hideDone and hideReposts are on unless a link says otherwise, so no link brings skipped jobs back by accident.
const FLAGS = ['target', 'verified', 'onlyNew', 'isNew', 'excluded', 'hasSalary', 'multiSource', 'watchedOnly', 'unviewedOnly', 'showSnoozed'], HIDES = ['hideDone', 'hideReposts'], TEXTS = ['category', 'city', 'platform', 'level', 'func', 'mode', 'years', 'company', 'minScore', 'minFit', 'maxApplicants', 'freshState', 'tag', 'priority', 'q'];
function encodeView() {
  const f = S.f, p = new URLSearchParams();
  p.set('w', f.window);
  if (f.bands.size) p.set('tier', [...f.bands].map(b => b.slice(5)).join(','));
  if (f.tools.size) p.set('tools', [...f.tools].join(','));
  if (f.excludeTools?.size) p.set('xtools', [...f.excludeTools].join(','));
  if (f.toolMode === 'any') p.set('tmode', 'any');
  TEXTS.forEach(k => f[k] && p.set(k, f[k]));
  const on = FLAGS.filter(k => f[k]); if (on.length) p.set('on', on.join(','));
  const off = HIDES.filter(k => !f[k]); if (off.length) p.set('off', off.join(','));
  if (S.sort.key !== 'posted' || S.sort.dir !== -1) p.set('sort', (S.sort.dir < 0 ? '-' : '') + S.sort.key);
  return p.toString();
}
function decodeView(text) {
  const p = new URLSearchParams(text), f = blankFilters(), list = k => (p.get(k) || '').split(',').filter(Boolean);
  f.window = [30, 72, 168].includes(+p.get('w')) ? +p.get('w') : 0;
  f.bands = new Set(list('tier').filter(n => '123'.includes(n)).map(n => 'Tier ' + n)); f.tools = new Set(list('tools'));
  f.excludeTools = new Set(list('xtools'));
  f.toolMode = p.get('tmode') === 'any' ? 'any' : 'all';
  TEXTS.forEach(k => { f[k] = p.get(k) || ''; });
  list('on').forEach(k => { if (FLAGS.includes(k)) f[k] = true; });
  list('off').forEach(k => { if (HIDES.includes(k)) f[k] = false; });
  S.f = f; S.limit = 50;
  const sort = p.get('sort') || '-posted', key = sort.replace('-', '');
  S.sort = {key: SORTS[key] ? key : 'posted', dir: sort[0] === '-' ? -1 : 1};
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
    if (window.VP?.state) VP.state.ext.offlineSnapshot = null;
    window.VP?.data?.mergeCustomJobs?.();
    syncMarks({save: true});
    if (window.VP?.data?.saveSnapshot) VP.data.saveSnapshot(cfg, status, jobs.jobs || []);
    return changed;
  } catch (e) {
    try {
      const cached = await window.VP?.data?.idbGet?.('latest');
      if (cached?.cfg && cached?.status && Array.isArray(cached?.jobs)) {
        Object.assign(S, {cfg: cached.cfg, status: cached.status, jobs: cached.jobs, loadError: null, loaded: true});
        if (window.VP?.state) VP.state.ext.offlineSnapshot = cached.savedAt || new Date().toISOString();
        window.VP?.data?.mergeCustomJobs?.();
        syncMarks({save: false});
        return true;
      }
    } catch (ce) { /* fall through to loadError */ }
    S.loadError = e.message; S.loaded = true; return false;
  }
}
