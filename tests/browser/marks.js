/* Skipped and applied jobs must stay away, whatever a later scan does to their id. Drives the page from outside with real clicks and full reloads. */
export default async function ({check, open, until, wait}) {
  let win = document.querySelector('#a').contentWindow;
  const q = s => win.document.querySelector(s), S = () => win.eval('S'), js = code => win.eval(code);
  const click = s => { const n = q(s); if (!n) throw new Error('missing ' + s); n.click(); };
  const change = (s, v) => { const n = q(s); if (!n) throw new Error('missing ' + s); n.type === 'checkbox' ? n.checked = v : n.value = v; n.dispatchEvent(new win.Event('change', {bubbles: true})); };
  const listed = id => js('filtered()').some(x => x.j.id === id), picked = id => !!q(`.top10 [data-open="${id}"]`);
  const shown = () => +q('[data-testid="text-count"]').textContent.split(' ')[0], text = s => q(s)?.textContent || '';
  const original = await (await fetch('/site/data/jobs.json')).json(), copy = v => JSON.parse(JSON.stringify(v));
  const publish = jobs => fetch('/fixture/jobs.json', {method: 'POST', body: JSON.stringify({...original, jobs})});       // what the next scan would publish
  const reload = async (hash = '#shortlist?w=0') => { win = await open('a', hash); };
  const fresh = async (jobs = original.jobs) => { await publish(jobs); localStorage.clear(); await reload(); };
  const byTitle = t => original.jobs.find(j => j.title.includes(t));
  const stored = k => JSON.parse(localStorage.getItem('vpdir.' + k) || '{}');

  // ---- defaults: newest first, reposts hidden
  localStorage.clear(); await publish(original.jobs); win = await open('a');
  check('newest first by default', S().sort.key === 'posted' && S().sort.dir === -1 && /Posted\s*↓/.test(text('[data-testid="sort-posted"]')), JSON.stringify(S().sort));
  await reload();
  const ages = js('filtered()').map(x => x.L.age);
  check('rows run from new to old', ages.length > 20 && ages.every((a, i) => !i || a >= ages[i - 1]));
  const again = byTitle('Listed Again'), old = byTitle('Old Posting'), multi = byTitle('Multi City');
  check('scanner flagged both reposts', again.reposted && old.reposted && !multi.reposted);
  check('reposts are hidden and counted', q('[data-t="hideReposts"]').checked && !listed(again.id) && !listed(old.id) && text('[data-testid="text-hidden-reposts"]').includes('2 reposts hidden'), text('.head .sub'));
  const n = shown(); change('[data-t="hideReposts"]', false);
  check('turning the filter off shows them', shown() === n + 2 && listed(old.id));
  const badge = q(`tr[data-open="${old.id}"] [data-testid="tag-repost"]`);
  check('repost badge gives the first date', badge && badge.title.includes('First posted ' + js(`fmtIST('${old.original_posted_at}')`)), badge?.title);
  check('reposts come last in the Top 10', js("[...document.querySelectorAll('.top10 .pick')].map(p => !!p.querySelector('[data-testid=\"tag-repost\"]'))").every((r, i, l) => !i || r >= l[i - 1]));
  change('[data-t="hideReposts"]', true);
  const plus = q(`tr[data-open="${multi.id}"] [data-testid="tag-cities"]`);
  check('several cities show as one row', plus?.textContent === '+2' && ['Pune', 'Mumbai', 'Coimbatore'].every(c => plus.title.includes(c)), plus?.title);
  click(`tr[data-open="${multi.id}"]`); check('role panel lists every city', ['Pune', 'Mumbai', 'Coimbatore'].every(c => text('[data-testid="drawer-cities"]').includes(c))); click('[data-act="close-drawer"]');
  change('[data-f="city"]', 'Mumbai'); check('city filter finds a role by its second city', listed(multi.id));
  check('Top 10 follows the city filter', js("[...document.querySelectorAll('.top10 [data-open]')].map(b => b.dataset.open)").every(id => js(`inCity(S.jobs.find(j => j.id === '${id}'), 'Mumbai')`)) && !!q('.pick')); change('[data-f="city"]', '');
  change('[data-t="onlyNew"]', true); check('New in 24h', shown() > 0 && shown() < n && js('filtered()').every(x => Date.now() - Date.parse(x.j.first_seen) < 864e5) && !!q('tbody .tag.new')); change('[data-t="onlyNew"]', false);

  // ---- one-click Skip
  await fresh();
  const total = shown(), tab = () => +text('[data-testid="tab-shortlist"] .n'), kpi = () => +text('[data-testid="kpi-0"] .v'), first = q('.pick [data-skip]').dataset.skip, was = [tab(), kpi()];
  const inPrimary = js(`live(S.jobs.find(j => j.id === '${first}')).age <= 30`) ? 1 : 0;
  check('every pick has a Skip button', js("document.querySelectorAll('.pick').length === document.querySelectorAll('.pick [data-skip]').length") && !!q('[data-testid="button-skip-pick-10"]'));
  click('[data-testid="button-skip-pick-1"]');
  check('Skip removes the role from picks and list', !picked(first) && !listed(first) && shown() === total - 1 && js("document.querySelectorAll('.pick').length") === 10);
  check('tab count and tiles leave it out', tab() === was[0] - inPrimary && kpi() === was[1] - inPrimary, `${was} -> ${tab()},${kpi()}`);
  check('hidden roles are counted', text('[data-testid="text-hidden-done"]').includes('1 skipped or applied hidden'));
  click('#undo'); check('Undo brings it back', listed(first) && !Object.keys(stored('track')).length && !Object.keys(stored('mark_fps')).length); click('[data-testid="button-skip-pick-1"]');
  const second = js('filtered()')[3].j.id; change(`tr [data-mark="${second}"]`, 'skip'); check('Skip from the Track menu', !listed(second));
  const third = js('filtered()')[5].j.id; change(`tr [data-mark="${third}"]`, 'applied'); check('Applied is hidden too', !listed(third) && shown() === total - 3);
  await reload(); check('still hidden after a full reload', ![first, second, third].some(listed) && shown() === total - 3);
  click('[data-act="clear"]'); check('Clear filters keeps them hidden', q('[data-t="hideDone"]').checked && q('[data-t="hideReposts"]').checked && ![first, second, third].some(listed) && shown() === total - 3);
  change('[data-f="category"]', 'A'); q('#q').value = 'zzz'; q('#q').dispatchEvent(new win.Event('input', {bubbles: true})); await wait(200); click('[data-testid="button-clear"]');
  check('Clear from the empty list keeps them hidden', ![first, second, third].some(listed) && shown() === total - 3);
  for (const i of [0, 1, 2, 3, 4]) { click(`[data-testid="kpi-${i}"]`); if (![first, second, third].some(listed)) continue; check(`tile ${i} keeps them hidden`, false); }
  click('[data-testid="kpi-0"]'); check('a tile opens as many roles as it counts', shown() === kpi(), `${shown()} / ${kpi()}`);
  await reload('#shortlist?w=30&on=verified'); check('an old link keeps them hidden', ![first, second, third].some(listed) && q('[data-t="hideDone"]').checked);
  await reload(); change('[data-t="hideDone"]', false); check('they can still be shown on request', [first, second, third].every(listed)); await reload(win.location.hash); check('and that choice survives a reload', listed(first));

  // ---- the next scan gives the job another id
  const renamed = async (name, edit) => {
    await fresh();
    const id = js('filtered()').find(x => x.j.sources[0].platform === 'indeed').j.id, before = shown();
    change(`tr [data-mark="${id}"]`, 'skip');
    const jobs = copy(original.jobs), job = jobs.find(j => j.id === id);
    Object.assign(job, {id: 'feedbeef' + id.slice(8), alt_ids: [], role_key: 'other|other', apply_url: null, sources: [{...job.sources[0], url: 'https://in.indeed.com/viewjob?jk=changed77'}]}, edit(copy(job)));
    await publish(jobs); await reload();
    check(`skip survives a new id: ${name}`, js(`S.jobs.some(j => j.id === '${job.id}')`) && !listed(job.id) && !picked(job.id) && shown() === before - 1, `${shown()} of ${before}`);
    check(`one record per role: ${name}`, Object.keys(stored('track')).join() === job.id && js(`S.track['${job.id}'].s`) === 'skip', Object.keys(stored('track')).join());
    return {id, job, jobs, before};
  };
  await renamed('same role_key', j => ({role_key: j.role_key}));
  await renamed('listed in alt_ids', j => ({alt_ids: ['0ld', j.id]}));
  const moved = await renamed('same address with tracking added', j => ({sources: [{...j.sources[0], url: j.sources[0].url + '?utm_source=x&trk=y&position=4#top'}]}));
  // a role skipped after two entries were joined, then listed again under the other entry's id
  await fresh(original.jobs.map(j => j.id === moved.id ? {...j, alt_ids: ['abcdef012345']} : j)); change(`tr [data-mark="${moved.id}"]`, 'skip');
  await publish(original.jobs.map(j => j.id === moved.id ? {...j, id: 'abcdef012345', alt_ids: [], role_key: 'x|y', apply_url: null, sources: [{...j.sources[0], url: 'https://in.indeed.com/viewjob?jk=other99'}]} : j)); await reload();
  check('skip covers the ids joined into a role', js("S.jobs.some(j => j.id === 'abcdef012345')") && !listed('abcdef012345')); await publish(moved.jobs); await fresh(moved.jobs); change(`tr [data-mark="${moved.job.id}"]`, 'skip');
  // back to New: no trace may hide it again
  click('[data-tab="tracker"]'); click('details.fold summary'); change(`[data-mark="${moved.job.id}"]`, '');
  check('New removes every trace', !Object.keys(stored('track')).length && !Object.keys(stored('mark_fps')).length, JSON.stringify(stored('mark_fps')));
  await reload(); check('and the role is listed again', listed(moved.job.id)); await publish(original.jobs); await reload(); check('also under its earlier id', listed(moved.id));

  // ---- marks saved before this version have no fingerprints
  await fresh(); const legacy = js('filtered()')[2].j;
  localStorage.setItem('vpdir.track', JSON.stringify({oldcityid1: {s: 'skip', at: '2026-12-20T00:00:00Z'}, gone2: {s: 'skip', at: '2026-12-20T00:00:00Z', snap: {title: 'T', url: js('filtered()')[4].j.sources[0].url}}}));
  const byAddress = js('filtered()')[4].j.id, merged = copy(original.jobs); merged.find(j => j.id === legacy.id).alt_ids = ['oldcityid1'];
  await publish(merged); await reload(); check('earlier marks carry over', !listed(legacy.id) && !listed(byAddress));

  // ---- an address used by several jobs says nothing about any of them
  const [x, y] = original.jobs.filter(j => !j.excluded && !j.reposted).slice(0, 2).map(j => j.id), page = 'https://careers.example.com/apply/2026';
  const share = original.jobs.map(j => [x, y].includes(j.id) ? {...j, apply_url: page} : j);
  await fresh(share); change(`tr [data-mark="${x}"]`, 'skip'); await reload();
  check('a shared address does not hide another job', !listed(x) && listed(y) && !Object.keys(stored('mark_fps')).some(k => k.includes('careers.example.com')));

  // ---- one place per role in the Top 10
  const best = js('filtered()').filter(r => r.L.age <= 30).sort((a, b) => b.L.total - a.L.total)[0].j;
  await fresh([...original.jobs, {...copy(original.jobs.find(j => j.id === best.id)), id: 'twin0001'}]);
  check('a role takes one place in the Top 10', js("[...document.querySelectorAll('.top10 .t')].map(t => t.textContent)").filter(t => t === best.title).length === 1);

  // ---- a second tab
  await fresh(); const other = await open('b', '#shortlist?w=0'), target = js('filtered()')[1].j.id, otherHas = () => other.eval('filtered()').some(r => r.j.id === target);
  check('second tab starts with the role', otherHas()); change(`tr [data-mark="${target}"]`, 'skip');
  await until(() => !otherHas(), 'second tab to follow'); check('second tab hides it at once', true);
  const more = other.eval('filtered()')[6].j.id; other.eval(`markMany(['${more}'], 'applied')`); await until(() => !listed(more), 'first tab to follow');
  check('marks from both tabs are kept', stored('track')[target]?.s === 'skip' && stored('track')[more]?.s === 'applied');

  // ---- backup
  const data = js("JSON.stringify({kind: 'vpdir-backup', track: S.track, mark_fps: S.fps})"); await fresh();
  await js('restore')(new win.File([data], 'b.json')); check('a backup brings marks and fingerprints back', !listed(target) && !listed(more) && Object.keys(stored('mark_fps')).some(k => k.startsWith('role:')));
  localStorage.clear(); await publish(original.jobs);
}
