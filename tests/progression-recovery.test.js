import test from 'node:test';
import assert from 'node:assert/strict';
import { clearGiftRows, renderGiftCalculator, updateGiftCalculatorResult } from '../src/features/gift/calculator.js';
import { bindToolNavigation } from '../src/app/toolNavigation.js';
import { createSeasonSelector } from '../src/ui/seasonSelector.js';
import { loadSeasonOptions, seasonOptions } from '../src/services/seasons.js';
import { loadSheet, loadSheetRows } from '../src/services/dataService.js';
import * as adapter from '../src/features/progression/legacyAdapter.js';
import { SHEETS } from '../src/services/sheetRegistry.js';
import { clearPendingDataCacheRefreshes } from '../src/services/dataCache.js';
import { getCostDelta, findMissingUpgradeLevel } from '../src/core/upgradeCost.js';
import { calculateUpgradeResults, expCalculation } from '../src/core/calculator.js';
import { normalizeTargetValues } from '../src/core/targetLayouts.js';
import { TARGET_LEVEL_LIMIT } from '../src/core/targetLevels.js';

function mockSheets(t, intercept) {
  const previous = globalThis.localStorage;
  delete globalThis.localStorage;
  adapter.clearRemoteDataMemoryCaches();
  const original = { ...adapter.state };
  t.after(() => {
    globalThis.localStorage = previous;
    Object.assign(adapter.state, original);
    adapter.clearRemoteDataMemoryCaches();
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.startsWith('/api/')) return Response.json({ entries: {} });
    const gid = Number(new URL(url).searchParams.get('gid'));
    const [key, sheet] = Object.entries(SHEETS).find(([, entry]) => entry.gid === gid);
    calls.push(key);
    const response = await intercept(key);
    if (response) return response;
    const rows = {
      gameSettings: ['speedup_hours_per_use,2', 'next_season_exp_hoard_hours,8', 'relic_count,20',
        'stamina_big_mine_rate,0.2', 'bond_freeze_dried_daily,1'],
      resources: ['stone,s2,dungeon', 'sand,s3,dungeon'],
      seasonScore: ['s2', 's3'],
    };
    return new Response([sheet.requiredHeaders.join(','), ...(rows[key] || ['s2', 's3'].map((season) =>
      sheet.requiredHeaders.map((name) => name === 'season' ? season : 1).join(',')))].join('\n'));
  });
  return calls;
}

test('cold catalog, progression and equipment share sheets and start independent requests together', async (t) => {
  const original = [...seasonOptions];
  t.after(() => seasonOptions.splice(0, seasonOptions.length, ...original));
  const settings = Promise.withResolvers();
  const calls = mockSheets(t, (key) => {
    if (key === 'gameSettings') return settings.promise;
    if (key === 'seasonScore') return new Response('title\nseason,equipment_c,star_basis,extra\nS2,"1,234",,"a, b"\ns3,5,8,');
    if (key === 'resources') return new Response('resource,season,type,avg_defaults,note\nstone,,dungeon,,"one\ntwo"\nsand,s3,dungeon,9,');
    if (key === 'dungeons') return new Response('賽季,副本,碎片,碎片\ns2,A,001,002');
  });
  adapter.state.seasonId = 's2';
  await loadSeasonOptions();
  const progression = adapter.loadDataForSeason('s2');
  for (const key of ['gameSettings', 'resources', 'petUpgradeCosts']) assert.ok(calls.includes(key));
  settings.resolve();
  assert.equal(await progression, true);
  const [equipment, fragments, power] = await Promise.all([
    loadSheetRows('seasonScore'), loadSheetRows('dungeons'), loadSheetRows('dungeons'),
  ]);
  fragments.shift();
  assert.deepEqual(power[0], ['賽季', '副本', '碎片', '碎片']);
  assert.equal(power[1][2], '001');
  assert.equal(equipment[1][1], '1,234');
  assert.equal(adapter.state.seasonScore.s2.equipment_c, 1234);
  assert.equal(adapter.state.seasonScore.s2.star_basis, 0);
  assert.equal(adapter.state.seasonScore.s2.extra, 'a, b');
  assert.equal((await loadSheet('seasonScore'))[0].star_basis, '');
  assert.equal(adapter.state.resource.dungeon.stone.note, 'one\ntwo');
  assert.equal(adapter.state.resource.dungeon.stone.avg_defaults, 0);
  assert.equal(adapter.state.resource.dungeon.sand, undefined);
  assert.equal(calls.length, new Set(calls).size);
});

for (const fail of [false, true]) {
  test('late S2 ' + (fail ? 'failure' : 'success') + ' leaves S3 data, settings and warnings intact', async (t) => {
    const pending = Promise.withResolvers();
    const entered = Promise.withResolvers();
    let first = true;
    mockSheets(t, (key) => {
      if (key !== 'gameSettings' || !first) return;
      first = false;
      entered.resolve();
      return pending.promise;
    });
    adapter.state.seasonId = 's2';
    const old = adapter.loadDataForSeason('s2');
    await entered.promise;
    adapter.state.seasonId = 's3';
    adapter.clearRemoteDataMemoryCaches();
    clearPendingDataCacheRefreshes();
    assert.equal(await adapter.loadDataForSeason('s3'), true);
    const snapshot = structuredClone(adapter.state);
    pending.resolve(fail ? new Response(null, { status: 503 }) : new Response(
      'key,value,season,type,description\nspeedup_hours_per_use,99\nnext_season_exp_hoard_hours,9\nrelic_count,20\nstamina_big_mine_rate,1\nbond_freeze_dried_daily,3'));
    assert.equal(await old, false);
    assert.deepEqual(adapter.state, snapshot);
    assert.equal(adapter.SPEEDUP_HOURS_PER_USE, 2);
    assert.equal(adapter.state.resource.dungeon.sand.season, 's3');
    assert.equal(adapter.state.gameData.characterUpgradeCosts[0].season, 's3');
    assert.deepEqual(adapter.state.missingFiles, []);
  });
}

test('a failed equipment sheet leaves independent costs usable and retry requests only that sheet', async (t) => {
  let down = true;
  const calls = mockSheets(t, (key) => down && key === 'equipmentUpgradeCosts' && new Response(null, { status: 503 }));
  adapter.state.seasonId = 's3';
  await adapter.loadDataForSeason('s3');
  assert.deepEqual(adapter.state.missingFiles, ['equipmentUpgradeCosts']);
  assert.equal(Object.keys(adapter.state.gameData).length, 4);
  adapter.preprocessCostData();
  const input = {
    targets: { equipment: { equipment_helmet: 2 }, skills: { skill_combat1: 2 }, relics: [2] },
    categoryCurrentLevels: { equipment_helmet: 1, skill_combat1: 1 },
    relicDistribution: [{ level: 1, count: 1 }], bedProgress: { currentLevel: 1 }, primordial: {},
    ownedMaterials: {}, speedupState: {},
  };
  const result = calculateUpgradeResults(input, { ...adapter.state, materials: adapter.materials,
    categories: adapter.categories, relicCountRequired: 1, messages: {} });
  assert.equal(result.required.essence, 1);
  assert.equal(result.required.rola, undefined);
  assert.equal(result.deficit.stoneOre, undefined);
  assert.ok(result.materialErrors.rola && result.materialErrors.stoneOre);
  calls.length = 0;
  down = false;
  await adapter.loadDataForSeason('s3', () => true, true);
  assert.deepEqual(calls, ['equipmentUpgradeCosts']);
  assert.deepEqual(adapter.state.missingFiles, []);
  assert.equal(Object.keys(adapter.state.gameData).length, 5);
});

test('invalid targets cannot enter score, cost, ETA or missing-level calculations', () => {
  for (const value of [500000, -1, 1.5, Infinity, NaN, '1e5', '8abc', ' ', '9'.repeat(800)]) {
    assert.throws(() => normalizeTargetValues({ 'target-pet_resonance': value }), RangeError);
    assert.throws(() => getCostDelta([], 1, value), RangeError);
    assert.throws(() => findMissingUpgradeLevel([], 1, value), RangeError);
    assert.ok(calculateUpgradeResults({ targets: { relics: [value] } }, {}).error);
    assert.ok(Number.isNaN(expCalculation({ cumulativeCostData: { character: [{}] },
      currentLevel: 1, targetLevel: value }).levelupTs));
  }
  assert.equal(normalizeTargetValues({ 'target-character': '0' }).character, 0);
  assert.equal(normalizeTargetValues({ 'target-character': '' }).character, null);
  assert.deepEqual(getCostDelta([{ level: 1, __costAvailability: { cost_sand: true } }], 1,
    TARGET_LEVEL_LIMIT, { expectedMaterials: ['sand'] }).missingMaterials.sand,
  [{ from: 2, to: TARGET_LEVEL_LIMIT - 1 }]);
});

test('cold season failure keeps navigation live and repeated retries bind the selector once', async () => {
  const fields = new Map();
  const listeners = {};
  const make = () => ({
    classList: { toggle() {}, contains() { return false; } }, dataset: {}, setAttribute() {},
    addEventListener(name, fn) { (listeners[this.id + name] ??= []).push(fn); },
    after(node) { fields.set(node.id, node); }, remove() { fields.delete(this.id); },
    replaceChildren(...nodes) { this.children = nodes; }, getBoundingClientRect: () => ({ top: 0 }),
  });
  for (const id of ['season-select', 'calculator-page-content', 'fragment-calculator-panel',
    'gift-calculator-panel', 'world-rally-panel', 'target-time-form-panel']) fields.set(id, { ...make(), id });
  const nav = { ...make(), id: 'nav', dataset: { page: 'world-rally' } };
  let tool;
  let attempts = 0;
  let restored = 0;
  const context = {
    state: {}, document: { getElementById: (id) => fields.get(id), createElement: make, querySelectorAll: () => [nav] },
    window: { ...make(), location: new URL('https://example.test/'), history: { replaceState() {}, pushState() {} },
      dispatchEvent() {}, scrollTo() {}, scrollY: 0 },
    signal: new AbortController().signal,
    globalStore: { update(change) { if (change.activeTool) tool = change.activeTool; } },
    readCalculatorData: () => ({}), renderWorldRallyFromGlobalState() {}, flushInputUpdates() {},
    async loadSeasonOptions() { if (++attempts < 3) throw Error('offline'); },
    seasonOptions: [{ id: 's3' }], fillSeasonSelect() {}, initGlobalContext() {},
    initializeActiveFeature() { restored++; },
  };
  bindToolNavigation(context);
  const restoreSeasonOptions = createSeasonSelector(context);
  await restoreSeasonOptions({}, {});
  listeners.navclick[0]();
  assert.equal(tool, 'world-rally');
  assert.equal(fields.get('season-select').disabled, true);
  for (let i = 0; i < 2; i++) await listeners.undefinedclick[i]();
  assert.equal(restored, 1);
  assert.equal(fields.has('season-load-error'), false);
  assert.equal(fields.get('season-select').disabled, false);
  assert.equal(listeners['season-selectchange'].length, 1);
  assert.equal(listeners.navclick.length, 1);
});

test('a delayed S2 resource failure after cost loading cannot add a warning to S3', async (t) => {
  const pending = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let first = true;
  mockSheets(t, (key) => {
    if (key === 'resources' && first) {
      first = false;
      entered.resolve();
      return pending.promise;
    }
  });
  adapter.state.seasonId = 's2';
  const old = adapter.loadDataForSeason('s2');
  await entered.promise;
  adapter.state.seasonId = 's3';
  adapter.clearRemoteDataMemoryCaches();
  clearPendingDataCacheRefreshes();
  await adapter.loadDataForSeason('s3');
  pending.resolve(new Response(null, { status: 503 }));
  assert.equal(await old, false);
  assert.equal(adapter.state.loadedSeason, 's3');
  assert.deepEqual(adapter.state.missingFiles, []);
  assert.equal(adapter.state.resource.dungeon.sand.season, 's3');
  assert.deepEqual(Object.keys(adapter.state.seasonScore), ['s3']);
});

test('gift snapshots restore dynamic budgets and update shared summary variants and purchase rows', async (t) => {
  const originalDocument = globalThis.document;
  const seasons = [...seasonOptions];
  t.after(() => {
    globalThis.document = originalDocument;
    seasonOptions.splice(0, seasonOptions.length, ...seasons);
    clearGiftRows();
  });
  const fields = Object.fromEntries([
    'gift-current-level', 'gift-target-level', 'gift-recipient-type', 'gift-category', 'gift-current-favor',
    'gift-kingdom-coins', 'gift-owned-gifts', 'gift-calculator-result', 'gift-purchase-table',
    'gift-comparison-table', 'gift-coins-s2', 'gift-owned-0',
  ].map((id) => [id, { id, value: '', options: [] }]));
  globalThis.document = { getElementById: (id) => fields[id] };
  const calls = mockSheets(t, (key) => {
    if (key === 'seasonScore') return new Response('season,國度名稱\ns2,Example');
    if (key === 'gifts') return new Response('level,所需好感,禮物品質,好感,價格,Example\n1,150,Blue,100,30,日用品');
    throw Error('Unexpected sheet ' + key);
  });
  await renderGiftCalculator({ 'gift-coins-s2': '30', 'gift-owned-0': '1' });
  assert.deepEqual(calls.sort(), ['gifts', 'seasonScore']);
  const summary = fields['gift-calculator-result'];
  assert.equal(summary.innerHTML.match(/summary-metric--success/g)?.length, 2);
  assert.match(summary.innerHTML, /summary-metric--overflow/);
  assert.match(fields['gift-purchase-table'].innerHTML, /Example/);
  fields['gift-coins-s2'].value = '0';
  updateGiftCalculatorResult();
  assert.match(summary.innerHTML, /summary-metric--shortage/);
  assert.match(summary.innerHTML, /summary-metric--unavailable/);
  assert.doesNotMatch(fields['gift-purchase-table'].innerHTML, /Example/);
});
