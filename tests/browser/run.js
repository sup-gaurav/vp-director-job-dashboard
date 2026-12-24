/* Loads the dashboard in frames, runs both sets of checks and reports to test_browser.py. */
const checks = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (suite, name, ok, detail = '') => {
  checks.push({suite, name, ok: !!ok, detail: ok ? '' : String(detail)});
  const li = document.createElement('li'); li.textContent = `${suite}: ${name} ${ok ? '' : '✗ ' + detail}`; if (!ok) li.className = 'bad'; document.querySelector('#log').append(li);
};
async function until(test, what) { for (let i = 0; i < 400; i++) { try { const v = await test(); if (v) return v; } catch (e) { /* not ready */ } await wait(25); } throw new Error('timed out: ' + what); }
/* A full page load, as after pressing the browser's reload button. */
async function open(frame, hash = '') {
  const el = document.querySelector('#' + frame), stamp = Math.random();
  el.src = `/site/?${stamp}${hash}`;
  await until(() => el.contentWindow.location.search === '?' + stamp && el.contentWindow.eval('S.loaded && !!S.cfg'), 'page load');
  return el.contentWindow;
}
(async () => {
  try {
    localStorage.clear();
    const win = await open('a'), source = await (await fetch('/browser/page.js')).text();
    for (const [name, ok, detail] of await win.eval(source)) check('page', name, ok, detail);
    await (await import('/browser/marks.js')).default({check: (...a) => check('marks', ...a), open, until, wait});
  } catch (e) { check('run', 'finished without an error', false, e.stack || e); }
  const bad = checks.filter(c => !c.ok).length;
  document.querySelector('#sum').textContent = `${checks.length - bad} of ${checks.length} passed`;
  await fetch('/result', {method: 'POST', body: JSON.stringify(checks)});
})();
