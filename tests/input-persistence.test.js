import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeatureLifecycle } from '../src/app/featureLifecycle.js';
import { createRecalculate } from '../src/ui/resultSync.js';
import { createEquipmentLoader, createProgressionLoader } from '../src/ui/featureLoaders.js';
import { createFragmentControls } from '../src/ui/fragmentControls.js';
import { bindSnapshots } from './snapshot-fixture.js';

function fixture(saved, tool = 'primordial') {
  let storage = JSON.stringify(saved);
  const fields = new Map();
  const field = (id, value = '', type = 'number') => {
    const input = { id, value, type, checked: false, tagName: 'INPUT' };
    fields.set(id, input);
    return input;
  };
  const context = {
    window: new EventTarget(),
    localStorage: { getItem: () => storage, setItem: (_, value) => { storage = value; } },
    document: {
      getElementById(id) {
        const owns = {
          'calculator-page-content': (key) => !/^(gift-|fragment-|equipment-season-)/.test(key),
          'fragment-calculator-panel': (key) => /^(fragment-|equipment-season-)/.test(key),
          'gift-calculator-panel': (key) => key.startsWith('gift-'),
        }[id];
        return owns ? { querySelectorAll: () => [...fields.values()].filter((input) => owns(input.id)) } : fields.get(id);
      },
    },
    globalStore: { getState: () => ({ activeTool: tool }) },
    state: { seasonId: 's2', loadedSeason: 's2', missingFiles: [] },
    flushInputUpdates() {}, isAppLoading: false,
    setFeatureLoading() {}, setGlobalDataStatus() {},
    loadDataForSeason: async () => {}, preprocessCostData() {}, bindTooltipLayers() {},
    renderAll: () => field('character-level'),
    initEquipmentSeasonScore: async () => {}, renderPrimordialRecommendations: async () => {},
    loadMaterialAvgDefaults: async () => {},
    renderMaterialSource: () => field('material-source-store-stone-daily', '0'),
    syncDerivedFields() {},
    initFragmentCalculator: async () => {}, initDungeonFragmentYield: async () => {},
    updateFragmentFeeRates() {}, updateFragmentCalculator() {},
    refreshBedProgressSummary() {}, computeAll: () => ({}), renderResults() {},
    renderFeatureUnavailable: (_tool, error) => { throw error; },
  };
  bindSnapshots(context);
  context.triggerRecalculate = createRecalculate({
    ...context, isLoading: () => context.isAppLoading,
    computeAll: (...args) => context.computeAll(...args),
    renderResults: (...args) => context.renderResults(...args),
  });
  const features = createFeatureLifecycle({
    ...context,
    setGlobalDataStatus: (...args) => context.setGlobalDataStatus(...args),
    loaders: {
      primordial: (request) => createProgressionLoader(context)(request),
      equipment: (request) => createEquipmentLoader(context)(request),
    },
  });
  context.initializeActiveFeature = features.initializeActiveFeature;
  return { context, fields, field, saved: () => JSON.parse(storage) };
}

test('summary invalidates previous results on reload and incomplete seasons', async () => {
  const { context } = fixture({});
  const details = [];
  context.window.addEventListener('sxstx:results', (event) => details.push(event.detail));
  const result = { deficit: { rola: 18 } };
  context.computeAll = () => result;
  await context.initializeActiveFeature({});
  assert.deepEqual(details, [null, result]);
  context.state.missingFiles = ['equipmentUpgradeCosts'];
  context.triggerRecalculate({});
  assert.equal(details.at(-1), null);
  context.state.missingFiles = [];
  context.state.cacheFallback = true;
  context.triggerRecalculate({});
  assert.equal(details.at(-1), null);
});

test('bootstrap calculations cannot overwrite saved inputs before restoration', () => {
  const f = fixture({ 'character-level': '120' });
  f.field('character-level');
  f.context.isAppLoading = true;
  f.context.triggerRecalculate({});
  assert.equal(f.saved()['character-level'], '120');
});

test('saving preserves unmounted fields and uninitialized selects without retaining snapshot language', () => {
  const f = fixture({ 'gift-owned-0': '27', 'equipment-season-weapon': 'sword', 'language-select': 'en' });
  f.fields.set('equipment-season-weapon', { id: 'equipment-season-weapon', tagName: 'SELECT', options: [], value: '' });
  const quantity = f.field('fragment-quantity', '8');
  f.context.saveAllInputs('equipment');
  assert.equal(f.saved()['gift-owned-0'], '27');
  assert.equal(f.saved()['equipment-season-weapon'], 'sword');
  assert.equal(Object.hasOwn(f.saved(), 'language-select'), false);
  quantity.value = '';
  f.context.saveAllInputs('equipment');
  assert.equal(f.saved()['fragment-quantity'], '', 'explicitly clearing a mounted field must still persist');
});

test('refresh restores dynamic materials and inactive tool inputs before the next save', async () => {
  const original = {
    'character-level': '120', 'material-source-store-stone-daily': '7',
    'gift-current-level': '35', 'gift-owned-0': '27', 'fragment-quantity': '8',
  };
  const f = fixture(original);
  f.field('gift-current-level');
  f.field('fragment-quantity', '0');
  await f.context.initializeActiveFeature({}, original);
  assert.equal(f.fields.get('character-level').value, '120');
  assert.equal(f.fields.get('material-source-store-stone-daily').value, '7');
  assert.deepEqual(f.saved(), original);
  // Simulate a second page load using only the persisted snapshot.
  f.context.renderAll();
  await f.context.initializeActiveFeature({}, f.saved());
  assert.deepEqual(f.saved(), original);
});

test('direct equipment route restores quantity and fee settings for calculation', async () => {
  const saved = { 'fragment-quantity': '8', 'fragment-discount-fee': true, 'equipment-season-weapon': 'sword' };
  const f = fixture(saved, 'equipment');
  f.field('fragment-quantity', '0');
  f.field('fragment-discount-fee', '', 'checkbox');
  const weapon = f.field('equipment-season-weapon');
  f.context.initEquipmentSeasonScore = async (snapshot) => { weapon.value = snapshot[weapon.id]; };
  f.context.updateFragmentCalculator = () => {
    assert.equal(f.fields.get('fragment-quantity').value, '8');
    assert.equal(f.fields.get('fragment-discount-fee').checked, true);
  };
  await f.context.initializeActiveFeature({}, saved);
  assert.equal(weapon.value, 'sword');
});

test('dynamic fragment fees restore after options mount and late seasons do not repaint them', async () => {
  const fields = {
    'fragment-kind': { options: [], value: '' },
    'fragment-fee-rate': { value: '' },
    'fragment-discount-fee': { checked: true },
  };
  const context = createFragmentControls({
    document: { getElementById: (id) => fields[id], querySelectorAll: () => [] },
    fetchFragmentRows: async () => [], filterRowsForCurrentAndPreviousFinal: (rows) => rows,
    updateFragmentCalculator() {},
  });
  await context.initFragmentCalculator({ 'fragment-fee-rate': '40' });
  assert.equal(fields['fragment-fee-rate'].value, '40');
  await context.initFragmentCalculator({ 'fragment-fee-rate': '12' }, () => false);
  assert.equal(fields['fragment-fee-rate'].value, '40');
  fields['fragment-discount-fee'].checked = false;
  context.updateFragmentFeeRates();
  assert.equal(fields['fragment-fee-rate'].value, '10');
});

test('late S2 initialization cannot repaint S3 results or status, even on rejection', async () => {
  for (const fail of [false, true]) {
    const { context } = fixture({});
    const pending = Promise.withResolvers();
    const events = [];
    context.loadDataForSeason = (season) => season === 's2' ? pending.promise : true;
    context.renderResults = () => events.push('results');
    context.setGlobalDataStatus = (status) => events.push(status);
    const old = context.initializeActiveFeature({});
    context.state.seasonId = context.state.loadedSeason = 's3';
    await context.initializeActiveFeature({});
    if (fail) pending.reject(Error('old failure'));
    else pending.resolve(true);
    await old;
    assert.deepEqual(events, ['results', 'ready']);
  }
});

test('cost-only retry retains edits made while waiting and does not remount the form', async () => {
  const f = fixture({ 'target-character': '80' });
  const input = f.field('target-character');
  const pending = Promise.withResolvers();
  f.context.state.missingFiles = ['petUpgradeCosts'];
  f.context.loadDataForSeason = async (season, active, retry) => {
    assert.equal(retry, true);
    await pending.promise;
    f.context.state.missingFiles = [];
    return active();
  };
  f.context.renderAll = () => assert.fail('cost retry remounted the form');
  const result = f.context.initializeActiveFeature({}, f.saved(), { retryMissing: true });
  input.value = '100';
  pending.resolve();
  await result;
  assert.equal(f.saved()['target-character'], '100');
});

test('a season mismatch saves edits without computing or publishing stale results', () => {
  const { context, field, saved } = fixture({});
  field('character-level', '88');
  context.state.seasonId = 's3';
  context.computeAll = () => assert.fail('computed from the previous season');
  let published = 0;
  context.window.addEventListener('sxstx:results', () => published++);
  context.triggerRecalculate({});
  assert.equal(saved()['character-level'], '88');
  assert.equal(published, 0);
});
