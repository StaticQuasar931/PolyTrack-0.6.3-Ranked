import test from 'node:test';
import assert from 'node:assert/strict';
import { installSiteUpdates, installInstalledRevisionNotice, releaseUpdateAge, formatReleaseUpdateAge, bindReleaseUpdateAge, UPDATED_GAME_URL, CANONICAL_SITE_VERSION_URL, CANONICAL_RELEASE_POINTER_URL } from './site-updates.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

function historyBrowserBundle() {
  const source = readFileSync(new URL('./release-history.mjs',import.meta.url),'utf8');
  return readFileSync(new URL('./site-update-dismissal.mjs',import.meta.url),'utf8').replace(/\bexport /g,'')+'\n'+'const {RELEASE_HISTORY,countKnownUpdates,findAcknowledgedRelease,missedReleaseUpdates,createReleaseHistory,bindReleaseHistory,renderReleaseHistory}=(()=>{'+source.slice(0,source.indexOf('/** Offline builder.')).replace(/\bexport /g,'')+';return {RELEASE_HISTORY,countKnownUpdates,findAcknowledgedRelease,missedReleaseUpdates,createReleaseHistory,bindReleaseHistory,renderReleaseHistory};})();\n';
}

class FakeElement {
  constructor(tag, document) {
    Object.assign(this, { tag, document, style: {}, dataset: {}, listeners: {}, children: [], isConnected: false });
  }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  append(...children) {
    for (const child of children) { child.parent = this; child.isConnected = true; this.children.push(child); }
  }
  remove() { this.removed = true; this.isConnected = false; }
  showModal() { if (this.document.dialogFailure) throw Error('dialog unavailable'); this.open = true; }
  close() { this.open = false; }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  focus() { this.document.activeElement = this; }
  animate(frames, options) { (this.animations ??= []).push({frames, options}); }
}
class FakeDocument extends EventTarget {
  constructor() {
    super(); this.visibilityState = 'visible'; this.baseURI = 'https://game.example/path/';
    this.body = new FakeElement('body', this);
    const append = this.body.append.bind(this.body);
    this.body.append = (element) => { append(element); if (element.tag === 'button' || element.tag === 'a') this.button = element; };
  }
  hasFocus() { return true; }
  createElement(tag) { return new FakeElement(tag, this); }
  get dialog() { return this.body.children.find(element => element.tag === 'dialog' && !element.removed); }
  get notice() { return this.body.children.find(element => element.tag === 'aside' && element.dataset.siteInstalledRevision && element.isConnected); }
}

function harness({ response = { revision: 44 }, isIdle = () => true, revision = 43, ...options } = {}) {
  const document = options.document || new FakeDocument(); let time = 1000, calls = 0, reloadChecks = 0, nextTimer = 0, currentResponse=response;
  const timers = new Map();
  const handle = installSiteUpdates({ revision, document, now: () => time, isIdle, endpoint: 'site-version.json',
    fetch: async (url, options) => { calls++; const parsed=new URL(url);assert.equal(parsed.origin+parsed.pathname,'https://game.example/path/site-version.json');
      assert.equal(parsed.searchParams.get('_updateCheck'),String(time));assert.equal(options.cache, 'no-store'); return { ok: true, json: async () => currentResponse }; },
    setTimeout: (fn, delay) => { const id = ++nextTimer; timers.set(id, { fn, delay }); return id; },
    clearTimeout: (id) => timers.delete(id), canReload: () => { reloadChecks++; return false; }, ...options });
  return { document, handle, timers, get calls() { return calls; }, get reloadChecks() { return reloadChecks; }, setTime: (value) => { time = value; }, setResponse: value => { currentResponse=value; } };
}

test('checks same-origin version and offers reload only from a user-clickable notification', async () => {
  const h = harness(); await h.handle.check();
  assert.equal(h.calls, 1); assert.equal(h.document.button.textContent, 'Update available');
  assert.equal(h.document.button.dataset.siteUpdate, 'available');
  const badge=h.document.button;
  assert.equal(badge.animations?.length,1);
  h.setTime(1000+30*60*1000);await h.handle.check();
  assert.equal(h.document.button,badge);
  assert.equal(badge.animations.length,1);
  assert.equal(h.reloadChecks, 0, 'finding an update must not interrupt the current session');
  h.document.button.listeners.click();
  assert.equal(h.reloadChecks, 1, 'reload safety is checked only after an explicit click');
  h.handle.dispose();
});

test('does not animate the update badge with reduced motion', async () => {
  const document=new FakeDocument();
  document.defaultView=Object.assign(new EventTarget(),{matchMedia: query=>({matches:query==='(prefers-reduced-motion: reduce)'})});
  const h=harness({document});await h.handle.check();
  assert.equal(document.button.dataset.siteUpdate,'available');
  assert.equal(document.button.animations,undefined);
  h.handle.dispose();
});

test('clears an obsolete update badge when the loaded revision is current', async () => {
  const h=harness();await h.handle.check();
  const badge=h.document.button;assert.equal(badge.dataset.siteUpdate,'available');
  h.setTime(1000+30*60*1000);h.setResponse({revision:'44'});await h.handle.check();
  assert.equal(badge.removed,undefined,'an invalid response must not clear a valid notification');
  h.setTime(1000+60*60*1000);h.setResponse({revision:43});await h.handle.check();
  assert.equal(badge.removed,true);assert.equal(h.document.button,badge);
  h.setTime(1000+90*60*1000);h.setResponse({revision:45});await h.handle.check();
  assert.notEqual(h.document.button,badge);assert.equal(h.document.button.dataset.siteUpdate,'available');
  h.handle.dispose();
});

test('new bootstrap revision clears stale remote state but retains a genuinely newer release',async()=>{
  const h=harness({revision:114,response:{revision:115}});await h.handle.check();
  const badge=h.document.button;assert.ok(badge);
  h.setTime(1000+30*60*1000);h.setResponse({revision:112});await h.handle.check();
  assert.equal(badge.removed,true,'a stale remote manifest cannot leave the old badge visible');
  h.setTime(1000+60*60*1000);h.setResponse({revision:115});await h.handle.check();
  assert.equal(h.document.button.dataset.siteUpdate,'available','a revision newer than the loaded client remains visible');
  h.handle.dispose();
});

test('deduplicates installations and throttles interval and visibility-resume checks', async () => {
  const h = harness();
  assert.equal(installSiteUpdates({ revision: 43, document: h.document, fetch: async () => assert.fail('duplicate') }), h.handle);
  await h.handle.check(); assert.equal(h.calls, 1);
  h.document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); assert.equal(h.calls, 1);
  h.setTime(1000 + 30 * 60 * 1000); await h.handle.check(); assert.equal(h.calls, 2); h.handle.dispose();
});

test('menu activity checks at two minutes, without increasing interval or overlapping requests', async () => {
  const h=harness();await h.handle.check();
  assert.ok([...h.timers.values()].some(timer=>timer.delay===600000));
  h.setTime(120999);await h.handle.check({menu:true});assert.equal(h.calls,1);
  h.setTime(121000);await Promise.all([h.handle.check({menu:true}),h.handle.check({menu:true})]);assert.equal(h.calls,2);
  assert.equal(h.reloadChecks,0);h.document.visibilityState='hidden';h.setTime(241000);await h.handle.check({menu:true});assert.equal(h.calls,2);h.handle.dispose();
});
test('checks static update data during a race but defers prompts and skips hidden tabs', async () => {
  let idle = false; const h = harness({ isIdle: () => idle }); await h.handle.check();
  assert.equal(h.calls,1); assert.equal(h.document.button,undefined); assert.equal(h.reloadChecks,0);
  h.document.visibilityState='hidden'; h.setTime(1000+60*60*1000); await h.handle.check(); assert.equal(h.calls,1);
  h.document.visibilityState='visible'; await h.handle.check(); assert.equal(h.calls,2); assert.equal(h.document.button,undefined);
  idle=true; h.handle.resume(); assert.ok(h.document.button); assert.equal(h.reloadChecks,0); h.handle.dispose();
});

test('existing update offers follow every menu but disappear during runs, replays and editing',async()=>{
  let surface='settings',reloads=0;
  const safe=()=>!['race','track','replay','editor'].includes(surface);
  const h=harness({isIdle:safe,canReload:safe});
  h.document.defaultView=Object.assign(new EventTarget(),{location:{reload(){reloads++;}}});
  await h.handle.check();const button=h.document.button;
  for(const menu of ['main','settings','profile','events','track-selection','leaderboard']){
    surface=menu;h.handle.resume();assert.equal(button.hidden,false,menu);
    button.listeners.click();assert.equal(reloads,1);reloads=0;
  }
  for(const active of ['race','track','replay','editor']){
    surface=active;h.handle.resume();assert.equal(button.hidden,true,active);
    button.listeners.click({preventDefault(){}});assert.equal(reloads,0);
  }
  surface='events';h.handle.resume();assert.equal(button.hidden,false);
  assert.equal(h.calls,1,'transitions reuse static discovery, not network polling');h.handle.dispose();
});

test('unsupported modal defers across live run transitions without losing the manifest',async()=>{
  let safe=true;const h=harness({response:{revision:44,minimumSupportedRevision:44},isIdle:()=>safe});
  await h.handle.check();assert.ok(h.document.dialog);
  safe=false;h.handle.resume();assert.equal(h.document.dialog,undefined);
  safe=true;h.handle.resume();assert.ok(h.document.dialog);assert.equal(h.calls,1);h.handle.dispose();
});

test('focus after an hour catches up once and retains the network cooldown',async()=>{
  const document=new FakeDocument(); document.defaultView=new EventTarget();
  const h=harness({document,response:{revision:43}});await h.handle.check();assert.equal(h.calls,1);
  h.setTime(1000+61*60*1000);h.setResponse({revision:44});
  document.defaultView.dispatchEvent(new Event('focus'));await h.handle.check();
  assert.equal(h.calls,2);assert.ok(document.button);assert.equal(h.reloadChecks,0);
  document.defaultView.dispatchEvent(new Event('pageshow'));await h.handle.check();assert.equal(h.calls,2);
  h.handle.dispose();h.setTime(1000+122*60*1000);document.defaultView.dispatchEvent(new Event('focus'));await h.handle.check();assert.equal(h.calls,2);
});

test('rejects invalid revisions and never requests an arbitrary cross-origin endpoint', async () => {
  for (const response of [{ revision: 43 }, { revision: '44' }, { revision: -1 }]) {
    const h = harness({ response }); await h.handle.check(); assert.equal(h.document.button, undefined); h.handle.dispose();
  }
  const document = new FakeDocument();
  const h = installSiteUpdates({ revision: 43, document, endpoint: 'https://other.example/site-version.json',
    fetch: async () => assert.fail('cross-origin request') });
  await h.check(); h.dispose();
});

test('default on a copied build checks only the exact canonical manifest using credential-free CORS', async () => {
  const requests = [];
  const h = harness({revision: 158, endpoint: undefined, fetch: async (url, options) => {
    requests.push({url, options});
    return {ok: true, json: async () => ({revision: 160, minimumSupportedRevision: 159})};
  }});
  await h.handle.check();
  assert.equal(requests.length, 1);
  const {url, options} = requests[0];
  assert.equal(CANONICAL_SITE_VERSION_URL, 'https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/site-version.json');
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, CANONICAL_SITE_VERSION_URL);
  assert.equal(parsed.search, '?_updateCheck=1000');
  assert.equal(options.method, 'GET');
  assert.equal(options.mode, 'cors');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.cache, 'no-store');
  assert.deepEqual(options.headers, {Accept: 'application/json'});
  assert.equal(h.handle.getCompatibility().onlineAllowed, false);
  h.handle.dispose();
});

test('explicit relative and absolute same-origin manifests retain local support', async () => {
  for (const endpoint of ['site-version.json', '/local-version.json', 'https://game.example/test.json?local=1']) {
    let calls = 0;
    const h = harness({endpoint, fetch: async (url, options) => {
      calls++;
      const expected = new URL(endpoint, 'https://game.example/path/');
      const actual = new URL(url);
      assert.equal(actual.origin + actual.pathname, expected.origin + expected.pathname);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.mode, 'same-origin');
      assert.equal(options.redirect, 'error');
      return {ok: true, json: async () => ({revision: 44})};
    }});
    await h.handle.check();
    assert.equal(calls, 1);
    assert.equal(h.document.button.textContent, 'Update available');
    h.handle.dispose();
  }
});

test('cross-origin allowlist excludes every other host, path, scheme, port, query, fragment and userinfo', async () => {
  for (const endpoint of [
    'https://other.example/site-version.json',
    'https://staticquasar931.github.io/another-game/site-version.json',
    'https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/other.json',
    'https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/site-version.json/',
    'http://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/site-version.json',
    'https://staticquasar931.github.io:444/PolyTrack-0.6.3-Ranked/site-version.json',
    `${CANONICAL_SITE_VERSION_URL}?redirect=https://other.example`,
    `${CANONICAL_SITE_VERSION_URL}?_updateCheck=1`, `${CANONICAL_SITE_VERSION_URL}#fragment`,
    'https://name:password@staticquasar931.github.io/PolyTrack-0.6.3-Ranked/site-version.json',
    'https://staticquasar931.github.io.attacker.invalid/PolyTrack-0.6.3-Ranked/site-version.json',
    'data:application/json,{"revision":160}', 'file:///tmp/site-version.json'
  ]) {
    let calls = 0;
    const h = harness({endpoint, fetch: async () => { calls++; return {ok: true}; }});
    await h.handle.check();
    assert.equal(calls, 0, endpoint);
    assert.equal(h.handle.getCompatibility().onlineAllowed, true);
    h.handle.dispose();
  }
});

test('canonical errors try only the fixed CDN pointer, then fail open without a fork manifest', async () => {
  for (const failure of ['cors', 'redirect']) {
    let fail = false;
    const requested = [];
    const h = harness({revision: 158, endpoint: CANONICAL_SITE_VERSION_URL, fetch: async url => {
      requested.push(url);
      if (fail && failure === 'cors') throw new TypeError('Failed to fetch');
      return {ok: true, redirected: fail, json: async () => ({revision: 160, minimumSupportedRevision: 159})};
    }});
    await h.handle.check();
    assert.equal(h.handle.getCompatibility().onlineAllowed, false);
    fail = true; h.setTime(1000 + 30 * 60 * 1000); await h.handle.check();
    assert.equal(h.handle.getCompatibility().onlineAllowed, true);
    assert.equal(h.document.dialog, undefined);
    assert.equal(requested.length, 3);
    assert.ok(requested.slice(0,2).every(url => url.startsWith(`${CANONICAL_SITE_VERSION_URL}?_updateCheck=`)));
    assert.equal(requested[2], CANONICAL_RELEASE_POINTER_URL);
    h.handle.dispose();
  }
});

const cdnPointer = {schemaVersion: 1, repository: 'StaticQuasar931/PolyTrack-0.6.3-Ranked',
  commit: 'a'.repeat(40), indexSha256: 'b'.repeat(64), snapshotDirectory: 'public-snapshots69', publishedAt: '2026-10-28T00:00:00.000Z'};
const cdnVersionUrl = `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/site-version.json`;
const jsonResponse = data => new Response(JSON.stringify(data));

test('school embeds blocked from Pages detect client updates through the existing immutable CDN release', async () => {
  const requested = [];
  const h = harness({revision: 205, endpoint: CANONICAL_SITE_VERSION_URL, fetch: async (url, options) => {
    requested.push(url);
    assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer'); assert.equal(options.cache, 'no-store');
    if (url.startsWith(CANONICAL_SITE_VERSION_URL)) throw TypeError('Blocked by school');
    if (url === CANONICAL_RELEASE_POINTER_URL) return jsonResponse({...cdnPointer, revision: 9999,
      minimumSupportedRevision: 9999, url: 'https://untrusted.invalid/site-version.json'});
    assert.equal(url, cdnVersionUrl); return jsonResponse({revision: 206});
  }});
  await h.handle.check();
  assert.deepEqual(requested, [`${CANONICAL_SITE_VERSION_URL}?_updateCheck=1000`, CANONICAL_RELEASE_POINTER_URL, cdnVersionUrl]);
  assert.equal(h.document.button.textContent, 'Update available');
  assert.equal(h.handle.getCompatibility().latestRevision, 206, 'pointer fields are not version policy');
  assert.equal(h.handle.getCompatibility().onlineAllowed, true);
  await h.handle.check(); assert.equal(requested.length, 3, 'fallback uses the same network cooldown');
  h.handle.dispose(); assert.equal(h.timers.size, 0);
});

test('invalid CDN identity or commit cannot expand the allowlist', async () => {
  for (const replacement of [null, {...cdnPointer, repository: 'other/repo'}, {...cdnPointer, schemaVersion: 2},
    ...['main','a'.repeat(39),'a'.repeat(40)+'/../other','https://evil.test','a'.repeat(40)+'?x=1'].map(commit => ({...cdnPointer, commit})),
    {...cdnPointer, snapshotDirectory: '../public-snapshots69'}, {...cdnPointer, indexSha256: 'bad'}, {...cdnPointer, publishedAt: 'bad'}]) {
    const requested = [];
    const h = harness({endpoint: CANONICAL_SITE_VERSION_URL, fetch: async url => {
      requested.push(url); if (url.startsWith(CANONICAL_SITE_VERSION_URL)) throw Error('blocked');
      assert.equal(url, CANONICAL_RELEASE_POINTER_URL); return jsonResponse(replacement);
    }});
    await h.handle.check(); assert.equal(requested.length, 2); assert.equal(h.document.button, undefined);
    assert.equal(h.handle.getCompatibility().onlineAllowed, true); h.handle.dispose();
  }
});

test('fallback does not run for local endpoints or a successful canonical manifest', async () => {
  for (const endpoint of ['site-version.json', CANONICAL_SITE_VERSION_URL]) {
    let calls = 0;
    const h = harness({endpoint, fetch: async () => { calls++; if (endpoint === 'site-version.json') throw Error('local failed'); return jsonResponse({revision: 43}); }});
    await h.handle.check(); assert.equal(calls, 1); h.handle.dispose();
  }
});

test('CDN pointer redirects, HTTP errors, malformed and oversized JSON stay fail-open and bounded', async () => {
  for (const makeResponse of [() => ({ok: true, redirected: true}), () => ({ok: false}),
    () => new Response('{'), () => jsonResponse({...cdnPointer, padding: 'x'.repeat(17000)}),
    () => new Response('{}', {headers: {'content-length': '17000'}})]) {
    let calls = 0;
    const h = harness({endpoint: CANONICAL_SITE_VERSION_URL, fetch: async url => {
      calls++; if (url.startsWith(CANONICAL_SITE_VERSION_URL)) throw Error('blocked'); return makeResponse();
    }});
    await h.handle.check(); assert.equal(calls, 2); assert.equal(h.document.button, undefined);
    assert.equal(h.handle.getCompatibility().onlineAllowed, true); h.handle.dispose();
  }
});

test('canonical timeout can reach CDN, and disposal during fallback prevents the commit request', async () => {
  let calls = 0;
  const h = harness({endpoint: CANONICAL_SITE_VERSION_URL, fetch: async url => {
    calls++;
    if (url.startsWith(CANONICAL_SITE_VERSION_URL)) return new Promise(() => {});
    return jsonResponse(url === CANONICAL_RELEASE_POINTER_URL ? cdnPointer : {revision: 44});
  }});
  const pending = h.handle.check(); await Promise.resolve();
  [...h.timers.values()].find(timer => timer.delay === 8000).fn(); await pending;
  assert.equal(calls, 3); assert.ok(h.document.button); h.handle.dispose(); assert.equal(h.timers.size, 0);
  let pointerRequested = false, finishPointer;
  const stopped = harness({endpoint: CANONICAL_SITE_VERSION_URL, fetch: async url => {
    if (url.startsWith(CANONICAL_SITE_VERSION_URL)) throw Error('blocked');
    assert.equal(url, CANONICAL_RELEASE_POINTER_URL); pointerRequested = true;
    return new Promise(done => { finishPointer = done; });
  }});
  const request = stopped.handle.check();
  for (let tick = 0; tick < 30 && !pointerRequested; tick++) await Promise.resolve();
  assert.equal(pointerRequested, true); stopped.handle.dispose(); finishPointer(jsonResponse(cdnPointer)); await request;
  assert.equal(stopped.document.button, undefined); assert.equal(stopped.timers.size, 0);
});

test('contains fetch failures and removes the notification on disposal', async () => {
  const h = harness(); await h.handle.check(); h.handle.dispose(); assert.equal(h.document.button.removed, true);
  const document = new FakeDocument();
  const failed = installSiteUpdates({ revision: 43, document, fetch: async () => { throw Error('offline'); } });
  await failed.check(); assert.equal(document.button, undefined); failed.dispose();
});

test('checked-in updater, client loader and published revision agree', () => {
  const root=new URL('../',import.meta.url);
  const revision=JSON.parse(readFileSync(new URL('site-version.json',root),'utf8')).revision;
  const patch=readFileSync(new URL('polytrack_062_patch.js',root),'utf8');
  const index=readFileSync(new URL('index.html',root),'utf8');
  assert.ok(patch.includes(`installSiteUpdates({revision:${revision},`));
  assert.ok(patch.includes(`site-updates.mjs?v=${revision}`));
  assert.ok(index.includes(`polytrack_062_patch.js?v=${revision}`));
});

const INTERVAL = 30 * 60 * 1000;
const unsupported = { revision: 160, minimumSupportedRevision: 159 };
function choices(document) { return document.dialog.children[2].children; }

const memoryStorage = () => {
  const values = new Map();
  return {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
};
function noticeHarness(options = {}) {
  const document = options.document || new FakeDocument();
  document.defaultView ||= new EventTarget();
  const handle = installInstalledRevisionNotice({revision: 205, document, isReady: () => true,
    storage: null, sessionStorage: null, ...options});
  return {document, handle};
}
test('installed notice waits for UI, blocked menu and race, then acknowledges only explicit OK', () => {
  let ready = false, idle = false;
  const storage = memoryStorage();
  const h = noticeHarness({storage, isReady: () => ready, isIdle: () => idle});
  assert.equal(h.document.notice, undefined);
  ready = true; h.handle.resume(); assert.equal(h.document.notice, undefined);
  idle = true; h.handle.resume();
  const first = h.document.notice; assert.equal(first?.role, 'dialog');
  assert.equal(first.tag, 'aside');
  assert.equal(h.document.dialog, undefined, 'no blocking modal');
  assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), null);
  for (let i = 0; i < 20; i++) h.handle.resume();
  assert.equal(h.document.notice, first, 'UI reconciliation does not duplicate the notice');
  idle = false; h.handle.resume(); assert.equal(h.document.notice, first);
  idle = true; h.handle.resume(); assert.equal(h.document.notice, first);
  h.document.notice.children.at(-1).listeners.click();
  assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), 'acknowledged');
  h.handle.resume(); assert.equal(h.document.notice, undefined); h.handle.dispose();
  const refresh = noticeHarness({storage}); assert.equal(refresh.document.notice, undefined); refresh.handle.dispose();
  const next = noticeHarness({storage, revision: 206}); assert.ok(next.document.notice); next.handle.dispose();
});

test('installed release follows the player back to the main menu without obscuring a run', () => {
  const storage = memoryStorage(), document = new FakeDocument();
  let screen = 'loading';
  const ui = {
    querySelector: selectors => selectors.split(',').includes('.' + screen) ? {} : null,
    querySelectorAll: () => ['track-selection-ui', 'track-info-ui'].map(name => ({
      getClientRects: () => screen === name ? [{}] : []
    }))
  };
  document.getElementById = id => id === 'ui' ? ui : null;
  const h = noticeHarness({document, storage, isReady: () => screen === 'main-buttons-container',
    isInitialLoading: () => screen === 'loading', isIdle: () => true});
  const first = document.notice;
  assert.ok(first);
  for (screen of ['game-ui', 'pause-screen-ui', 'session-end-ui', 'loading', 'track-selection-ui', 'track-info-ui']) {
    h.handle.resume();
    assert.equal(document.notice, undefined, screen);
    assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), null);
  }
  screen = 'main-buttons-container'; h.handle.resume();
  const menu = document.notice;
  assert.ok(menu);
  first.children.at(-1).listeners.click();
  h.handle.resume();
  assert.equal(document.notice, menu, 'a stale button cannot acknowledge the returned notice');
  assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), null);
  menu.children.at(-1).listeners.click();
  for (screen of ['track-selection-ui', 'game-ui', 'main-buttons-container']) {
    h.handle.resume();
    assert.equal(document.notice, undefined, screen);
  }
  assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), 'acknowledged');
  h.handle.dispose();
});

test('restoring an active track defers early release notes even when boot readiness is stale', () => {
  const document = new FakeDocument();
  let track = true, menu = false;
  document.getElementById = id => id === 'ui' ? {querySelector: selectors =>
    selectors.includes('.game-ui') ? track : selectors === '.main-buttons-container' && menu} : null;
  const h = noticeHarness({document, isReady: () => menu, isIdle: () => true, isInitialLoading: () => true});
  assert.equal(document.notice, undefined);
  document.defaultView.dispatchEvent(new Event('pageshow'));
  assert.equal(document.notice, undefined);
  track = false; h.handle.resume();
  assert.equal(document.notice, undefined, 'intermediate loading is not the main menu');
  menu = true; h.handle.resume();
  const shown = document.notice;
  assert.ok(shown);
  document.defaultView.dispatchEvent(new Event('pageshow'));
  assert.equal(document.notice, shown);
  h.handle.dispose();
});

test('hidden, removed and disposed notices remain pending until explicit acknowledgement', () => {
  const storage = memoryStorage(), document = new FakeDocument();
  document.visibilityState = 'hidden';
  const h = noticeHarness({document, storage});
  assert.equal(document.notice, undefined);
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(document.notice);
  document.notice.remove();
  h.handle.resume();
  assert.equal(document.notice, undefined, 'do not flash a second notice in the same session');
  h.handle.dispose();
  assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), null);
  const retry = noticeHarness({document, storage});
  assert.ok(document.notice);
  retry.document.notice.children.at(-1).listeners.click();
  assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), 'acknowledged');
  retry.handle.dispose();
  const refreshed = noticeHarness({storage});
  assert.equal(refreshed.document.notice, undefined);
  refreshed.handle.dispose();
});

test('storage unavailable falls back to session, then memory without repeated in-page notices', () => {
  const broken = {getItem() { throw Error('denied'); }, setItem() { throw Error('quota'); }};
  const sessionStorage = memoryStorage();
  const h = noticeHarness({storage: broken, sessionStorage}); h.document.notice.children.at(-1).listeners.click(); h.handle.dispose();
  const refresh = noticeHarness({storage: broken, sessionStorage}); assert.equal(refresh.document.notice, undefined); refresh.handle.dispose();
  const memory = noticeHarness({storage: broken, sessionStorage: broken});
  memory.document.notice.children.at(-1).listeners.click(); memory.handle.dispose();
  const again = noticeHarness({document: memory.document, storage: broken, sessionStorage: broken});
  assert.equal(again.document.notice, undefined); again.handle.dispose();
  const document = new FakeDocument(); document.defaultView = new EventTarget();
  for (const key of ['localStorage', 'sessionStorage']) Object.defineProperty(document.defaultView, key, {get() { throw Error('denied'); }});
  const denied = noticeHarness({document, storage: undefined, sessionStorage: undefined});
  assert.ok(document.notice); document.notice.children.at(-1).listeners.click(); denied.handle.resume();
  assert.equal(document.notice, undefined); denied.handle.dispose();
});

test('cross-tab acknowledgement and disposal release notice listeners without polling', () => {
  const storage = memoryStorage(), h = noticeHarness({storage});
  assert.equal(installInstalledRevisionNotice({revision: 205, document: h.document}), h.handle);
  storage.setItem('polytrack-site-update-ack-v1:205', 'acknowledged');
  const event = new Event('storage'); event.key = 'polytrack-site-update-ack-v1:205';
  h.document.defaultView.dispatchEvent(event); assert.equal(h.document.dialog, undefined);
  h.handle.dispose(); h.handle.dispose(); h.document.defaultView.dispatchEvent(new Event('pageshow'));
  assert.equal(h.document.dialog, undefined);
});

test('manifest received during a race resumes immediately without another network check', async () => {
  let idle = true, resolve;
  const h = harness({revision: 158, isIdle: () => idle, fetch: () => new Promise(done => { resolve = done; })});
  const pending = h.handle.check(); await Promise.resolve(); idle = false;
  resolve({ok: true, json: async () => unsupported}); await pending;
  assert.equal(h.document.dialog, undefined); assert.equal(h.document.button, undefined);
  idle = true; h.handle.resume(); assert.ok(h.document.dialog?.open); assert.ok(h.document.button);
  const dialog = h.document.dialog; await h.handle.check(); assert.equal(h.document.dialog, dialog);
  h.handle.dispose(); assert.equal(h.timers.size, 0);
});

test('minimum policy is dormant when absent and boundary revisions remain supported', async () => {
  for (const response of [{ revision: 160 }, { revision: 160, minimumSupportedRevision: 0 },
    { revision: 160, minimumSupportedRevision: 158 }]) {
    const states = [];
    const h = harness({revision: 158, response, onCompatibilityChange: state => states.push(state)});
    await h.handle.check();
    assert.equal(h.handle.getCompatibility().onlineAllowed, true);
    assert.equal(h.document.dialog, undefined);
    assert.equal(states.some(state => !state.onlineAllowed), false);
    assert.equal(h.document.button.textContent, 'Update available');
    h.handle.dispose();
  }
});

test('unsupported client shows labelled native blue square dialog with fixed safe new-tab URL', async () => {
  const h = harness({revision: 158, endpoint: CANONICAL_SITE_VERSION_URL, fetch: async () => jsonResponse({...unsupported, url: 'javascript:evil()',
    updateUrl: 'https://attacker.invalid', message: '<script>bad</script>'})});
  await h.handle.check();
  const dialog = h.document.dialog;
  assert.equal(dialog.open, true);
  assert.equal(dialog['aria-labelledby'], dialog.children[0].id);
  assert.equal(dialog['aria-describedby'], dialog.children[1].id);
  assert.equal(dialog.style.borderRadius, '0');
  assert.equal(dialog.style.background, '#1c2959');
  assert.equal(dialog.style.font, 'clamp(18px, 5dvh, 22px)/1.35 ForcedSquare, sans-serif');
  const [open, offline] = choices(h.document);
  assert.equal(open.textContent, 'Open updated game');
  assert.equal(open.href, 'https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/');
  assert.equal(open.href, UPDATED_GAME_URL);
  assert.equal(open.target, '_blank');
  assert.equal(open.rel, 'noopener noreferrer');
  assert.match(open['aria-label'], /new tab/);
  assert.equal(offline.textContent, 'Stay here offline');
  assert.equal(offline.type, 'button');
  assert.equal(h.document.activeElement, offline);
  assert.equal(h.reloadChecks, 0);
  assert.deepEqual(h.handle.getCompatibility(), {onlineAllowed: false, revision: 158,
    latestRevision: 160, minimumSupportedRevision: 159, reason: 'unsupported'});
  h.handle.dispose();
});

test('offline choice and Escape dismiss without reloading, restore focus and avoid repeated nagging', async () => {
  for (const cancel of [false, true]) {
    let idle = false;
    const h = harness({revision: 158, response: unsupported, isIdle: () => idle});
    const previous = h.document.createElement('button');
    h.document.body.append(previous); previous.focus();
    idle = true;
    await h.handle.check();
    const dialog = h.document.dialog;
    if (cancel) {
      let prevented = false;
      dialog.listeners.cancel({preventDefault() { prevented = true; }});
      assert.equal(prevented, true);
    } else choices(h.document)[1].listeners.click();
    assert.equal(h.document.dialog, undefined);
    assert.equal(h.document.activeElement, previous);
    assert.equal(h.handle.getCompatibility().onlineAllowed, false);
    assert.equal(h.handle.getCompatibility().reason, 'offline-selected');
    h.handle.dispose();
  }
  const h = harness({revision: 158, response: unsupported});
  await h.handle.check(); choices(h.document)[1].listeners.click();
  h.setTime(1000 + INTERVAL); await h.handle.check();
  assert.equal(h.document.dialog, undefined);
  assert.equal(h.handle.getCompatibility().reason, 'offline-selected');
  h.setTime(1000 + 2 * INTERVAL); h.setResponse({revision: 161, minimumSupportedRevision: 160});
  await h.handle.check(); assert.ok(h.document.dialog, 'changed minimum gets a new explanation');
  h.handle.dispose();
});

test('valid supported or absent policy restores online compatibility and closes dialog', async () => {
  for (const response of [{revision: 160}, {revision: 160, minimumSupportedRevision: 158}]) {
    const states = [];
    const h = harness({revision: 158, response: unsupported, onCompatibilityChange: s => states.push(s)});
    await h.handle.check();
    assert.equal(states.at(-1).onlineAllowed, false);
    h.setTime(1000 + INTERVAL); h.setResponse(response); await h.handle.check();
    assert.equal(states.at(-1).onlineAllowed, true);
    assert.equal(h.document.dialog, undefined);
    h.handle.dispose();
  }
});

test('same-minimum checks reuse the dialog and offline choice reports the latest manifest', async () => {
  const h = harness({revision: 158, response: unsupported}); await h.handle.check();
  const dialog = h.document.dialog;
  h.setTime(1000 + INTERVAL); h.setResponse({...unsupported, revision: 161}); await h.handle.check();
  assert.equal(h.document.dialog, dialog);
  choices(h.document)[1].listeners.click();
  assert.equal(h.handle.getCompatibility().latestRevision, 161);
  h.handle.dispose();
});

test('dialog keyboard wraps between explicit choices without cancelling other key defaults', async () => {
  const h = harness({revision: 158, response: unsupported}); await h.handle.check();
  const [open, offline] = choices(h.document);
  let prevented = 0;
  const key = (key, shiftKey = false) => h.document.dialog.listeners.keydown({key, shiftKey,
    preventDefault() { prevented++; }, stopPropagation() {}});
  key('Tab'); assert.equal(h.document.activeElement, open);
  key('Tab', true); assert.equal(h.document.activeElement, offline);
  key('ArrowDown'); assert.equal(prevented, 2);
  h.handle.dispose();
});

test('all malformed policy values fail open, including contradictory minimum above release', async () => {
  for (const minimum of [null, '159', -1, 1.5, Infinity, {}, Number.MAX_SAFE_INTEGER + 1, 161]) {
    const h = harness({revision: 158, response: unsupported}); await h.handle.check();
    assert.equal(h.handle.getCompatibility().onlineAllowed, false);
    h.setTime(1000 + INTERVAL); h.setResponse({revision: 160, minimumSupportedRevision: minimum});
    await h.handle.check();
    assert.equal(h.handle.getCompatibility().onlineAllowed, true, String(minimum));
    assert.equal(h.document.dialog, undefined);
    assert.equal(h.document.button.textContent, 'Update available');
    h.handle.dispose();
  }
});

test('malformed dormant policy cannot suppress the ordinary optional update offer', async () => {
  const h = harness({revision: 158, response: {revision: 160, minimumSupportedRevision: '159'}});
  await h.handle.check();
  assert.equal(h.handle.getCompatibility().onlineAllowed, true);
  assert.equal(h.document.button.textContent, 'Update available');
  assert.equal(h.document.button.style.borderRadius, '0');
  assert.equal(h.document.button.style.background, 'var(--button-color, #112052)');
  h.document.button.listeners.click();
  assert.equal(h.reloadChecks, 1);
  h.handle.dispose();
});

test('fetch, HTTP, JSON and timeout failures release an existing compatibility restriction', async () => {
  for (const failure of ['fetch', 'http', 'json', 'timeout']) {
    let failing = false;
    const states = [];
    const h = harness({revision: 158, onCompatibilityChange: state => states.push(state),
      fetch: async () => {
        if (!failing) return {ok: true, json: async () => unsupported};
        if (failure === 'fetch') throw Error('offline');
        if (failure === 'timeout') return new Promise(() => {});
        return {ok: failure !== 'http', json: async () => { throw Error('invalid JSON'); }};
      }});
    await h.handle.check();
    failing = true; h.setTime(1000 + INTERVAL);
    const pending = h.handle.check();
    if (failure === 'timeout') {
      await Promise.resolve();
      const timeout = [...h.timers.values()].find(timer => timer.delay === 8000);
      timeout.fn();
    }
    await pending;
    assert.equal(states.at(-1).onlineAllowed, true, failure);
    assert.equal(h.document.dialog, undefined);
    h.handle.dispose();
  }
});

test('dialog API failures and synchronous/asynchronous callback failures fail open', async () => {
  const h = harness({revision: 158, response: unsupported});
  h.document.dialogFailure = true;
  await h.handle.check();
  assert.equal(h.handle.getCompatibility().onlineAllowed, true);
  assert.equal(h.document.dialog, undefined);
  h.handle.dispose();
  for (const asynchronous of [false, true]) {
    const h = harness({revision: 158, response: unsupported, onCompatibilityChange(state) {
      if (!state.onlineAllowed) {
        if (asynchronous) return Promise.reject(Error('callback failed'));
        throw Error('callback failed');
      }
    }});
    await h.handle.check(); await Promise.resolve();
    assert.equal(h.handle.getCompatibility().onlineAllowed, true);
    assert.equal(h.document.dialog, undefined);
    h.handle.dispose();
  }
});

test('callback payloads cannot mutate state, and disposal releases compatibility and UI', async () => {
  const states = [];
  const h = harness({revision: 158, response: unsupported, onCompatibilityChange: state => states.push(state)});
  await h.handle.check();
  assert.equal(Object.isFrozen(states.at(-1)), true);
  const copy = h.handle.getCompatibility(); copy.onlineAllowed = true;
  assert.equal(h.handle.getCompatibility().onlineAllowed, false);
  const dialog = h.document.dialog;
  h.handle.dispose(); h.handle.dispose();
  assert.equal(states.at(-1).reason, 'disposed');
  assert.equal(states.at(-1).onlineAllowed, true);
  assert.equal(dialog.removed, true);
  assert.equal(h.timers.size, 0);
});

test('no compatibility UI appears while busy, including when run starts during fetch', async () => {
  let idle = false;
  const h = harness({revision: 158, response: unsupported, isIdle: () => idle});
  await h.handle.check(); assert.equal(h.calls, 1);
  assert.equal(h.document.dialog, undefined); h.handle.dispose();
  let resolve;
  idle = true;
  const deferred = harness({revision: 158, isIdle: () => idle,
    fetch: () => new Promise(done => { resolve = done; })});
  const pending = deferred.handle.check(); await Promise.resolve();
  idle = false;
  resolve({ok: true, json: async () => unsupported}); await pending;
  assert.equal(deferred.document.dialog, undefined);
  assert.equal(deferred.handle.getCompatibility().onlineAllowed, true);
  deferred.handle.dispose();
});

test('late response after disposal never reinstates restrictions or creates UI', async () => {
  let resolve;
  const h = harness({revision: 158, fetch: () => new Promise(done => { resolve = done; })});
  const pending = h.handle.check(); await Promise.resolve();
  h.handle.dispose(); resolve({ok: true, json: async () => unsupported}); await pending;
  assert.equal(h.handle.getCompatibility().onlineAllowed, true);
  assert.equal(h.document.dialog, undefined);
  assert.equal(h.document.button, undefined);
  assert.equal(h.timers.size, 0);
});

test('disposing before fetch starts avoids the request; ignored abort still releases timers', async () => {
  const early = harness();
  early.handle.dispose(); await Promise.resolve(); await Promise.resolve();
  assert.equal(early.calls, 0);
  assert.equal(early.timers.size, 0);
  const h = harness({fetch: () => new Promise(() => {})});
  const pending = h.handle.check(); await Promise.resolve();
  h.handle.dispose(); await pending;
  assert.equal(h.timers.size, 0);
  assert.equal(h.handle.getCompatibility().onlineAllowed, true);
});

test('unsafe callback hooks and timer failures cannot leave compatibility blocked', async () => {
  const h = harness({revision: 158, response: unsupported,
    onCompatibilityChange() { throw Error('always fails'); }});
  await h.handle.check();
  assert.equal(h.handle.getCompatibility().onlineAllowed, true);
  h.handle.dispose();
  const broken = harness({setTimeout() { throw Error('timer unavailable'); }});
  await broken.handle.check();
  assert.equal(broken.handle.getCompatibility().onlineAllowed, true);
  broken.handle.dispose();
});

const releaseFixture = {number: 241, revision: 209, preparedAt: '2026-10-01T12:00:00.000Z',
  notes: ['Play a focused racer with Space.', 'Clearer update information.']};
const preparedAt = Date.parse(releaseFixture.preparedAt);
const verifiedAge = {installedCommit:cdnPointer.commit,verifiedSiteCommitMetadata:{
  repository:cdnPointer.repository,commit:cdnPointer.commit,publishedAt:releaseFixture.preparedAt}};

test('local age uses minutes, hours, days and weeks, records local date and never invents publication', () => {
  for (const [elapsed, text] of [[0, 'less than a minute'], [60000, '1 minute'], [120000, '2 minutes'],
    [3600000, '1 hour'], [7200000, '2 hours'], [86400000, '1 day'], [1209600000, '2 weeks']]) {
    const age = releaseUpdateAge({...releaseFixture, publishedAt: '2026-10-02T00:00:00.000Z'}, {...verifiedAge,now: preparedAt + elapsed});
    assert.equal(age.text, `Updated ${text} ago`);
    assert.equal(age.dateTime, releaseFixture.preparedAt);
    assert.equal(age.title, `Updated: ${new Date(preparedAt).toLocaleString()}`);
    assert.ok(age.nextUpdateMs > 0 && age.nextUpdateMs <= 60000);
    assert.equal(age.source, 'updated');
  }
  assert.equal(releaseUpdateAge(releaseFixture, {...verifiedAge,now: preparedAt - 1}).text, 'Device clock is before update time');
  assert.equal(releaseUpdateAge(releaseFixture).text, 'Publication time unavailable');
  assert.equal(formatReleaseUpdateAge(releaseFixture.preparedAt,'prepared').text,'Publication time unavailable');
  for (const value of [undefined, '', 1790856000000, 'bad', '2026-02-30T12:00:00.000Z']) {
    assert.equal(releaseUpdateAge({preparedAt: value}).nextUpdateMs, null);
  }
});

test('Updated age requires an already verified pointer matching the installed commit', () => {
  const verifiedReleasePointer = {...cdnPointer, publishedAt: '2026-10-02T12:00:00.000Z'};
  const options = {now: preparedAt + 86400000 + 3600000, verifiedReleasePointer, installedCommit: cdnPointer.commit};
  assert.equal(releaseUpdateAge(releaseFixture, options).text, 'Updated 1 hour ago');
  for (const replacement of [{installedCommit: 'c'.repeat(40)}, {installedCommit: undefined},
    {verifiedReleasePointer: {...verifiedReleasePointer, repository: 'other/repo'}},
    {verifiedReleasePointer: {...verifiedReleasePointer, publishedAt: 'bad'}}]) {
    assert.equal(releaseUpdateAge(releaseFixture, {...options, ...replacement}).source, 'unknown');
  }
});

test('verified site publication, push and commit dates stay distinct and bound to the installed full commit', () => {
  const date = '2026-10-02T12:00:00Z', now = Date.parse(date) + 3600000;
  for (const [field, source, text] of [['publishedAt','updated','Updated'], ['pushedAt','pushed','Pushed'], ['committedAt','committed','Committed']]) {
    const verifiedSiteCommitMetadata = {repository:cdnPointer.repository, commit:cdnPointer.commit, [field]:date};
    const options = {now, installedCommit:cdnPointer.commit, verifiedSiteCommitMetadata};
    const age = releaseUpdateAge(releaseFixture, options);
    assert.equal(age.text, `${text} 1 hour ago`); assert.equal(age.source, source);
    assert.equal(age.title, `${text}: ${new Date(date).toLocaleString()}`);
    assert.equal(age.dateTime, '2026-10-02T12:00:00.000Z');
    for (const replacement of [{installedCommit:'a'.repeat(7)}, {installedCommit:'c'.repeat(40)},
      {verifiedSiteCommitMetadata:{...verifiedSiteCommitMetadata,repository:'other/repo'}},
      ...['2026-02-30T12:00:00Z','2026-10-02','2026-10-02T12:00:00+00:00',0].map(value=>({verifiedSiteCommitMetadata:{...verifiedSiteCommitMetadata,[field]:value}}))]) {
      assert.equal(releaseUpdateAge(releaseFixture,{...options,...replacement}).source,'unknown');
    }
    assert.equal(releaseUpdateAge({...releaseFixture,...verifiedSiteCommitMetadata},{now}).source,'unknown','ordinary release fields cannot attest publication');
  }
  assert.equal(releaseUpdateAge({}).text,'Publication time unavailable');
  assert.equal(formatReleaseUpdateAge(date,'invented',now).nextUpdateMs,null);
  const preferred = releaseUpdateAge(releaseFixture,{now,installedCommit:cdnPointer.commit,
    verifiedReleasePointer:{...cdnPointer,publishedAt:date},
    verifiedSiteCommitMetadata:{repository:cdnPointer.repository,commit:cdnPointer.commit,committedAt:releaseFixture.preparedAt}});
  assert.equal(preferred.source,'updated','actual pointer publication takes priority over commit/preparation');
});

test('existing canonical CDN fallback supplies a matching automatic launcher age without another request', async () => {
  const document = new FakeDocument(); document.defaultView = new EventTarget();
  document.location = {href:'https://script.googleusercontent.com/userCodeAppPanel'};
  document.baseURI = `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/`;
  document.defaultView.__polytrackAutomaticLoad = Promise.resolve();
  const element = document.createElement('time'); document.body.append(element);
  let next = 0, calls = 0; const timers = new Map();
  const now = Date.parse(cdnPointer.publishedAt) + 3600000;
  const binding = bindReleaseUpdateAge(element,{document,release:releaseFixture,now:()=>now,
    setTimeout:fn=>{timers.set(++next,fn);return next;},clearTimeout:id=>timers.delete(id)});
  assert.equal(element.textContent,'Publication time unavailable');
  const h = harness({document,endpoint:CANONICAL_SITE_VERSION_URL,fetch:async url=>{
    calls++;
    if (url.startsWith(CANONICAL_SITE_VERSION_URL)) throw TypeError('Blocked Pages');
    if (url === CANONICAL_RELEASE_POINTER_URL) return jsonResponse(cdnPointer);
    assert.equal(url,cdnVersionUrl); return jsonResponse({revision:44});
  }});
  await h.handle.check();
  assert.equal(calls,3); assert.equal(element.textContent,'Updated 1 hour ago');
  assert.equal(timers.size,1);
  assert.equal(releaseUpdateAge(releaseFixture,{document,now}).source,'updated');
  document.location.href='https://foreign.example/';
  assert.equal(releaseUpdateAge(releaseFixture,{document,now}).source,'unknown','a foreign host does not inherit launcher trust');
  h.handle.dispose(); binding.dispose(); assert.equal(timers.size,0);
});

test('Help age binding reuses one local timer and cleans up on hide, pagehide, rebind, detach and disposal', () => {
  const document = new FakeDocument(); document.defaultView = new EventTarget();
  const element = document.createElement('time'); document.body.append(element);
  let time = preparedAt, next = 0; const timers = new Map();
  const options = {document, release: releaseFixture, ...verifiedAge, now: () => time,
    setTimeout: (fn, delay) => { timers.set(++next, {fn, delay}); return next; }, clearTimeout: id => timers.delete(id)};
  const binding = bindReleaseUpdateAge(element, options);
  assert.equal(timers.size, 1); assert.equal(element.textContent, 'Updated less than a minute ago');
  for (let i = 0; i < 20; i++) binding.refresh();
  assert.equal(timers.size, 1);
  time += 3600000; [...timers.values()][0].fn();
  assert.equal(timers.size, 1); assert.equal(element.textContent, 'Updated 1 hour ago');
  document.visibilityState = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); assert.equal(timers.size, 0);
  time += 86400000; document.visibilityState = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 1); assert.equal(element.textContent, 'Updated 1 day ago');
  document.defaultView.dispatchEvent(new Event('pagehide')); assert.equal(timers.size, 0);
  document.defaultView.dispatchEvent(new Event('focus')); assert.equal(timers.size, 0);
  document.defaultView.dispatchEvent(new Event('pageshow')); assert.equal(timers.size, 1);
  const rebound = bindReleaseUpdateAge(element, options); assert.equal(timers.size, 1);
  binding.dispose(); assert.equal(timers.size, 1);
  element.remove(); [...timers.values()][0].fn(); assert.equal(timers.size, 0);
  rebound.dispose(); rebound.dispose(); document.defaultView.dispatchEvent(new Event('focus')); assert.equal(timers.size, 0);
  document.body.append(element);
  const unknown = bindReleaseUpdateAge(element, {...options, release: {},verifiedSiteCommitMetadata:undefined,installedCommit:undefined});
  assert.equal(element.datetime, undefined); assert.equal(timers.size, 0); unknown.dispose();
});

test('installed notice shows only the public release, bounds local notes and disposes age without acknowledging', () => {
  let next = 0; const timers = new Map(), storage = memoryStorage();
  const h = noticeHarness({storage, ...verifiedAge, release: {...releaseFixture, notes: ['a'.repeat(500), ...Array(20).fill('Short note.')]},
    now: () => preparedAt, setTimeout: fn => { timers.set(++next, fn); return next; }, clearTimeout: id => timers.delete(id)});
  const dialog = h.document.notice;
  assert.equal(dialog.children[0].textContent, 'PolyTrack Ranked - Update 241');
  assert.doesNotMatch(String(dialog.children[1].textContent || ''), /saved runs|client|209/i);
  assert.equal(dialog.children[2].children.length, 4);
  assert.ok(dialog.children[2].children.every(item => item.textContent.length <= 220));
  assert.equal(timers.size, 1);
  h.document.visibilityState = 'hidden'; h.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0); assert.equal(storage.getItem('polytrack-site-update-ack-v1:205'), null);
  h.document.visibilityState = 'visible'; h.handle.resume(); assert.equal(timers.size, 1);
  h.handle.dispose(); assert.equal(timers.size, 0);
});

test('installed notice forwards the explicit local release commit date to its live binding', () => {
  let next=0,time=preparedAt+3600000; const timers=new Map();
  const h=noticeHarness({release:releaseFixture,verifiedReleaseCommitAt:releaseFixture.preparedAt,
    now:()=>time,setTimeout:fn=>{timers.set(++next,fn);return next;},clearTimeout:id=>timers.delete(id)});
  const age=h.document.notice.children[1].children[0];
  assert.equal(age.textContent,'Committed 1 hour ago'); assert.equal(timers.size,1);
  h.document.dispatchEvent(new Event('polytrack-release-publication'));
  assert.equal(age.textContent,'Committed 1 hour ago'); assert.equal(timers.size,1);
  time+=86400000; [...timers.values()][0]();
  assert.equal(age.textContent,'Committed 1 day ago'); assert.equal(timers.size,1);
  h.handle.dispose(); assert.equal(timers.size,0);
});

test('foreign hosts offer only a fixed explicit new-tab link, and click safety still applies', async () => {
  const h = harness({endpoint: CANONICAL_SITE_VERSION_URL, fetch: async () => jsonResponse({revision: 44})});
  await h.handle.check(); const offer = h.document.button;
  assert.equal(offer.tag, 'a'); assert.equal(offer.href, UPDATED_GAME_URL);
  assert.equal(offer.target, '_blank'); assert.equal(offer.rel, 'noopener noreferrer');
  assert.match(offer['aria-label'], /new tab/);
  let prevented = false; offer.listeners.click({preventDefault() { prevented = true; }});
  assert.equal(prevented, true); assert.equal(h.reloadChecks, 1); h.handle.dispose();
});

test('acknowledgement follows the manual release number, not the internal client revision', () => {
  const storage = memoryStorage(); storage.setItem('polytrack-site-update-ack-v1:209', 'acknowledged');
  const first = noticeHarness({revision: 209, release: releaseFixture, storage});
  assert.ok(first.document.notice, 'an old client acknowledgement cannot hide a new manual release');
  first.document.notice.children.at(-1).listeners.click(); first.handle.dispose();
  assert.equal(storage.getItem('polytrack-site-update-ack-release-v1:241'), 'acknowledged');
  const same = noticeHarness({revision: 210, release: releaseFixture, storage});
  assert.equal(same.document.notice, undefined); same.handle.dispose();
  const next = noticeHarness({revision: 209, release: {...releaseFixture, number: 242}, storage});
  assert.ok(next.document.notice); next.handle.dispose();
});

test('canonical page reloads its own document only after an explicit safe click', async () => {
  const document = new FakeDocument(); document.baseURI = UPDATED_GAME_URL;
  let reloads = 0; document.defaultView = new EventTarget(); document.defaultView.location = {reload() { reloads++; }};
  const h = harness({document, endpoint: CANONICAL_SITE_VERSION_URL, canReload: () => true,
    fetch: async () => jsonResponse({revision: 44})});
  await h.handle.check(); const offer = document.button;
  assert.equal(offer.tag, 'button'); assert.equal(reloads, 0);
  offer.listeners.click(); assert.equal(reloads, 1); h.handle.dispose();
});

test('audited Apps Script and CDN automatic launchers reload in place and expire only pointer discovery', async () => {
  for (const href of ['https://script.google.com/macros/s/deployment/exec',
    'https://script.googleusercontent.com/userCodeAppPanel',
    'https://n-example-script.googleusercontent.com/userCodeAppPanel',
    'https://script.googleusercontent.com/macros/echo?user_content_key=test',
    'https://cdn.jsdelivr.net/gh/StaticQuasar931/PolyTrack-0.6.3-Ranked@main/apps-script/index.html']) {
    const document = new FakeDocument(); document.location = {href}; document.baseURI = `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/`;
    let reloads = 0, safe = false;
    const storage = memoryStorage(), cached = {sha: cdnPointer.commit, indexSha256: cdnPointer.indexSha256, checkedAt: 12345};
    storage.setItem('polytrack-automatic-release-v2', JSON.stringify(cached)); storage.setItem('saved-run', 'keep');
    document.defaultView = new EventTarget();
    Object.assign(document.defaultView, {__polytrackAutomaticLoad: Promise.resolve(), localStorage: storage, location: {reload() { reloads++; }}});
    const h = harness({document, endpoint: CANONICAL_SITE_VERSION_URL, canReload: () => safe, fetch: async () => jsonResponse({revision: 44})});
    await h.handle.check(); const offer = document.button;
    assert.equal(offer.tag, 'button', href); assert.equal(offer.href, undefined); assert.equal(reloads, 0);
    offer.listeners.click({preventDefault() {}}); assert.equal(reloads, 0);
    assert.equal(JSON.parse(storage.getItem('polytrack-automatic-release-v2')).checkedAt, 12345);
    safe = true; offer.listeners.click(); assert.equal(reloads, 1);
    assert.deepEqual(JSON.parse(storage.getItem('polytrack-automatic-release-v2')), {...cached, checkedAt: 0});
    assert.equal(storage.getItem('saved-run'), 'keep'); h.handle.dispose();
  }
});

test('foreign copies cannot gain launcher reload privileges from a base tag or marker alone', async () => {
  for (const [href, base, marker] of [
    ['https://foreign.example/', `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/`, Promise.resolve()],
    ['https://script.googleusercontent.com.attacker.invalid/userCodeAppPanel', `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/`, Promise.resolve()],
    ['https://script.googleusercontent.com/userCodeAppPanel', 'https://cdn.jsdelivr.net/gh/other/repo@main/', Promise.resolve()],
    ['https://script.googleusercontent.com/userCodeAppPanel', `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/`, undefined],
    ['https://cdn.jsdelivr.net/gh/other/repo@main/index.html', `https://cdn.jsdelivr.net/gh/${cdnPointer.repository}@${cdnPointer.commit}/`, Promise.resolve()]
  ]) {
    const document = new FakeDocument(); document.location = {href}; document.baseURI = base;
    document.defaultView = new EventTarget(); document.defaultView.__polytrackAutomaticLoad = marker;
    const h = harness({document, endpoint: CANONICAL_SITE_VERSION_URL, fetch: async () => jsonResponse({revision: 44})});
    await h.handle.check(); assert.equal(document.button.tag, 'a', href); assert.equal(document.button.href, UPDATED_GAME_URL); h.handle.dispose();
  }
});

const oldCopyKey = 'polytrack-old-copy-v1:%2Fpath%2F';
const oldCopyNotice = document => document.body.children.find(node => node.dataset.siteOldCopy && !node.removed);
function oldCopyHarness(storage, options = {}) {
  const document = options.document || new FakeDocument();
  document.defaultView ||= new EventTarget();
  document.defaultView.localStorage = storage;
  let requests=0;const fetch=options.fetch || (async()=>jsonResponse({revision:44}));
  const h=harness({document, endpoint:CANONICAL_SITE_VERSION_URL, canReload:()=>true, ...options,
    fetch:async(...args)=>{requests++;return fetch(...args);}});
  return {...h,get requestCount(){return requests;}};
}

test('old copy notice requires two distinct documents with fresh newer results, not polling or reinstalling',async()=>{
  const storage=memoryStorage(),first=oldCopyHarness(storage);
  await first.handle.check();assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,1);
  for(let i=1;i<=4;i++){first.setTime(1000+i*INTERVAL);await first.handle.check();first.handle.resume();}
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,1);assert.equal(oldCopyNotice(first.document),undefined);
  first.handle.dispose();
  const same=oldCopyHarness(storage,{document:first.document});await same.handle.check();
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,1);same.handle.dispose();
  const second=oldCopyHarness(storage);await second.handle.check();
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,2);
  const notice=oldCopyNotice(second.document);assert.ok(notice);
  assert.equal(notice.tag,'aside');assert.equal(notice.role,'status');assert.equal(second.document.dialog,undefined);
  assert.equal(notice.children[0].textContent,'This copy is still on an older version. Refreshing may not update it.');
  const link=notice.children[1];assert.equal(link.href,UPDATED_GAME_URL);assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener noreferrer');
  assert.equal(second.document.button.tag,'a');assert.equal(second.document.button.href,UPDATED_GAME_URL);
  assert.equal(second.requestCount,1,'no extra discovery requests');second.handle.dispose();
});

test('failed, invalid and non-newer checks never count an initialization',async()=>{
  for(const response of [null,{revision:'44'},{revision:43},{revision:42},{revision:44,minimumSupportedRevision:45}]){
    const storage=memoryStorage(),h=oldCopyHarness(storage,{fetch:async()=>{if(response===null)throw Error('offline');return jsonResponse(response);}});
    await h.handle.check();assert.equal(storage.getItem(oldCopyKey),null);assert.equal(oldCopyNotice(h.document),undefined);h.handle.dispose();
  }
  const storage=memoryStorage();let fail=true;
  const first=oldCopyHarness(storage,{fetch:async()=>{if(fail)throw Error('offline');return jsonResponse({revision:44});}});
  await first.handle.check();fail=false;first.setTime(1000+INTERVAL);await first.handle.check();
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,1);first.handle.dispose();
  let resolve;const late=oldCopyHarness(storage,{fetch:()=>new Promise(done=>{resolve=done;})});
  const pending=late.handle.check();await Promise.resolve();late.handle.dispose();resolve(jsonResponse({revision:44}));await pending;
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,1);
});

test('old-copy notice clears on failed or no-longer-newer confirmation and recovers without recounting',async()=>{
  const storage=memoryStorage(),first=oldCopyHarness(storage);await first.handle.check();first.handle.dispose();
  let response={revision:44},fail=false;
  const h=oldCopyHarness(storage,{fetch:async()=>{if(fail)throw Error('offline');return jsonResponse(response);}});
  await h.handle.check();assert.ok(oldCopyNotice(h.document));
  fail=true;h.setTime(1000+INTERVAL);await h.handle.check();h.handle.resume();assert.equal(oldCopyNotice(h.document),undefined);
  fail=false;h.setTime(1000+2*INTERVAL);await h.handle.check();assert.ok(oldCopyNotice(h.document));
  response={revision:43};h.setTime(1000+3*INTERVAL);await h.handle.check();h.handle.resume();assert.equal(oldCopyNotice(h.document),undefined);
  response={revision:45};h.setTime(1000+4*INTERVAL);await h.handle.check();assert.ok(oldCopyNotice(h.document));
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,2);h.handle.dispose();
});

test('old copy state caps at three, expires after seven days and resets with installed revision',async()=>{
  const storage=memoryStorage();
  for(let i=0;i<5;i++){const h=oldCopyHarness(storage);await h.handle.check();h.handle.dispose();}
  assert.deepEqual(JSON.parse(storage.getItem(oldCopyKey)),{revision:43,count:3,firstSeenAt:1000});
  const expired=oldCopyHarness(storage,{now:()=>1000+7*86400000});await expired.handle.check();
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,1);assert.equal(oldCopyNotice(expired.document),undefined);expired.handle.dispose();
  const changed=oldCopyHarness(storage,{revision:42});await changed.handle.check();
  assert.deepEqual(JSON.parse(storage.getItem(oldCopyKey)),{revision:42,count:1,firstSeenAt:1000});changed.handle.dispose();
});

test('old copy storage is optional, bounded and limited to pathname without query identifiers',async()=>{
  for(const storage of [undefined,{getItem(){throw Error('denied');}},{getItem:()=>null,setItem(){throw Error('quota');}}]){
    const h=oldCopyHarness(storage);await h.handle.check();assert.equal(oldCopyNotice(h.document),undefined);
    assert.equal(h.document.button.href,UPDATED_GAME_URL);assert.equal(h.handle.getCompatibility().onlineAllowed,true);h.handle.dispose();
  }
  const document=new FakeDocument();document.location={href:'https://copy.example/path/?private=secret#player'};
  const operations=[],storage={getItem(key){operations.push(['get',key]);return null;},setItem(key,value){operations.push(['set',key]);assert.ok(value.length<256);assert.deepEqual(Object.keys(JSON.parse(value)),['revision','count','firstSeenAt']);}};
  const h=oldCopyHarness(storage,{document});await h.handle.check();assert.deepEqual(operations.filter(operation=>operation[1]!=='polytrack-update-reminders-v1'),[['get',oldCopyKey],['set',oldCopyKey]]);h.handle.dispose();
  document.location={href:'https://copy.example/'+ 'x'.repeat(257)};
  const long=oldCopyHarness(storage,{document,revision:42});await long.handle.check();assert.equal(operations.filter(operation=>operation[1]!=='polytrack-update-reminders-v1').length,2);long.handle.dispose();
  for(const raw of ['bad','x'.repeat(257),JSON.stringify({revision:43,count:500,firstSeenAt:1000}),JSON.stringify({revision:43,count:2,firstSeenAt:2000})]){
    const bad=memoryStorage();bad.setItem(oldCopyKey,raw);const h=oldCopyHarness(bad);await h.handle.check();assert.equal(JSON.parse(bad.getItem(oldCopyKey)).count,1);h.handle.dispose();
  }
});

test('official pages, local endpoints and CDN launchers never accrue old-copy state',async()=>{
  for(const href of [UPDATED_GAME_URL,UPDATED_GAME_URL+'index.html',
    'https://cdn.jsdelivr.net/gh/StaticQuasar931/PolyTrack-0.6.3-Ranked@main/index.html']){
    const document=new FakeDocument();document.location={href};document.baseURI=href;
    const storage={getItem(){assert.fail('not foreign copy');},setItem(){assert.fail('not foreign copy');}};
    const h=oldCopyHarness(storage,{document});await h.handle.check();assert.equal(oldCopyNotice(document),undefined);h.handle.dispose();
  }
  const storage=memoryStorage(),local=oldCopyHarness(storage,{endpoint:'site-version.json'});await local.handle.check();
  assert.equal(storage.getItem(oldCopyKey),null);local.handle.dispose();
  const document=new FakeDocument();document.location={href:'https://script.google.com/macros/s/test/exec'};
  document.baseURI='https://cdn.jsdelivr.net/gh/'+cdnPointer.repository+'@'+cdnPointer.commit+'/';
  document.defaultView=new EventTarget();document.defaultView.__polytrackAutomaticLoad=Promise.resolve();
  const launcher=oldCopyHarness(storage,{document});await launcher.handle.check();assert.equal(storage.getItem(oldCopyKey),null);launcher.handle.dispose();
});

test('old-copy notice defers around native dialogs and unsafe visibility without changing compatibility',async()=>{
  const storage=memoryStorage(),first=oldCopyHarness(storage);await first.handle.check();first.handle.dispose();
  const document=new FakeDocument(),native=document.createElement('dialog');native.open=true;document.body.append(native);
  document.querySelectorAll=()=>native.open?[native]:[];
  let idle=true;const h=oldCopyHarness(storage,{document,isIdle:()=>idle});await h.handle.check();
  assert.equal(JSON.parse(storage.getItem(oldCopyKey)).count,2);assert.equal(oldCopyNotice(document),undefined);
  native.open=false;h.handle.resume();assert.ok(oldCopyNotice(document));
  idle=false;h.handle.resume();assert.equal(oldCopyNotice(document),undefined);
  idle=true;document.visibilityState='hidden';h.handle.resume();assert.equal(oldCopyNotice(document),undefined);
  document.visibilityState='visible';h.handle.resume();assert.ok(oldCopyNotice(document));
  assert.equal(h.handle.getCompatibility().onlineAllowed,true);h.handle.dispose();
  const unsupported=oldCopyHarness(storage,{fetch:async()=>jsonResponse({revision:44,minimumSupportedRevision:44})});await unsupported.handle.check();
  assert.ok(unsupported.document.dialog);assert.equal(oldCopyNotice(unsupported.document),undefined);
  assert.equal(unsupported.handle.getCompatibility().onlineAllowed,false);unsupported.handle.dispose();
});

test('old-copy dismissal and disposal preserve focus, keep the existing link and never navigate automatically',async()=>{
  const storage=memoryStorage(),first=oldCopyHarness(storage);await first.handle.check();first.handle.dispose();
  const document=new FakeDocument(),before=document.createElement('button');document.body.append(before);before.focus();
  let safe=false,reloads=0;document.defaultView=new EventTarget();document.defaultView.location={reload(){reloads++;}};
  const h=oldCopyHarness(storage,{document,canReload:()=>safe});await h.handle.check();
  assert.equal(document.activeElement,before);const node=oldCopyNotice(document),link=node.children[1],dismiss=node.children[2];
  let prevented=false;link.listeners.click({preventDefault(){prevented=true;}});assert.equal(prevented,true);
  safe=true;prevented=false;link.listeners.click({preventDefault(){prevented=true;}});assert.equal(prevented,false);
  dismiss.focus();dismiss.listeners.click();assert.equal(document.activeElement,before);assert.equal(oldCopyNotice(document),undefined);
  h.setTime(1000+INTERVAL);await h.handle.check();h.handle.resume();assert.equal(oldCopyNotice(document),undefined);
  assert.equal(document.button.href,UPDATED_GAME_URL);assert.equal(reloads,0);h.handle.dispose();assert.equal(document.activeElement,before);
  const next=oldCopyHarness(storage);const anchor=next.document.createElement('button');next.document.body.append(anchor);anchor.focus();
  await next.handle.check();oldCopyNotice(next.document).children[2].focus();next.handle.dispose();
  assert.equal(next.document.activeElement,anchor);assert.equal(oldCopyNotice(next.document),undefined);assert.equal(next.timers.size,0);
});

// Optional local browser verification. No install/download and no external requests.
let chromium;
try { if (process.env.POLYTRACK_UNIT_ONLY !== '1') ({chromium} = createRequire(new URL('./verifier/package.json', import.meta.url))(
  process.env.PLAYWRIGHT_MODULE || 'playwright')); } catch { /* Unit tests remain dependency-free. */ }
test('installed revision notice uses native keyboard focus, waits for safe menus and persists explicit acknowledgement',
  {skip: !chromium}, async () => {
    const browser = await chromium.launch({headless: true});
    try {
      const page = await browser.newPage();
      const source = readFileSync(new URL('./site-updates.mjs', import.meta.url), 'utf8');
      let external = 0;
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'notice.test') { external++; return route.abort(); }
        return route.fulfill({contentType: url.pathname.endsWith('.mjs') ? 'text/javascript' : 'text/html',
          body: url.pathname.endsWith('site-update-dismissal.mjs') ? readFileSync(new URL('./site-update-dismissal.mjs',import.meta.url),'utf8') : url.pathname.endsWith('release-history.mjs') ? readFileSync(new URL('./release-history.mjs',import.meta.url),'utf8') : url.pathname.endsWith('.mjs') ? source : '<button id="play">Play</button><div id="menu" hidden>Settings</div>'});
      });
      const install = async () => page.evaluate(async () => {
        window.module = await import('/site-updates.mjs'); window.ready = false; window.racing = false;
        window.nativeKeys = [];
        document.addEventListener('keydown', event => nativeKeys.push(event.key), true);
        document.addEventListener('keyup', event => nativeKeys.push(event.key), true);
        document.getElementById('play').focus();
        window.notice = module.installInstalledRevisionNotice({revision: 205,
          release: {number: 236, notes: ['Fixture update note.']},
          isReady: () => ready, isIdle: () => !racing && document.getElementById('menu').hidden});
      });
      await page.goto('https://notice.test/'); await install();
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 0);
      await page.evaluate(() => { ready = true; document.getElementById('menu').hidden = false; notice.resume(); });
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 0);
      await page.evaluate(() => { document.getElementById('menu').hidden = true; racing = true; notice.resume(); });
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 0);
      await page.evaluate(() => { racing = false; notice.resume(); });
      assert.equal(await page.getByRole('dialog', {name: 'PolyTrack Ranked - Update 236'}).count(), 1);
      assert.equal(await page.locator('aside[data-site-installed-revision]').evaluate(node=>getComputedStyle(node).fontSize),'22px');
      assert.equal(await page.getByRole('button',{name:'Dismiss update notice',exact:true}).evaluate(node=>getComputedStyle(node).borderRadius),'0px');
      for (const [width,height] of [[320,568],[844,320],[1366,768]]) {
        await page.setViewportSize({width,height});
        assert.equal(await page.locator('aside[data-site-installed-revision]').evaluate(node => {
          const rect = node.getBoundingClientRect();
          return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight && node.scrollWidth <= node.clientWidth;
        }), true);
      }
      assert.equal(await page.evaluate(() => document.activeElement.id), 'play');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'OK');
      assert.ok((await page.evaluate(() => nativeKeys)).includes('Tab'));
      assert.equal(await page.evaluate(() => localStorage.getItem('polytrack-site-update-ack-release-v1:236')), null);
      await page.reload(); await install(); await page.evaluate(() => { ready = true; notice.resume(); });
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 1, 'merely showing the notice does not consume it');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 1);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'play');
      assert.ok((await page.evaluate(() => nativeKeys)).includes('Escape'));
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('polytrack-site-update-ack-release-v1:236')), 'acknowledged');
      await page.reload(); await install(); await page.evaluate(() => { ready = true; notice.resume(); });
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 0, 'acknowledgement survives a real refresh');
      await page.evaluate(() => { notice.dispose(); window.notice = module.installInstalledRevisionNotice({revision: 206, isReady: () => true, isIdle: () => true}); });
      assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 1, 'a different installed revision gets one notice');
      await page.getByRole('button',{name:'Dismiss update notice'}).click(); assert.equal(await page.locator('aside[data-site-installed-revision]').count(), 0);
      await page.keyboard.press('='); assert.ok((await page.evaluate(() => nativeKeys)).includes('='));
      await page.evaluate(() => notice.dispose()); assert.equal(external, 0);
    } finally { await browser.close(); }
  });
test('native dialog keyboard focus, mobile fit and new-tab navigation preserve the current page',
  {skip: !chromium}, async () => {
    const browser = await chromium.launch({headless: true});
    try {
      const context = await browser.newContext();
      await context.route('**/*', route => route.fulfill({contentType: 'text/html', body: '<title>Updated game fixture</title>'}));
      const font = readFileSync(new URL('../forced_square.woff2', import.meta.url));
      await context.route('**/forced_square.woff2', route => route.fulfill({contentType: 'font/woff2', body: font}));
      const page = await context.newPage();
      await page.goto('https://game.example/');
      await page.setContent(`<base href="https://game.example/"><style>
        @font-face {font-family:ForcedSquare;src:url('/forced_square.woff2') format('woff2')}
        body {margin:0;padding:24px;background:#101a35;color:#f5f7ff;font:18px ForcedSquare,sans-serif}
        #before {padding:12px;border:2px solid #7e9bd1;background:#28346a;color:white;font:inherit}
      </style><button id="before">Existing game</button>`);
      const source = historyBrowserBundle()+readFileSync(new URL('./site-updates.mjs', import.meta.url), 'utf8').replace(/^const \{[^\n]+\}=await import\([^\n]+;\r?\n/gm,'');
      await page.evaluate(async source => {
        document.getElementById('before').focus();
        const blob = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
        const {installSiteUpdates} = await import(blob);
        URL.revokeObjectURL(blob);
        localStorage.setItem('polytrack-qa-progress', JSON.stringify({track: 'fixture', best: 1234}));
        sessionStorage.setItem('polytrack-qa-session', 'preserve-current-session');
        window.runSentinel = {frames: 4321, track: 'fixture'};
        window.compatibilityOnlineAllowed = true;
        window.compatibilityStates = [];
        window.updater = installSiteUpdates({revision: 158, isIdle: () => true,
          fetch: async () => ({ok: true, json: async () => ({revision: 160, minimumSupportedRevision: 159})}),
          onCompatibilityChange: state => {
            window.compatibilityStates.push(state);
            window.compatibilityOnlineAllowed = state.onlineAllowed !== false;
          }});
        await window.updater.check();
        await document.fonts.ready;
      }, source);
      const session = () => page.evaluate(() => ({local: {...localStorage}, session: {...sessionStorage},
        run: window.runSentinel}));
      const before = await session();
      const dialog = page.getByRole('dialog', {name: 'Update needed for online play'});
      assert.equal(await dialog.isVisible(), true);
      assert.equal(await dialog.evaluate(node=>getComputedStyle(node).fontSize),'22px');
      assert.equal(await dialog.locator('h2').evaluate(node=>getComputedStyle(node).fontWeight),'400');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Stay here offline');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Open updated game');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Stay here offline');
      for (const [width, height] of [[320, 568], [568, 320], [1366, 900]]) {
        await page.setViewportSize({width, height});
        assert.equal(await dialog.evaluate(node => {
          const rect = node.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight &&
            node.scrollWidth <= node.clientWidth;
        }), true, `dialog fits ${width}x${height}`);
        if (process.env.POLYTRACK_AUDIT_SCREENSHOT_DIR && (width === 320 || width === 1366)) {
          const directory = resolve(process.env.POLYTRACK_AUDIT_SCREENSHOT_DIR);
          mkdirSync(directory, {recursive: true});
          await page.screenshot({path: resolve(directory, `site-compatibility-${width === 320 ? '320px' : 'desktop'}.png`)});
        }
      }
      const [popup] = await Promise.all([page.waitForEvent('popup'),
        page.getByRole('link', {name: 'Open updated game in a new tab', exact: true}).click()]);
      await popup.waitForLoadState();
      assert.equal(popup.url(), UPDATED_GAME_URL);
      assert.equal(page.url(), 'https://game.example/');
      assert.equal(await popup.evaluate(() => window.opener), null);
      assert.deepEqual(await session(), before, 'opening official URL preserves storage and in-memory session');
      await popup.close(); await page.bringToFront();
      await page.keyboard.press('Escape');
      assert.equal(await dialog.count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'before');
      assert.equal(await page.evaluate(() => window.updater.getCompatibility().onlineAllowed), false);
      assert.equal(await page.evaluate(() => window.compatibilityOnlineAllowed), false);
      assert.deepEqual(await session(), before, 'staying offline preserves all fixture data');
      await page.evaluate(() => window.updater.dispose());
      assert.deepEqual(await session(), before, 'disposal does not clear local data');
    } finally { await browser.close(); }
  });

test('a visible badge rechecks idle at click even when canReload alone would allow it',async()=>{
  const document=new FakeDocument();document.baseURI=UPDATED_GAME_URL;document.defaultView=new EventTarget();
  let idle=true,reloads=0;document.defaultView.location={reload(){reloads++;}};
  const h=harness({document,endpoint:CANONICAL_SITE_VERSION_URL,isIdle:()=>idle,canReload:()=>true,fetch:async()=>jsonResponse({revision:44})});
  await h.handle.check();idle=false;document.button.listeners.click();assert.equal(reloads,0);
  idle=true;document.button.listeners.click();assert.equal(reloads,1);h.handle.dispose();
});
test('local compatibility reload failures restore the modal without changing unsupported policy',async()=>{
  for(const failure of ['guard','reload']){
    const document=new FakeDocument();document.baseURI=UPDATED_GAME_URL;document.defaultView=new EventTarget();
    let reloads=0;document.defaultView.location={reload(){reloads++;throw Error('blocked reload');}};
    const h=harness({document,endpoint:CANONICAL_SITE_VERSION_URL,revision:158,response:unsupported,
      canReload:()=>{if(failure==='guard')throw Error('blocked guard');return true;},fetch:async()=>jsonResponse(unsupported)});
    await h.handle.check();const dialog=document.dialog,button=dialog.children[2].children[0];
    assert.equal(button.textContent,'Reload to update');button.listeners.click({preventDefault(){}});
    assert.equal(dialog.open,true);assert.equal(h.handle.getCompatibility().onlineAllowed,false);
    assert.equal(reloads,failure==='guard'?0:1);h.handle.dispose();
  }
});

test('blocked floating feedback watches only menu mutations, coalesces callbacks and disconnects after restoration',async()=>{
 const document=new FakeDocument();document.baseURI=UPDATED_GAME_URL;document.defaultView=new EventTarget();
 let idle=true,reloads=0,observer,disconnects=0;document.defaultView.location={reload(){reloads++;}};
 document.defaultView.MutationObserver=class{constructor(callback){this.callback=callback;observer=this;}observe(target,options){assert.equal(target,document.body);assert.deepEqual(options.attributeFilter,['class','style','hidden','open']);}disconnect(){disconnects++;}};
 const h=harness({document,endpoint:CANONICAL_SITE_VERSION_URL,isIdle:()=>idle,canReload:()=>true,fetch:async()=>jsonResponse({revision:44})});
 await h.handle.check();assert.equal(observer,undefined,'no observer or extra polling before a blocked click');
 idle=false;document.button.listeners.click();assert.equal(document.button.textContent,'To update, leave the current run or editor');
 observer.callback([{type:'childList',target:{matches:()=>false},addedNodes:[{nodeType:3}],removedNodes:[]}]);
 assert.equal([...h.timers.values()].filter(timer=>timer.delay===100).length,0,'HUD text changes do not schedule safety work');
 observer.callback();observer.callback();assert.equal([...h.timers.values()].filter(timer=>timer.delay===100).length,1);
 idle=true;const [id,timer]=[...h.timers].find(([,timer])=>timer.delay===100);h.timers.delete(id);timer.fn();
 assert.equal(document.button.textContent,'Update available');assert.equal(disconnects,1);assert.equal(reloads,0);
 idle=false;document.button.listeners.click();observer.callback();h.handle.dispose();assert.equal(h.timers.size,0);assert.equal(disconnects,2);
});

test('reload exceptions and missing reload APIs never masquerade as an unsafe main menu',async()=>{
 for(const failure of ['guard','reload','missing']){
  const document=new FakeDocument();document.baseURI=UPDATED_GAME_URL;document.defaultView=new EventTarget();
  let observers=0,reloads=0,fail=true;
  document.defaultView.location={reload(){reloads++;if(fail)throw Error('blocked reload');}};
  if(failure==='missing')delete document.defaultView.location.reload;
  document.defaultView.MutationObserver=class{constructor(){observers++;}observe(){}disconnect(){}};
  const h=harness({document,endpoint:CANONICAL_SITE_VERSION_URL,canReload:()=>{if(failure==='guard'&&fail)throw Error('guard failed');return true;},fetch:async()=>jsonResponse({revision:44})});
  await h.handle.check();document.button.listeners.click({preventDefault(){}});
  assert.equal(document.button.textContent,'Update could not reload. Try again.');
  assert.equal(document.button['aria-label'],document.button.textContent);
  assert.equal(observers,0,'technical failures do not start menu watchers');
  fail=false;document.defaultView.location.reload=()=>reloads++;
  const before=reloads;document.button.listeners.click();assert.equal(reloads,before+1);h.handle.dispose();
 }
});

test('queued blocked-menu work skips subsequent mutation scans and late callbacks after disposal',async()=>{
 const document=new FakeDocument();document.baseURI=UPDATED_GAME_URL;document.defaultView=new EventTarget();let observer;
 document.defaultView.MutationObserver=class{constructor(callback){this.callback=callback;observer=this;}observe(){}disconnect(){}};
 const h=harness({document,endpoint:CANONICAL_SITE_VERSION_URL,fetch:async()=>jsonResponse({revision:44})});
 await h.handle.check();document.button.listeners.click();observer.callback();
 let inspected=0;const noisy={type:'attributes',target:{matches(){inspected++;return true;}}};
 for(let i=0;i<100;i++)observer.callback([noisy]);
 assert.equal(inspected,0,'one scheduled safety check bounds work across mutation batches');
 h.handle.dispose();observer.callback([noisy]);assert.equal(inspected,0);assert.equal(h.timers.size,0);
});

test('release age uses readable weeks and local exact dates without a network check',()=>{
 const time='2026-10-01T12:00:00.000Z';
 for(const [elapsed,text]of [[604800000,'1 week'],[1209600000,'2 weeks']]){
  const age=formatReleaseUpdateAge(time,'updated',Date.parse(time)+elapsed);
  assert.equal(age.text,'Updated '+text+' ago');assert.equal(age.title,'Updated: '+new Date(time).toLocaleString());
  assert.ok(age.nextUpdateMs>0&&age.nextUpdateMs<=60000);
 }
});

test('late initial-loading readiness upgrades a patch-first notice without replacing its menu gate or acknowledgement',()=>{
  for(const returning of [false,true]){
    let loading=true,menu=false;const storage=memoryStorage();
    if(returning)storage.setItem('polytrack-site-update-ack-release-v1:356','acknowledged');
    const release={number:357,revision:301,notes:['Fixture.']};
    const h=noticeHarness({revision:301,release,storage,isReady:()=>menu,isIdle:()=>menu});
    assert.equal(h.document.notice,undefined);
    const same=installInstalledRevisionNotice({document:h.document,revision:301,release,
      isReady:()=>true,isIdle:()=>true,isInitialLoading:()=>loading});
    assert.equal(same,h.handle);assert.ok(h.document.notice?.isConnected);
    assert.equal(storage.getItem('polytrack-site-update-ack-release-v1:357'),null);
    const first=h.document.notice;loading=false;same.resume();assert.equal(h.document.notice,first,'loading completion cannot dismiss or replace a manual notice');
    menu=true;same.resume();assert.ok(h.document.notice?.isConnected);
    h.document.notice.children.at(-1).listeners.click();same.resume();assert.equal(h.document.notice,undefined);
    assert.equal(storage.getItem('polytrack-site-update-ack-release-v1:357'),'acknowledged');same.dispose();
  }
});

test('boot-readiness upgrades are identity-bound and disposed with the original notice',()=>{
  const h=noticeHarness({revision:301,release:{number:357},isReady:()=>false,isIdle:()=>false});
  installInstalledRevisionNotice({document:h.document,revision:302,release:{number:358},isInitialLoading:()=>true});
  assert.equal(h.document.notice,undefined,'a different installed release cannot acquire the boot exception');
  h.handle.dispose();
  const next=noticeHarness({document:h.document,revision:302,release:{number:358},isReady:()=>false,isIdle:()=>false});
  assert.equal(h.document.notice,undefined,'disposal removes the previous boot callback');next.handle.dispose();
});


test('explicit menu checks bypass background cooldown while sharing in-flight work', async()=>{
  const h=harness({response:{revision:43}});await h.handle.check();assert.equal(h.calls,1);
  await h.handle.check();assert.equal(h.calls,1);
  h.setResponse({revision:44});await Promise.all([h.handle.check({force:true}),h.handle.check({force:true})]);
  assert.equal(h.calls,2);assert.ok(h.document.button);
  await h.handle.check();assert.equal(h.calls,2);h.handle.dispose();
});


test('permanent reminder preference never suppresses minimum-revision compatibility without a forced Help check',async()=>{
  const document=new FakeDocument();
  document.defaultView=Object.assign(new EventTarget(),{localStorage:{getItem:key=>key==='polytrack-update-reminders-v1'?JSON.stringify({v:1,d:3,wait:0,off:true}):null,setItem(){}}});
  const h=harness({document,response:{revision:44,minimumSupportedRevision:44}});await h.handle.check();
  assert.equal(h.handle.getCompatibility().onlineAllowed,false);assert.ok(document.dialog);h.handle.dispose();
});

test('update-click attribution waits for safety and rolls back if reload fails',async()=>{
 for(const fails of [false,true]){
  const document=new FakeDocument();document.baseURI=UPDATED_GAME_URL;document.defaultView=new EventTarget();
  const original=UPDATED_GAME_URL+'?mode=ranked#garage';let idle=false,reloads=0,writes=0;
  document.defaultView.location={href:original,reload(){reloads++;if(fails)throw Error('reload failed');}};
  document.defaultView.history={state:{fixture:true},replaceState(state,unused,url){writes++;document.defaultView.location.href=url;}};
  const h=harness({document,endpoint:CANONICAL_SITE_VERSION_URL,isIdle:()=>true,canReload:()=>idle,fetch:async()=>jsonResponse({revision:44})});
  await h.handle.check();document.button.listeners.click({preventDefault(){}});assert.equal(writes,0);assert.equal(reloads,0);
  idle=true;document.button.listeners.click({preventDefault(){}});assert.equal(reloads,1);
  const href=document.defaultView.location.href;
  if(fails){assert.equal(href,original);assert.equal(writes,2);}else{const url=new URL(href);assert.equal(url.searchParams.get('utm_campaign'),'client_44');assert.equal(url.searchParams.get('mode'),'ranked');assert.equal(url.hash,'#garage');}
  h.handle.dispose();
 }
});

function snapshotDocument(generation=89){const document=new FakeDocument();document.querySelector=selector=>selector==='meta[name="polytrack-snapshot"]'?{content:'./public-snapshots'+generation+'/'}:null;return document;}
test('same-client snapshot publication uses the existing check cadence and exact static pointer',async()=>{
 const requested=[],document=snapshotDocument();const h=harness({document,revision:355,fetch:async(url,options)=>{
  requested.push(url);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
  const target=new URL(url);assert.equal(target.origin,'https://game.example');
  if(target.pathname==='/path/site-version.json')return jsonResponse({revision:355,minimumSupportedRevision:172});
  assert.equal(target.pathname,'/path/snapshot-current.json');return jsonResponse({currentdir:'public-snapshots90'});
 }});
 await Promise.all([h.handle.check(),h.handle.check()]);assert.equal(requested.length,2);assert.equal(document.button.textContent,'Update available');
 assert.equal(h.reloadChecks,0);assert.equal(h.handle.getCompatibility().latestRevision,355);assert.equal(h.handle.getCompatibility().onlineAllowed,true);
 await h.handle.check();assert.equal(requested.length,2);h.handle.dispose();assert.equal(h.timers.size,0);
});
test('snapshot update defers throughout a race, rechecks click safety and never auto reloads',async()=>{
 let safe=false,reloads=0;const document=snapshotDocument();document.defaultView=Object.assign(new EventTarget(),{location:{href:document.baseURI,reload(){reloads++;}}});
 const h=harness({document,revision:355,isIdle:()=>safe,canReload:()=>safe,fetch:async url=>jsonResponse(new URL(url).pathname.endsWith('site-version.json')?{revision:355}:{currentdir:'public-snapshots90'})});
 await h.handle.check();assert.equal(document.button,undefined);assert.equal(reloads,0);safe=true;h.handle.resume();assert.equal(document.button.textContent,'Update available');assert.equal(reloads,0);
 safe=false;document.button.listeners.click({preventDefault(){}});assert.equal(reloads,0);safe=true;h.handle.resume();document.button.listeners.click({preventDefault(){}});assert.equal(reloads,1);h.handle.dispose();
});
test('same-generation, older, malformed and missing snapshot identities never invent an update',async()=>{
 for(const currentdir of ['public-snapshots89','public-snapshots88','public-snapshots090','public-snapshots1/../90','https://evil.invalid/public-snapshots90',null]){
  const h=harness({document:snapshotDocument(),revision:355,fetch:async url=>jsonResponse(new URL(url).pathname.endsWith('site-version.json')?{revision:355}:{currentdir})});
  await h.handle.check();assert.equal(h.document.button,undefined,currentdir);h.handle.dispose();
 }
});
test('snapshot updates cannot downgrade the client and unknown installed generation adds no requests',async()=>{
 for(const [revision,document,response]of [[355,snapshotDocument(),{revision:354,snapshotDirectory:'public-snapshots999'}],[355,new FakeDocument(),{revision:355,snapshotDirectory:'public-snapshots90'}]]){
  let calls=0;const h=harness({revision,document,fetch:async()=>{calls++;return jsonResponse(response);}});await h.handle.check();assert.equal(calls,1);assert.equal(document.button,undefined);h.handle.dispose();
 }
});
test('snapshot metadata can piggyback the version response without an additional request',async()=>{
 let calls=0;const h=harness({document:snapshotDocument(),revision:355,fetch:async()=>{calls++;return jsonResponse({revision:355,snapshotDirectory:'public-snapshots90'});}});
 await h.handle.check();assert.equal(calls,1);assert.equal(h.document.button.textContent,'Update available');h.handle.dispose();
});
test('snapshot pointer failure preserves compatibility and a failed optional request cannot fetch arbitrary URLs',async()=>{
 let calls=0;const h=harness({document:snapshotDocument(),revision:355,fetch:async url=>{
  calls++;if(new URL(url).pathname.endsWith('site-version.json'))return jsonResponse({revision:355,minimumSupportedRevision:172});
  assert.equal(new URL(url).pathname,'/path/snapshot-current.json');throw Error('offline');
 }});await h.handle.check();assert.equal(calls,2);assert.equal(h.document.button,undefined);assert.equal(h.handle.getCompatibility().reason,'supported');h.handle.dispose();
});
test('CDN fallback reuses its validated pointer for same-client newer snapshot without another request',async()=>{
 const requested=[],pointer={...cdnPointer,snapshotDirectory:'public-snapshots90'};const h=harness({document:snapshotDocument(),revision:355,endpoint:CANONICAL_SITE_VERSION_URL,fetch:async url=>{
  requested.push(url);if(url.startsWith(CANONICAL_SITE_VERSION_URL))throw Error('Pages blocked');if(url===CANONICAL_RELEASE_POINTER_URL)return jsonResponse(pointer);assert.equal(url,cdnVersionUrl);return jsonResponse({revision:355,minimumSupportedRevision:172});
 }});await h.handle.check();assert.equal(requested.length,3);assert.equal(h.document.button.textContent,'Update available');assert.equal(h.handle.getCompatibility().latestRevision,355);h.handle.dispose();
});
test('snapshot-only update preserves session dismissal and explicit menu-check override',async()=>{
 const document=snapshotDocument();const h=harness({document,revision:355,fetch:async()=>jsonResponse({revision:355,snapshotDirectory:'public-snapshots90'})});await h.handle.check();
 document.button.listeners.contextmenu({preventDefault(){},stopPropagation(){}});const menu=document.body.children.at(-1);menu.children[0].listeners.click({stopPropagation(){}});assert.equal(document.button.hidden,true);
 h.handle.resume();assert.equal(document.button.hidden,true);await h.handle.check({force:true});assert.equal(document.button.hidden,false);h.handle.dispose();
});

test('a bot-published snapshot gets its own one-time notice without a client release bump',()=>{
  const d=new FakeDocument(),state=new Map([['polytrack-site-update-ack-release-v1:467','acknowledged']]);
  const storage={getItem:key=>state.get(key),setItem:(key,value)=>state.set(key,value)};
  d.querySelector=sel=>sel==='meta[name="polytrack-snapshot"]'?{content:'./public-snapshots93/'}:
    sel==='meta[name="polytrack-snapshot-stats"]'?{content:JSON.stringify({generation:93,baseGeneration:92,racers:108,boards:1,results:649})}:null;
  const notice=installInstalledRevisionNotice({document:d,storage,revision:396,release:{number:467,notes:['Manual-only notes.']},isReady:()=>true});
  assert.equal(d.notice.children[0].textContent,'New snapshot 93');
  assert.match(d.notice.children[1].children[1].children[0].textContent,/108 new racers, 1 new ranked track, and 649 new race times/);
  assert.equal(d.notice.dataset.siteInstalledRelease,undefined);
  d.notice.children.at(-1).listeners.click();
  assert.equal(state.get('polytrack-site-update-ack-snapshot-v1:93'),'acknowledged');
  assert.equal(state.get('polytrack-site-update-last-ack-v2'),undefined);
  notice.resume();assert.equal(d.notice,undefined);
  notice.dispose();
});

test('update offer animates again when it returns from gameplay, not on idle polls',async()=>{
 let idle=true;
 const h=harness({isIdle:()=>idle});
 await h.handle.check();
 const b=h.document.button;
 assert.equal(b.animations.length,1);
 idle=false;h.handle.resume();assert.equal(b.hidden,true);
 idle=true;h.handle.resume();assert.equal(b.hidden,false);
 assert.equal(b.animations.length,2);
 h.handle.resume();assert.equal(b.animations.length,2);
 h.handle.dispose();
});

test('persisted restore retires an obsolete offer during cooldown and rechecks without forcing a reload',async()=>{
 const document=new FakeDocument();document.defaultView=new EventTarget();
 const h=harness({document});await h.handle.check();
 const old=document.button;assert.ok(old.isConnected);
 h.setResponse({revision:43});
 document.defaultView.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
 assert.ok(!old.isConnected);
 await h.handle.check();assert.equal(h.calls,2);assert.ok(!document.button.isConnected);
 h.setResponse({revision:45});await h.handle.check({force:true});
 assert.ok(document.button.isConnected);assert.equal(h.reloadChecks,0);
 h.handle.dispose();
});
test('a delayed pre-restore manifest cannot revive an offer after a rollback',async()=>{
 const document=new FakeDocument();document.defaultView=new EventTarget();
 let resolveOld,calls=0;
 const h=harness({document,fetch:()=>++calls===1?new Promise(resolve=>resolveOld=resolve):jsonResponse({revision:43})});
 const old=h.handle.check();await Promise.resolve();
 document.defaultView.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
 resolveOld(jsonResponse({revision:44}));await old;await h.handle.check();
 assert.equal(calls,2);assert.ok(!document.button?.isConnected);h.handle.dispose();
});
