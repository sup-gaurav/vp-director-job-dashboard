/* VP & Director Dashboard: modular extension state & helpers.
   Keeps vpdir.track and vpdir.mark_fps 100% untouched for backward compatibility. */
'use strict';

window.VP = window.VP || {};

(function () {
  // Additional inline SVG icons using the existing icon style.
  Object.assign(ICONS, {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    menu: '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1"/>',
    pin: '<path d="m12 17 0 5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.88 9.88A3 3 0 1 0 14.12 14.12"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4"/><path d="M12 17h.01"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="1"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M8 10h.01M16 10h.01M8 14h.01M16 14h.01"/>',
    columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>',
    spark: '<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z"/>',
  });

  const DEFAULT_TAGS = ['Dream Role', 'Warm Referral', 'Strong Comp', 'Stretch', 'Needs Prep'];
  const DEFAULT_COLS = {
    fit: false,
    tools: true,
    exp: false,
    mode: false,
    salary: false,
    tier: true,
    tags: true,
    applicants: true,
    platforms: true,
  };
  const DEFAULT_PREFS = {
    density: 'comfortable',
    pageSize: 50,
    cols: {...DEFAULT_COLS},
    splitPane: false,
    startupTab: 'shortlist',
    defaultWindow: 30,
    pollMinutes: 15,
    highContrast: false,
    fontScale: '100',
    timeFormat: 'ist24',
    showShortcutHints: true,
    tourDismissed: false,
    customWeights: null,
    useCustomWeights: false,
  };
  const DEFAULT_GOALS = {
    applications: 5,
    outreach: 10,
    saved: 15,
  };

  const coKey = name => String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  const ext = {
    meta: store.get('meta', {}) || {},
    prefs: {...DEFAULT_PREFS, ...(store.get('prefs', {}) || {}), cols: {...DEFAULT_COLS, ...((store.get('prefs', {}) || {}).cols || {})}},
    watchlist: Array.isArray(store.get('watchlist', [])) ? store.get('watchlist', []) : [],
    blocklist: Array.isArray(store.get('blocklist', [])) ? store.get('blocklist', []) : [],
    recent: Array.isArray(store.get('recent', [])) ? store.get('recent', []) : [],
    viewed: store.get('viewed', {}) || {},
    templates: Array.isArray(store.get('templates', [])) ? store.get('templates', []) : [],
    goals: {...DEFAULT_GOALS, ...(store.get('goals', {}) || {})},
    custom_jobs: Array.isArray(store.get('custom_jobs', [])) ? store.get('custom_jobs', []) : [],
    custom_searches: Array.isArray(store.get('custom_searches', [])) ? store.get('custom_searches', []) : [],
    snooze: store.get('snooze', {}) || {},
    emp_notes: store.get('emp_notes', {}) || {},
    check_history: store.get('check_history', {}) || {},
    // Ephemeral UI state
    drawerTab: 'overview',
    trackerView: 'board',
    trackerF: {q: '', priority: '', tag: '', staleOnly: false, showSnoozed: false},
    trackerSort: {key: 'follow', dir: 1},
    trackerSelected: new Set(),
    empSort: {key: 'category', dir: 1},
    empExtra: {tier: '', portal: '', watchedOnly: false, hideMuted: true},
    launcherGapsOnly: false,
    page: 1,
    previewId: null,
    offlineSnapshot: null,
  };

  function reloadExt() {
    ext.meta = store.get('meta', {}) || {};
    const savedPrefs = store.get('prefs', {}) || {};
    ext.prefs = {...DEFAULT_PREFS, ...savedPrefs, cols: {...DEFAULT_COLS, ...(savedPrefs.cols || {})}};
    ext.watchlist = Array.isArray(store.get('watchlist', [])) ? store.get('watchlist', []) : [];
    ext.blocklist = Array.isArray(store.get('blocklist', [])) ? store.get('blocklist', []) : [];
    ext.recent = Array.isArray(store.get('recent', [])) ? store.get('recent', []) : [];
    ext.viewed = store.get('viewed', {}) || {};
    ext.templates = Array.isArray(store.get('templates', [])) ? store.get('templates', []) : [];
    ext.goals = {...DEFAULT_GOALS, ...(store.get('goals', {}) || {})};
    ext.custom_jobs = Array.isArray(store.get('custom_jobs', [])) ? store.get('custom_jobs', []) : [];
    ext.custom_searches = Array.isArray(store.get('custom_searches', [])) ? store.get('custom_searches', []) : [];
    ext.snooze = store.get('snooze', {}) || {};
    ext.emp_notes = store.get('emp_notes', {}) || {};
    ext.check_history = store.get('check_history', {}) || {};
  }

  function saveExt(key) {
    store.set(key, ext[key]);
  }

  function getMeta(id) {
    return ext.meta[id] || {};
  }

  function setMeta(id, patch) {
    const prev = ext.meta[id] || {};
    const next = {...prev, ...patch, _at: new Date().toISOString()};
    // Clean empty optional keys
    for (const [k, v] of Object.entries(next)) {
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) {
        if (k !== '_at') delete next[k];
      }
    }
    const keys = Object.keys(next).filter(k => k !== '_at');
    if (!keys.length) delete ext.meta[id];
    else ext.meta[id] = next;
    saveExt('meta');
    return ext.meta[id] || {};
  }

  function getPref(k, fallback) {
    return ext.prefs[k] !== undefined ? ext.prefs[k] : fallback;
  }

  function setPref(k, v) {
    ext.prefs[k] = v;
    saveExt('prefs');
  }

  const isWatched = company => ext.watchlist.includes(coKey(company));
  const isMuted = company => ext.blocklist.includes(coKey(company));
  const isSnoozedActive = id => {
    const sn = ext.snooze[id];
    return !!(sn && sn.until && sn.until > today());
  };
  const isSnoozeDue = id => {
    const sn = ext.snooze[id];
    return !!(sn && sn.until && sn.until <= today());
  };
  const isViewed = id => !!ext.viewed[id];
  const getRolePriority = id => getMeta(id).priority || '';
  const getRoleTags = id => Array.isArray(getMeta(id).tags) ? getMeta(id).tags : [];
  const getAllTags = () => {
    const set = new Set(DEFAULT_TAGS);
    Object.values(ext.meta).forEach(m => (m.tags || []).forEach(t => t && set.add(t)));
    return [...set];
  };

  const PRIO_LABEL = {high: 'P1', med: 'P2', low: 'P3'};
  const PRIO_CLASS = {high: 'prio-p1', med: 'prio-p2', low: 'prio-p3'};

  window.VP.state = {
    DEFAULT_TAGS,
    DEFAULT_COLS,
    DEFAULT_PREFS,
    DEFAULT_GOALS,
    PRIO_LABEL,
    PRIO_CLASS,
    ext,
    coKey,
    reloadExt,
    saveExt,
    getMeta,
    setMeta,
    getPref,
    setPref,
    isWatched,
    isMuted,
    isSnoozedActive,
    isSnoozeDue,
    isViewed,
    getRolePriority,
    getRoleTags,
    getAllTags,
  };
})();
