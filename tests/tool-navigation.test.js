import assert from 'node:assert/strict';
import test from 'node:test';
import { bindToolNavigation } from '../src/app/toolNavigation.js';

function fixture(query = '') {
  const win = new EventTarget();
  win.location = new URL('https://example.test/' + query);
  const entries = [{}];
  let index = 0;
  function replaceState(state, title, url) {
    if (url) win.location = new URL(url, win.location);
    entries[index] = { state, url: win.location.href };
  }
  win.history = {
    get state() { return entries[index].state; },
    replaceState,
    pushState(...args) {
      entries.splice(++index);
      replaceState(...args);
    },
  };
  const views = [];
  const changes = [];
  win.gtag = (...args) => views.push(args);
  win.addEventListener('sxstx:tool-change', (event) => changes.push(event.detail));
  win.scrollY = 0;
  win.limit = 2000;
  win.scrollTo = ({ top }) => {
    win.scrollY = Math.min(top, win.limit);
    win.dispatchEvent(new Event('scroll'));
  };
  win.ResizeObserver = class {
    constructor(fn) { win.resize = fn; }
    observe() {}
    disconnect() { win.resize = null; }
  };
  win.setTimeout = (fn) => { win.timeout = fn; };
  win.clearTimeout = () => {};
  const buttons = ['gift', 'primordial', 'target-time-form', 'fragment', 'world-rally'].map((page) =>
    Object.assign(new EventTarget(), { dataset: { page }, setAttribute() {} }));
  const document = {
    body: {}, querySelectorAll: () => buttons,
    getElementById: () => ({ classList: { toggle() {} } }),
  };
  const rally = [];
  win.localStorage = { setItem(key, value) { win.saved = [key, value]; } };
  const bind = (signal) => bindToolNavigation({
    window: win, document, signal, globalStore: { update() {} },
    renderWorldRallyFromGlobalState: () => rally.push(true),
  });
  const events = new AbortController();
  bind(events.signal);
  return {
    win, entries, views, changes, rally, events, bind,
    click: (page) => buttons.find((button) => button.dataset.page === page).dispatchEvent(new Event('click')),
    go(offset) {
      const entry = entries[index += offset];
      win.location = new URL(entry.url);
      win.dispatchEvent(Object.assign(new Event('popstate'), { state: entry.state }));
    },
  };
}

test('new and repeated taps start at zero with one view and initialization per change', () => {
  const { win, entries, views, changes, click } = fixture();
  assert.equal(win.history.scrollRestoration, 'manual');
  win.scrollTo({ top: 800 });
  click('gift');
  assert.equal(win.scrollY, 0);
  win.scrollTo({ top: 597 });
  click('gift');
  assert.equal(win.scrollY, 0);
  assert.equal(entries.length, 2);
  assert.equal(views.length, 2);
  assert.deepEqual(changes.map(({ tool }) => tool), ['primordial', 'gift']);
});

test('back and forward keep independent positions during delayed rendering until user input', () => {
  const { win, go, click } = fixture();
  win.scrollTo({ top: 800 });
  click('gift');
  win.scrollTo({ top: 357 });
  click('primordial');
  win.scrollTo({ top: 112 });
  go(-1);
  assert.equal(win.scrollY, 357);
  win.limit = 80;
  go(-1);
  assert.equal(win.scrollY, 80);
  win.limit = 1600;
  win.resize();
  assert.equal(win.scrollY, 800);
  win.dispatchEvent(new Event('wheel'));
  assert.equal(win.resize, null);
  win.scrollTo({ top: 711 });
  go(1);
  assert.equal(win.scrollY, 357);
  go(1);
  assert.equal(win.scrollY, 112);
  go(-1);
  go(-1);
  assert.equal(win.scrollY, 711);
});

test('aliases, prefilled missing levels and contribution section survive navigation', () => {
  const { win, click, changes, go } = fixture('?tool=fragment&lang=en#anchor');
  assert.equal(changes[0].tool, 'equipment');
  const detail = { season: 's3', level: 62 };
  win.dispatchEvent(new CustomEvent('sxstx:open-upgrade-reports', { detail }));
  assert.equal(changes.at(-1).upgradeReport, detail);
  assert.equal(win.location.searchParams.get('section'), 'upgrades');
  click('target-time-form');
  assert.equal(changes.length, 2);
  click('gift');
  assert.equal(win.location.searchParams.has('section'), false);
  go(-1);
  assert.equal(win.location.searchParams.get('section'), 'upgrades');
  assert.equal(win.location.hash, '#anchor');
  assert.equal(win.location.searchParams.get('lang'), 'en');
});

test('replacing navigation disposes old history and rally listeners', () => {
  const { events, bind, click, rally, changes, win } = fixture();
  events.abort();
  bind(new AbortController().signal);
  click('world-rally');
  assert.deepEqual(rally, [true]);
  assert.deepEqual(win.saved, ['sxstxCalculatorActivePage', 'world-rally']);
  assert.deepEqual(changes.map(({ tool }) => tool), ['primordial', 'primordial', 'world-rally']);
});
