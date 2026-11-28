import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  clearDataServiceMemoryCache,
  loadReportedUpgradeRows,
  loadSheet,
  loadUpgradeCostTablesForSeason,
  normalizeHeader,
  parseCsvRows,
  validateSheetHeaders,
} from '../src/services/dataService.js';
import { SHEETS } from '../src/services/sheetRegistry.js';
import { fetchAndParseCsv } from '../src/features/progression/legacyAdapter.js';
import { buildCumulativeCostData } from '../src/core/upgradeCost.js';

test('CSV parsing supports BOM, quoted commas, escaped quotes, CRLF, LF, blanks, and empty cells', () => {
  const rows = parseCsvRows('\uFEFFa,b,c\r\n1,"two, too","a ""quote"""\n\n2,,3\r\n');
  assert.deepEqual(rows, [
    ['\uFEFFa', 'b', 'c'],
    ['1', 'two, too', 'a "quote"'],
    ['2', '', '3'],
  ]);
  assert.equal(normalizeHeader(rows[0][0]), 'a');
});

test('required headers accept configured legacy aliases and reject missing columns', () => {
  assert.deepEqual(
    validateSheetHeaders(['伺服器編號', '伺服器名稱', 'server_short', 'realm_id', 'merge_2', 'merge_4', 'merge_8', 'merge_16', 'current_state'], SHEETS.servers),
    ['伺服器編號', '伺服器名稱', 'server_short', 'realm_id', 'merge_2', 'merge_4', 'merge_8', 'merge_16', 'current_state']
  );
  assert.throws(
    () => validateSheetHeaders(['season'], SHEETS.rallyRules),
    /missing required headers/
  );
});

test('production data service has no bundled or mock fallback paths', async () => {
  const [service, model, vite, packageJson] = await Promise.all([
    readFile(new URL('../src/services/dataService.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/model.js', import.meta.url), 'utf8'),
    readFile(new URL('../vite.config.js', import.meta.url), 'utf8'),
    readFile(new URL('../package.json', import.meta.url), 'utf8'),
  ]);
  const source = `${service}\n${model}\n${vite}\n${packageJson}`;
  for (const forbidden of [
    'upgrade-costs.json',
    'GENERATED_DATA_PATH',
    'MOCK_GAME_DATA',
    'TIME_PRESETS_FALLBACK',
    'build:data',
    'copy-generated-data',
  ]) {
    assert.doesNotMatch(source, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('legacy CSV loading skips preamble and preserves quoted fields and numeric blanks', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = undefined;
  globalThis.fetch = async () => new Response(
    'Published data\r\nlevel,season,note,cost_exp\r\n1,s2,"comma, value",\r\n2,s2,"line one\nline ""two""","1,234"\r\n',
    { headers: { 'content-type': 'text/csv' } }
  );
  try {
    assert.deepEqual(await fetchAndParseCsv('https://example.test/legacy.csv'), [
      { level: 1, season: 's2', note: 'comma, value', cost_exp: 0 },
      { level: 2, season: 's2', note: 'line one\nline "two"', cost_exp: 1234 },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalStorage;
  }
});

test('sheet loading shares concurrent requests and returns warm cached data', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  clearDataServiceMemoryCache();
  let calls = 0;
  let resolveFetch;
  globalThis.fetch = () => {
    calls += 1;
    return new Promise((resolve) => { resolveFetch = resolve; });
  };
  try {
    const first = loadSheet('gameSettings', { refresh: true });
    const second = loadSheet('gameSettings');
    assert.equal(first, second);
    resolveFetch(new Response('key,value,season,type,description\nspeed,12,s2,number,"a, b"', {
      headers: { 'content-type': 'text/csv' },
    }));
    assert.deepEqual(await first, [{ key: 'speed', value: 12, season: 's2', type: 'number', description: 'a, b' }]);
    assert.equal(calls, 1);
    clearDataServiceMemoryCache();
    globalThis.fetch = async () => new Response('key,value,season,type,description\nspeed,12,s2,number,"a, b"', { headers: { 'content-type': 'text/csv' } });
    const warm = await Promise.race([
      loadSheet('gameSettings'),
      new Promise((resolve) => setTimeout(() => resolve('blocked'), 25)),
    ]);
    assert.deepEqual(warm, [{ key: 'speed', value: 12, season: 's2', type: 'number', description: 'a, b' }]);
  } finally {
    clearDataServiceMemoryCache();
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalStorage;
  }
});

test('player values fill only missing Google costs and are used in the calculator', async (t) => {
  clearDataServiceMemoryCache();
  t.after(() => clearDataServiceMemoryCache());
  const sheetRows = {
    [SHEETS.characterUpgradeCosts.gid]: 'level,cost_exp,season\n1,80,s6\n2,0,s6\n4,140,s6',
    [SHEETS.equipmentUpgradeCosts.gid]: 'level,cost_stone_ore,cost_rola,season\n1,40,,s6',
    [SHEETS.skillUpgradeCosts.gid]: 'level,cost_essence,season',
    [SHEETS.relicUpgradeCosts.gid]: 'level,cost_sand,cost_blue_sand,cost_purple_sand,cost_rola,season\n1,,50,10,,s6\n2,600,99,13,300,s6',
    [SHEETS.petUpgradeCosts.gid]: 'level,cost_exp,cost_freeze_dried,season',
  };
  const entries = {
    character: [{ level: 1, cost_exp: 99 }, { level: 2, cost_exp: 90 }, { level: 3, cost_exp: 120 }],
    equipment: [{ level: 1, cost_stone_ore: 45, cost_rola: 25 }],
    relic: [{ level: 0, cost_sand: 125 }, { level: 1, cost_sand: 999, cost_rola: 250 }, { level: 2, cost_sand: 998 }],
  };
  let reportRequests = 0;
  let reportsAvailable = true;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/api/sxstx/upgrade-reports?season=s6') {
      reportRequests += 1;
      return reportsAvailable ? Response.json({ entries }) : new Response(null, { status: 503 });
    }
    return new Response(sheetRows[new URL(url).searchParams.get('gid')]);
  });

  const tables = await loadUpgradeCostTablesForSeason('s6');
  assert.equal(reportRequests, 1);
  assert.deepEqual(tables.characterUpgradeCosts.map(({ level, cost_exp }) => [level, cost_exp]), [[1, 80], [2, 90], [3, 120], [4, 140]]);
  assert.equal(buildCumulativeCostData(tables).character.at(-1).cost_exp, 430);
  assert.equal(tables.relicUpgradeCosts.find((row) => row.level === 0).cost_sand, 125);

  const equipment = await loadReportedUpgradeRows('equipment', 's6');
  assert.equal(equipment.rows[0].cost_stone_ore, 40);
  assert.equal(equipment.rows[0].cost_rola, 25);
  assert.deepEqual([...equipment.reportedFields.get(equipment.rows[0])], ['cost_rola']);
  const relics = await loadReportedUpgradeRows('relic', 's6');
  assert.deepEqual(relics.rows.map(({ cost_sand }) => cost_sand), [125, 250, 600]);
  assert.deepEqual([...relics.reportedFields.get(relics.rows[1])], ['cost_rola']);

  reportsAvailable = false;
  const fallback = await loadReportedUpgradeRows('character', 's6', { refreshReports: true });
  assert.deepEqual(fallback.rows.map(({ cost_exp }) => cost_exp), [80, 0, 140]);
  assert.equal(fallback.reportedFields.size, 0);
});
