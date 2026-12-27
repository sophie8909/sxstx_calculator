import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAllInputs, saveAllInputs, STORAGE_KEY } from '../src/features/progression/legacyAdapter.js';
import { clearCalculatorData, hasStorageFailures, readCalculatorData, watchStorageFailures,
  loadGlobalContext } from '../src/services/storageService.js';

function mount(t, raw) {
  const previous = { localStorage: globalThis.localStorage, document: globalThis.document };
  const values = new Map([[STORAGE_KEY, raw]]);
  globalThis.localStorage = {
    getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const fields = new Map();
  function panel(id, ids) {
    const children = ids.map((name) => {
      const field = { id: name, value: 'untouched', tagName: 'INPUT', type: 'text' };
      fields.set(name, field);
      return field;
    });
    fields.set(id, { querySelectorAll: () => children });
  }
  panel('calculator-page-content', ['role-current', 'target-time-custom']);
  panel('fragment-calculator-panel', ['fragment-quantity']);
  panel('gift-calculator-panel', ['gift-current-level']);
  panel('target-time-form-panel', ['relay-server-number', 'relay-server-name-manual', 'upgrade-report-season']);
  panel('local-record-controls', ['local-record-name']);
  panel('settings', ['season-select', 'player-code-input', 'server-select', 'language-select', 'theme-select', 'job-select']);
  globalThis.document = { getElementById: (id) => fields.get(id) };
  const warnings = [];
  watchStorageFailures((failed) => warnings.push(failed));
  t.after(() => {
    clearCalculatorData();
    watchStorageFailures(() => {});
    Object.assign(globalThis, previous);
  });
  return { values, get: (id) => fields.get(id), warnings };
}

test('legacy mixed snapshots restore only the requested panel and never write report drafts', (t) => {
  const excluded = ['relay-server-number', 'relay-server-name-manual', 'upgrade-report-season',
    'local-record-name', 'language-select', 'theme-select'];
  const old = {
    'role-current': '33', 'gift-current-level': '9', 'fragment-quantity': '0', 'job-select': 'sage',
    'season-select': 's4', 'player-code-input': '600000000001', 'server-select': '6000000',
    'target-time-custom': '2026-01-01T09:00', 'unknown-legacy': 'keep',
    ...Object.fromEntries(excluded.map((key) => [key, 'obsolete'])),
  };
  const { get, values } = mount(t, JSON.stringify(old));
  loadAllInputs();
  assert.equal(get('role-current').value, '33');
  assert.equal(get('gift-current-level').value, 'untouched');
  get('role-current').value = '';
  saveAllInputs();
  loadAllInputs([], 'equipment');
  assert.equal(get('fragment-quantity').value, '0');
  assert.equal(get('job-select').value, 'sage');
  get('fragment-quantity').value = '8';
  saveAllInputs('equipment');
  loadAllInputs([], 'gift');
  assert.equal(get('gift-current-level').value, '9');
  get('gift-current-level').value = '15';
  saveAllInputs('gift');
  const saved = JSON.parse(values.get(STORAGE_KEY));
  for (const id of excluded) {
    assert.equal(get(id).value, 'untouched');
    assert.ok(!Object.hasOwn(saved, id));
    delete old[id];
  }
  assert.deepEqual(saved, { ...old, 'role-current': '', 'fragment-quantity': '8', 'gift-current-level': '15' });
  const context = loadGlobalContext();
  assert.equal(context.playerNumber, old['player-code-input']);
  assert.equal(context.seasonId, 's4');
  assert.equal(context.serverId, old['server-select']);
});

for (const raw of ['{broken', '[]', 'null', '42', '']) {
  test('invalid snapshot stays intact during autosave: ' + JSON.stringify(raw), (t) => {
    const { get, values, warnings } = mount(t, raw);
    loadAllInputs();
    get('role-current').value = '18';
    assert.equal(saveAllInputs(), false);
    assert.equal(readCalculatorData()['role-current'], '18');
    assert.equal(values.get(STORAGE_KEY), raw);
    assert.equal(warnings.at(-1), true);
  });
}

test('quota failure preserves the old record, keeps edits live and retries on the next save', (t) => {
  const raw = '{"gift-current-level":"9","role-current":"33"}';
  const { get, values, warnings } = mount(t, raw);
  loadAllInputs();
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  get('role-current').value = '40';
  assert.equal(saveAllInputs(), false);
  assert.equal(hasStorageFailures(), true);
  assert.equal(values.get(STORAGE_KEY), raw);
  get('role-current').value = '';
  loadAllInputs();
  assert.equal(get('role-current').value, '40');
  localStorage.setItem = write;
  loadAllInputs([], 'gift');
  assert.equal(saveAllInputs('gift'), true);
  assert.equal(warnings.at(-1), false);
  assert.deepEqual(JSON.parse(values.get(STORAGE_KEY)), { 'role-current': '40', 'gift-current-level': '9' });
});

test('global context write failure leaves prior server and independent record keys intact', async (t) => {
  const { values } = mount(t, '{"role-current":"33"}');
  const isolated = await import('../src/services/storageService.js?context');
  const key = 'sxstxGlobalContext';
  const other = STORAGE_KEY + ':another';
  values.set(other, '{"gift-current-level":"70"}');
  const original = '{"seasonId":"s2","serverId":"6000101"}';
  values.set(key, original);
  const context = isolated.loadGlobalContext();
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  assert.equal(isolated.saveGlobalContext({ ...context, seasonId: 's3' }), false);
  assert.equal(values.get(key), original);
  assert.equal(isolated.readSavedSeason(), 's3');
  assert.equal(isolated.hasStorageFailures(), true);
  localStorage.setItem = write;
  assert.equal(isolated.saveGlobalContext(isolated.loadGlobalContext()), true);
  assert.equal(isolated.hasStorageFailures(), false);
  assert.equal(JSON.parse(values.get(key)).seasonId, 's3');
  assert.equal(JSON.parse(values.get(key)).serverId, '6000101');
  assert.equal(values.get(other), '{"gift-current-level":"70"}');
});

test('blocked storage cannot erase an unread record or stop calculations', async (t) => {
  const { values } = mount(t, '{"role-current":"33"}');
  localStorage.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
  const isolated = await import('../src/services/storageService.js?blocked');
  assert.doesNotThrow(() => isolated.loadGlobalContext());
  assert.equal(isolated.saveGlobalContext({ seasonId: 's3' }), false);
  loadAllInputs();
  assert.equal(saveAllInputs(), false);
  assert.equal(values.get(STORAGE_KEY), '{"role-current":"33"}');
});
