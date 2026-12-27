import test from 'node:test';
import assert from 'node:assert/strict';
import { createFeatureLifecycle } from '../src/app/featureLifecycle.js';
import { createInputQueue } from '../src/ui/calculatorInputs.js';
import { createSeasonSelector } from '../src/ui/seasonSelector.js';
import { createRecalculate } from '../src/ui/resultSync.js';
import { clearTargetSummary, updateTargetSummary } from '../src/features/progression/targetSummary.js';
import {
  selectSeasonRows, buildResourceDataForSeason, buildMaterialDefaults, buildSeasonScoreData,
} from '../src/features/progression/seasonData.js';
import { t } from '../src/i18n-inline.js';

test('season conversion keeps shared rows intact and respects zero, blank and nonnumeric defaults', () => {
  const rows = [
    Object.freeze({ season: 's2', type: 'DUNGEON', resource: 'sand', avg_defaults: '', rola_cost: '12', power_cost: 'x' }),
    { season: 's3', type: 'dungeon', resource: 'sand', avg_defaults: '8' },
    { season: '', type: 'bond', resource: 'freeze_dried', avg_defaults: '0' },
  ];
  const selected = selectSeasonRows(rows, 's2');
  assert.equal(selected.length, 2);
  assert.equal(rows[0].avg_defaults, '');
  assert.equal(selected[0].avg_defaults, 0);
  assert.equal(selected[1].season, '');
  assert.deepEqual(buildSeasonScoreData(selected), { s2: selected[0], '': selected[1] });
  const defaults = buildMaterialDefaults(buildResourceDataForSeason(selected, 's2'));
  assert.deepEqual(defaults.materialAvgDefaults.dungeon, { sand: 0 });
  assert.deepEqual(defaults.materialRolaCostDefaults.dungeon, { sand: 12 });
  assert.deepEqual(defaults.materialPowerCostDefaults.dungeon, {});
  assert.deepEqual(defaults.materialAvgDefaults.bond, { freeze_dried: 0 });
});

test('target summary updates derived fields and clears all of them on validation failure', () => {
  const stars = ['target-primordial_star', 'primordial-star-current-season', 'primordial-star-total'];
  const fields = Object.fromEntries([...stars, 'target-char-reachable-level'].map((id) => [id, {}]));
  const score = { dataset: { targetScoreFor: 'equipment_helmet' } };
  const reachable = fields['target-char-reachable-level'];
  const document = {
    getElementById: (id) => fields[id],
    querySelectorAll: (selector) => selector.includes('#target-char-reachable-level') ? [score, reachable] : [score],
  };
  updateTargetSummary(document, {
    character: 101, equipment: { equipment_helmet: 105 }, skills: {}, pets: {}, relics: [],
  }, {
    derived: { reachableLevel: 108, primordialStar: 5, primordialStarTotal: 24 },
  }, {
    seasonId: 's2', cumulativeCostData: { character: [{}] },
    seasonScore: { s2: { season_level: 100, character_level_score: 1, equipment_level_score: 3 } },
  });
  assert.equal(score.textContent, t('target_individual_score', { score: 15 }));
  assert.equal(reachable.textContent, t('reachable_label', { value: 108 }));
  assert.deepEqual(stars.map((id) => fields[id].value), [5, 5, 24]);
  clearTargetSummary(document);
  assert.equal(score.textContent, '--');
  assert.equal(reachable.textContent, '--');
  assert.deepEqual(stars.map((id) => fields[id].value), ['', '', '']);
});

test('season change commits pending edits before switching, clears results and ignores superseded presets', async () => {
  const window = new EventTarget();
  const state = { seasonId: 's2', loadedSeason: 's2', missingFiles: [], cacheFallback: true };
  const events = [];
  const globalStore = {
    update: ({ seasonId }) => events.push(seasonId),
    getState: () => ({ activeTool: 'primordial' }),
  };
  const queue = createInputQueue();
  const containers = { results: { replaceChildren: () => events.push('clear') } };
  window.addEventListener('sxstx:results', (event) => events.push(event.detail));
  const calculate = createRecalculate({
    window, state, isLoading: () => false,
    refreshBedProgressSummary: () => events.push('bed'),
    computeAll: () => state.loadedSeason,
    renderResults: (_, result) => events.push('render ' + result),
    saveAllInputs: () => events.push('save ' + state.seasonId),
  });
  const pending = Promise.withResolvers();
  const readCalculatorData = () => ({ quantity: '9' });
  const features = createFeatureLifecycle({
    window, state, globalStore, readCalculatorData, loadAllInputs() {}, setFeatureLoading() {},
    setGlobalDataStatus: (status) => events.push(status),
    initTargetTimeControls: async () => { if (state.seasonId === 's3') await pending.promise; },
    updateTargetTimeFormDefaults: () => events.push('defaults'),
    loaders: { primordial() { state.loadedSeason = state.seasonId; calculate(containers); } },
  });
  const select = { addEventListener(name, handler) { this[name] = handler; } };
  const restore = createSeasonSelector({
    document: { getElementById: (id) => id === 'season-select' ? select : null },
    signal: new AbortController().signal, state, globalStore,
    seasonOptions: [{ id: 's2' }, { id: 's3' }, { id: 's4' }],
    loadSeasonOptions() {}, fillSeasonSelect() {}, readCalculatorData,
    writeCalculatorData: (snapshot) => events.push(snapshot),
    flushInputUpdates: queue.flushInputUpdates, handleSeasonChange: features.handleSeasonChange,
  });
  await restore(containers, { 'season-select': 's2' });
  queue.queueInputUpdate('primordial', () => calculate(containers));
  select.value = 's3';
  const old = select.change();
  assert.deepEqual(events, [
    'bed', 'render s2', null, 'save s2', 's3', { quantity: '9', 'season-select': 's3' }, 'clear', null, 'loading',
  ]);
  assert.equal(state.cacheFallback, false);
  events.length = 0;
  select.value = 's4';
  await select.change();
  pending.resolve();
  await old;
  assert.deepEqual(events, [
    's4', { quantity: '9', 'season-select': 's4' }, 'clear', null, 'loading', null,
    'bed', 'render s4', 's4', 'save s4', 'ready', 'defaults',
  ]);
});

test('switching tools invalidates recommendations and late feature completion even in the same season', async () => {
  let tool = 'primordial';
  const window = new EventTarget();
  const events = [];
  const pending = Promise.withResolvers();
  const features = createFeatureLifecycle({
    window, state: { seasonId: 's2', missingFiles: [] },
    globalStore: { getState: () => ({ activeTool: tool }) },
    loadAllInputs() {}, setFeatureLoading: (name) => events.push(name),
    setGlobalDataStatus: (status) => events.push(status),
    loaders: { primordial: () => pending.promise, gift() {} },
  });
  window.addEventListener('sxstx:results', (event) => events.push(event.detail));
  const old = features.initializeActiveFeature({});
  const current = features.captureCurrent();
  assert.equal(current(), true);
  tool = 'gift';
  await features.initializeActiveFeature({});
  assert.equal(current(), false);
  pending.reject(Error('obsolete'));
  await old;
  assert.deepEqual(events, [null, 'primordial', null, 'gift', 'ready']);
});
