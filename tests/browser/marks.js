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

  // ---- regression checks: cross-scan drift, siblings, generic titles, legacy snapshots, and UI leaks
  // 1) 3-part role_key split/mutation with new id and url
  await fresh();
  const baseJob = copy(original.jobs.find(j => !j.excluded && !j.reposted));
  const splitV1 = {...copy(baseJob), id: 'split111111111', alt_ids: [], role_key: 'citi|vp risk', alt_role_keys: [], title: 'VP - Risk Analytics', company: 'Citi', apply_url: null, sources: [{...baseJob.sources[0], platform: 'indeed', url: 'https://in.indeed.com/viewjob?jk=split1a'}]};
  await fresh([splitV1, ...original.jobs.filter(j => j.id !== baseJob.id)]);
  change(`tr [data-mark="${splitV1.id}"]`, 'skip');
  const splitV2 = {...copy(splitV1), id: 'split222222222', role_key: 'citi|vp risk|deadbeef123456', sources: [{...baseJob.sources[0], platform: 'career_site', url: 'https://jobs.citi.com/job/risk/999001'}]};
  await publish([splitV2, ...original.jobs.filter(j => j.id !== baseJob.id)]); await reload();
  check('skip survives 3-part role_key split', js(`S.jobs.some(j => j.id === '${splitV2.id}')`) && !listed(splitV2.id) && Object.keys(stored('track')).join() === splitV2.id, Object.keys(stored('track')).join());

  // 2) title suffix/city/grade-order drift
  const orderV1 = {...copy(baseJob), id: 'order111111111', alt_ids: [], role_key: 'mufg|fde avp', alt_role_keys: [], title: 'Forward Deployed Engineer - Assistant Vice President', company: 'MUFG', apply_url: null, sources: [{...baseJob.sources[0], platform: 'linkedin', url: 'https://www.linkedin.com/jobs/view/88112233'}]};
  await fresh([orderV1, ...original.jobs.filter(j => j.id !== baseJob.id)]);
  change(`tr [data-mark="${orderV1.id}"]`, 'skip');
  const orderV2 = {...copy(orderV1), id: 'order222222222', role_key: 'other|completelydifferent', title: 'Assistant Vice President, Forward Deployed Engineer (Hybrid) - Pune', sources: [{...baseJob.sources[0], platform: 'career_site', url: 'https://careers.mufg.com/job/889944'}]};
  await publish([orderV2, ...original.jobs.filter(j => j.id !== baseJob.id)]); await reload();
  check('skip survives title suffix, city and grade-order drift', js(`S.jobs.some(j => j.id === '${orderV2.id}')`) && !listed(orderV2.id));

  // 3) company name / registry normalization
  const coV1 = {...copy(baseJob), id: 'co111111111111', alt_ids: [], role_key: 'emerson electric|director risk sql', alt_role_keys: [], title: 'Director - Risk SQL', company: 'Emerson Electric India Pvt Ltd', apply_url: null, sources: [{...baseJob.sources[0], platform: 'indeed', url: 'https://in.indeed.com/viewjob?jk=emer11'}]};
  await fresh([coV1, ...original.jobs.filter(j => j.id !== baseJob.id)]);
  change(`tr [data-mark="${coV1.id}"]`, 'skip');
  const coV2 = {...copy(coV1), id: 'co222222222222', role_key: 'emerson-electric|director risk sql', company: 'Emerson Electric', sources: [{...baseJob.sources[0], platform: 'career_site', url: 'https://emerson.example/jobs/554433'}]};
  await publish([coV2, ...original.jobs.filter(j => j.id !== baseJob.id)]); await reload();
  check('skip survives company name and registry normalization', js(`S.jobs.some(j => j.id === '${coV2.id}')`) && !listed(coV2.id));

  // 4) immediate sibling twin hiding + Undo + reset to New
  const sib1 = {...copy(baseJob), id: 'sib11111111111', alt_ids: [], role_key: 'barclays|sib analytics vp', alt_role_keys: [], title: 'Analytics Lead - Vice President', company: 'Barclays', apply_url: null, sources: [{...baseJob.sources[0], platform: 'linkedin', url: 'https://www.linkedin.com/jobs/view/77110011'}]};
  const sib2 = {...copy(sib1), id: 'sib22222222222', role_key: 'barclays|sib analytics vp hybrid|abc123', title: 'Analytics Lead - Vice President (Hybrid)', sources: [{...baseJob.sources[0], platform: 'career_site', url: 'https://search.jobs.barclays/job/77110022'}]};
  await fresh([sib1, sib2, ...original.jobs.filter(j => j.id !== baseJob.id)]);
  change(`tr [data-mark="${sib1.id}"]`, 'skip');
  check('skip immediately hides live sibling twin', !listed(sib1.id) && !listed(sib2.id) && Object.keys(stored('track')).length === 1, Object.keys(stored('track')).join());
  click('#undo');
  check('undo restores both sibling twins', listed(sib1.id) && listed(sib2.id) && !Object.keys(stored('track')).length);
  change(`tr [data-mark="${sib1.id}"]`, 'skip');
  click('[data-tab="tracker"]'); click('details.fold summary'); change(`[data-mark="${sib1.id}"]`, '');
  check('resetting skipped sibling to New clears every trace', !Object.keys(stored('track')).length && !Object.keys(stored('mark_fps')).length, JSON.stringify(stored('mark_fps')));
  await reload();
  check('both siblings return after reset to New', listed(sib1.id) && listed(sib2.id));

  // 5) generic grade-only titles with distinct descriptions
  const vp1 = {...copy(baseJob), id: 'genv1111111111', alt_ids: [], role_key: 'nomura|generic|aaa111', alt_role_keys: [], title: 'Vice President', company: 'Nomura', excerpt: 'Lead retail credit analytics, build SQL and Python scorecards, manage stakeholder reporting across Mumbai and London teams for IFRS9 portfolios.', apply_url: null, sources: [{...baseJob.sources[0], platform: 'linkedin', url: 'https://www.linkedin.com/jobs/view/66110011'}]};
  const vp2 = {...copy(vp1), id: 'genv2222222222', role_key: 'nomura|generic|bbb222', excerpt: 'Own investment banking operations controls, run SAS audit sampling, coordinate treasury remediation and present findings to committee chairs.', sources: [{...baseJob.sources[0], platform: 'linkedin', url: 'https://www.linkedin.com/jobs/view/66110022'}]};
  await fresh([vp1, vp2, ...original.jobs.filter(j => j.id !== baseJob.id)]);
  change(`tr [data-mark="${vp1.id}"]`, 'skip');
  check('generic title skip does not hide distinct job', !listed(vp1.id) && listed(vp2.id));
  const vp1Repost = {...copy(vp1), id: 'genv3333333333', role_key: 'nomura|generic|ccc333', sources: [{...baseJob.sources[0], platform: 'indeed', url: 'https://in.indeed.com/viewjob?jk=repostgen'}]};
  await publish([vp1Repost, vp2, ...original.jobs.filter(j => j.id !== baseJob.id)]); await reload();
  check('generic title repost stays hidden while distinct job stays visible', !listed(vp1Repost.id) && listed(vp2.id));

  // 6) legacy vpdir.track record with only snap: {company, title}
  await fresh();
  const legTarget = js('filtered()')[3].j;
  localStorage.setItem('vpdir.track', JSON.stringify({legacygone99: {s: 'skip', at: '2026-12-20T00:00:00Z', snap: {company: legTarget.company, title: legTarget.title}}}));
  await reload();
  check('legacy track with only snap company and title hides role', !listed(legTarget.id));

  // 7) alt_role_keys and regional/slug LinkedIn URL
  const altV1 = {...copy(baseJob), id: 'alt11111111111', alt_ids: [], role_key: 'hsbc|unique role alpha', alt_role_keys: [], title: 'Director - Alpha Programme', company: 'HSBC', apply_url: null, sources: [{...baseJob.sources[0], platform: 'linkedin', url: 'https://www.linkedin.com/jobs/view/99887766'}]};
  await fresh([altV1, ...original.jobs.filter(j => j.id !== baseJob.id)]);
  change(`tr [data-mark="${altV1.id}"]`, 'skip');
  const altV2 = {...copy(altV1), id: 'alt22222222222', role_key: 'hsbc|renamed role beta', alt_role_keys: ['hsbc|unique role alpha'], title: 'Director - Beta Initiative', sources: [{...baseJob.sources[0], platform: 'linkedin', url: 'https://in.linkedin.com/jobs/view/vp-role-99887766/?trk=abc'}]};
  await publish([altV2, ...original.jobs.filter(j => j.id !== baseJob.id)]); await reload();
  check('skip survives via alt_role_keys and regional slug LinkedIn URL', !listed(altV2.id) && Object.keys(stored('mark_fps')).includes('src:linkedin:99887766'));

  // 8) UI leak checks: Command Palette, Employer Drawer, Scan Delta, Recently Viewed, Smart Empty
  await fresh();
  const uiTarget = js("filtered().find(x => x.j.employer_id && x.j.title.length >= 8).j");
  js(`openDrawer('${uiTarget.id}')`); click('[data-act="close-drawer"]');
  change(`tr [data-mark="${uiTarget.id}"]`, 'skip');
  // Command Palette
  click('[data-testid="button-cmd-palette"]');
  q('[data-testid="input-cmd-palette"]').value = uiTarget.title;
  q('[data-testid="input-cmd-palette"]').dispatchEvent(new win.Event('input', {bubbles: true}));
  const palText = text('[data-testid="cmd-palette-list"]');
  q('#cmd-palette').close();
  // Employer Drawer
  js(`VP.analytics.openEmployerDrawer('${uiTarget.employer_id}')`);
  const empDrawerText = text('[data-testid="drawer-employer"]');
  click('[data-act="close-drawer"]');
  // Recently Viewed
  js('VP.ux.openRecents()');
  const recentsText = text('#modal');
  click('[data-act="close-modal"]');
  // Scan Delta
  await js('VP.data.openScanDelta()');
  const deltaText = text('#modal');
  click('[data-act="close-modal"]');
  // Smart Empty recovery pills must not offer "Include applied/skipped"
  q('#q').value = 'zzzznonexistent999'; q('#q').dispatchEvent(new win.Event('input', {bubbles: true})); await wait(200);
  const emptyText = text('[data-testid="empty-roles"]');
  click('[data-testid="button-clear"]');
  check('skipped role excluded from palette, employer drawer, recents, scan delta and empty recovery',
    !palText.includes(uiTarget.title) && !empDrawerText.includes(uiTarget.title) && !recentsText.includes(uiTarget.title) && !deltaText.includes(uiTarget.title) && !/Include applied\/skipped/i.test(emptyText),
    JSON.stringify({pal: palText.includes(uiTarget.title), emp: empDrawerText.includes(uiTarget.title), rec: recentsText.includes(uiTarget.title), del: deltaText.includes(uiTarget.title), empty: /Include applied\/skipped/i.test(emptyText)}));

  localStorage.clear(); await publish(original.jobs);
}
