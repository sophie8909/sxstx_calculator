import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerContext } from '../src/ui/playerContext.js';
import { resolvePlayerContext } from '../src/core/serverWorlds.js';

import {
  runShellBootstrap,
  setDocumentLoading,
} from '../src/app/bootstrap.js';
import {
  CACHE_FALLBACK_EVENT, CACHE_UPDATED_EVENT,
  fetchTextWithCache,
} from '../src/services/dataCache.js';
import {
  clearDataServiceMemoryCache,
  loadSheet,
  validateSheetHeaders,
} from '../src/services/dataService.js';
import { createFeatureLifecycle } from '../src/app/featureLifecycle.js';
import { createApplicationLifecycle } from '../src/app/applicationLifecycle.js';
import { createFeatureStatus } from '../src/ui/featureStatus.js';
import { createToolLoaders } from '../src/ui/featureLoaders.js';
import { bindDataCacheHandlers } from '../src/ui/cacheEvents.js';
import { SHEETS } from '../src/services/sheetRegistry.js';

function createClassList(initial = []) {
  const values = new Set(initial);
  return {
    toggle(name, force) {
      if (force) values.add(name);
      else values.delete(name);
    },
    contains: (name) => values.has(name),
  };
}

function createElement() {
  const attributes = new Map();
  return {
    classList: createClassList(),
    disabled: false,
    inert: false,
    children: [],
    textContent: '',
    dataset: {},
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: (name) => attributes.get(name) ?? null,
    removeAttribute: (name) => attributes.delete(name),
    appendChild(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; },
    addEventListener(name, callback) { this[name] = callback; },
  };
}

function createDocument() {
  const workspace = createElement();
  const body = createElement();
  body.classList = createClassList(['app-loading']);
  const shell = createElement();
  const status = createElement();
  const message = createElement();
  const control = createElement();
  const byId = new Map([
    ['feature-workspace', workspace],
    ['global-data-status', status],
    ['app-loading-message', message],
  ]);
  return {
    workspace,
    body,
    shell,
    status,
    control,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (selector) => (selector === '.app-shell' ? shell : null),
    querySelectorAll: () => [control],
    createElement,
  };
}

function installStorage() {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
  return values;
}

function featureFixture(tool, overrides = {}) {
  const document = createDocument();
  const window = new EventTarget();
  const state = { seasonId: 's2', missingFiles: [] };
  const calls = [];
  const setGlobalDataStatus = (status) => calls.push(status);
  const loaders = createToolLoaders({
    primordial: () => calls.push('primordial'),
    equipment: () => calls.push('equipment'),
    renderGiftCalculator: () => calls.push('gift'),
    initWorldRally: () => calls.push('world-rally'),
    ...overrides,
  });
  const lifecycle = createFeatureLifecycle({
    window, state, globalStore: { getState: () => ({ activeTool: tool }) },
    loaders, setGlobalDataStatus, ...createFeatureStatus(document, setGlobalDataStatus),
    loadAllInputs() {}, clearRemoteDataMemoryCaches: () => calls.push('refresh'),
  });
  return { document, calls, ...lifecycle };
}

function cacheFixture() {
  const window = new EventTarget();
  const document = createDocument();
  document.body.classList.toggle('app-loading', false);
  const calls = [];
  const state = { missingFiles: [] };
  bindDataCacheHandlers({
    window, document, state, signal: new AbortController().signal, containers: { results: {} },
    globalStore: { getState: () => ({ activeTool: 'primordial' }) },
    setGlobalDataStatus: (...args) => calls.push(args),
    triggerRecalculate: () => calls.push('calculate'),
    initGlobalContext: () => assert.fail('unexpected reload'),
  });
  return { window, document, state, calls };
}

test('1. full-screen loader closes when all initial requests succeed', async () => {
  const documentLike = createDocument();
  const result = await runShellBootstrap({
    documentLike,
    mountShell() {},
    restorePreferences() {},
    initializeGlobalContext: async () => {},
  });
  assert.equal(result.ok, true);
  assert.equal(documentLike.body.classList.contains('app-loading'), false);
  assert.equal(documentLike.body.getAttribute('aria-busy'), 'false');
});

test('2. full-screen loader closes when one initial request fails', async () => {
  const documentLike = createDocument();
  const result = await runShellBootstrap({
    documentLike,
    mountShell() {},
    initializeGlobalContext: async () => { throw new Error('failed sheet'); },
  });
  assert.equal(result.ok, false);
  assert.equal(documentLike.body.classList.contains('app-loading'), false);
});

test('3. full-screen loader closes when a request times out', async () => {
  installStorage();
  clearDataServiceMemoryCache();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  await assert.rejects(
    loadSheet('gameSettings', { refresh: true, timeoutMs: 5 }),
    (error) => error.code === 'sheet_timeout' && error.sheet === '遊戲設定' && error.gid === 107367349
  );
  globalThis.fetch = originalFetch;
});

test('4. loading is scoped to the feature workspace without disabling the shell', () => {
  const documentLike = createDocument();
  setDocumentLoading(documentLike, true);
  setDocumentLoading(documentLike, false);
  assert.equal(documentLike.shell.inert, false);
  assert.equal(documentLike.workspace.getAttribute('aria-busy'), 'false');
  assert.equal(documentLike.workspace.classList.contains('is-loading'), false);
  assert.equal(documentLike.control.disabled, false);
});

test('5. a feature failure does not prevent the shell from rendering', async () => {
  const { document, initializeActiveFeature } = featureFixture('gift', {
    renderGiftCalculator() { throw Error('offline'); },
  });
  let feature;
  const app = createApplicationLifecycle({
    document, beforeRestart() {}, mountShell: () => ({}), restorePreferences() {},
    initializeGlobalContext() {}, bindRuntime() {},
    initializeActiveFeature(containers) {
      assert.equal(document.body.classList.contains('app-loading'), false);
      feature = initializeActiveFeature(containers);
    },
  });
  await app.init();
  await feature;
  assert.equal(document.status.children[1].textContent, 'Retry');
  assert.equal(app.isLoading(), false);
});

test('6. cached data renders without waiting for background refresh', async () => {
  const values = installStorage();
  const cacheKey = 'warm-cache-test';
  values.set(`sxstxRemoteDataCache:${cacheKey}`, JSON.stringify({
    version: 'v2',
    updatedAt: new Date().toISOString(),
    signature: 'cached',
    data: 'a,b\n1,2',
  }));
  const originalFetch = globalThis.fetch;
  let resolveRefresh;
  globalThis.fetch = () => new Promise((resolve) => { resolveRefresh = resolve; });
  const result = await Promise.race([
    fetchTextWithCache(cacheKey, 'https://example.test/?gid=1'),
    new Promise((resolve) => setTimeout(() => resolve('blocked'), 25)),
  ]);
  assert.equal(result, 'a,b\n1,2');
  resolveRefresh(new Response('a,b\n1,2', { status: 200, headers: { 'content-type': 'text/csv' } }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  globalThis.fetch = originalFetch;
});

test('7. a cache update does not recursively initialize the app', async () => {
  const { window, calls } = cacheFixture();
  window.dispatchEvent(new CustomEvent(CACHE_UPDATED_EVENT, { detail: { sheet: 'costs' } }));
  assert.deepEqual(calls, [['ready', 'costs refreshed.']]);
});

test('8. duplicate concurrent gid requests are deduplicated', async () => {
  installStorage();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let resolveFetch;
  globalThis.fetch = () => {
    calls += 1;
    return new Promise((resolve) => { resolveFetch = resolve; });
  };
  const first = fetchTextWithCache('dedupe-test', 'https://example.test/?gid=2');
  const second = fetchTextWithCache('dedupe-test', 'https://example.test/?gid=2');
  resolveFetch(new Response('a,b\n1,2', { status: 200, headers: { 'content-type': 'text/csv' } }));
  assert.equal(await first, 'a,b\n1,2');
  assert.equal(await second, 'a,b\n1,2');
  assert.equal(calls, 1);
  globalThis.fetch = originalFetch;
});

test('9. invalid HTML responses are rejected as sheet errors', async () => {
  installStorage();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('<!doctype html><title>Sign in</title>', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    fetchTextWithCache('html-test', 'https://example.test/?gid=3', { refresh: true }),
    (error) => error.code === 'sheet_invalid_content_type'
  );
  globalThis.fetch = originalFetch;
});

test('10. missing headers produce an inline unavailable state', () => {
  assert.throws(
    () => validateSheetHeaders(['season', 'enabled'], SHEETS.rallyRules),
    (error) => error.code === 'sheet_missing_headers' && error.sheet === '世界集結規則'
  );
});

for (const tool of ['world-rally', 'gift']) {
  test('direct ' + tool + ' route only loads its own data', async () => {
    const { calls, initializeActiveFeature } = featureFixture(tool);
    await initializeActiveFeature({});
    assert.deepEqual(calls, [tool, 'ready']);
  });
}

test('13. Retry can recover from an initial failed request', async () => {
  let attempts = 0;
  const saved = { 'gift-current-level': '14' };
  const { document, calls, initializeActiveFeature } = featureFixture('gift', {
    renderGiftCalculator(snapshot) {
      assert.equal(snapshot, saved);
      if (!attempts++) throw Error('offline');
    },
  });
  await initializeActiveFeature({}, saved);
  const button = document.status.children[1];
  assert.equal(button.textContent, 'Retry');
  await button.click();
  assert.equal(attempts, 2);
  assert.deepEqual(calls, ['unavailable', 'refresh', 'ready']);
});

test('14. a stale cache notice does not reactivate the global overlay', () => {
  const { window, document, state, calls } = cacheFixture();
  const fallback = (isCurrent) => window.dispatchEvent(new CustomEvent(CACHE_FALLBACK_EVENT, {
    detail: { sheet: 'costs', isCurrent: () => isCurrent },
  }));
  fallback(false);
  assert.deepEqual(calls, []);
  fallback(true);
  assert.equal(state.cacheFallback, true);
  assert.deepEqual(calls, [['stale', 'costs refresh failed; showing cached data.'], 'calculate']);
  assert.equal(document.body.classList.contains('app-loading'), false);
});

test('15. repeated context initialization hydrates filters and binds player input only once', async () => {
  const servers = [{ server_id: '6000101', server_name: 'Example' }];
  const playerNumber = '600010112345';
  let current = resolvePlayerContext({ source: 'initial-load', playerNumber, serverRows: servers });
  const state = {};
  const window = new EventTarget();
  const input = Object.assign(new EventTarget(), { value: '' });
  const select = Object.assign(new EventTarget(), {
    replaceChildren(...options) { this.options = options; },
    appendChild(option) { this.options.push(option); },
  });
  const document = {
    createElement, getElementById: (id) => ({ 'server-select': select, 'player-code-input': input })[id],
  };
  const notifications = [];
  const writes = [];
  const hydrated = [];
  window.addEventListener('sxstx:global-context-change', (event) => notifications.push(event.detail));
  let reads = 0;
  const context = createPlayerContext({
    document, window, state, fetchServerRows: async () => servers,
    globalStore: { getState() { reads++; return current; }, update(change) { current = change; } },
    readCalculatorData: () => ({}), writeCalculatorData: (snapshot) => writes.push(snapshot),
    initTargetTimeControls: () => hydrated.push(state.serverName),
  });
  await context.initGlobalContext({});
  await context.initGlobalContext({});
  assert.deepEqual(hydrated, ['Example', 'Example']);
  assert.equal(state.playerNumber, playerNumber);
  assert.deepEqual(notifications, []);
  assert.deepEqual(writes, []);
  reads = 0;
  input.value = '600010154321';
  input.dispatchEvent(new Event('input'));
  assert.equal(reads, 1);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].source, 'player-input');
  assert.deepEqual(writes, [{ 'player-code-input': input.value, 'server-select': '6000101' }]);
  context.dispose();
  input.dispatchEvent(new Event('input'));
  assert.equal(reads, 1);
});
