import assert from 'node:assert/strict';
import test from 'node:test';
import { clearDataServiceMemoryCache, getGoogleSheetCsvUrl, loadServers, loadSheet, loadSheetRows } from '../src/services/dataService.js';
import { CACHE_UPDATED_EVENT } from '../src/services/dataCache.js';
import { SHEETS } from '../src/services/sheetRegistry.js';

function fixture(t, key, responses) {
  const previous = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (name) => values.get(name), removeItem: (name) => values.delete(name),
    setItem: (name, value) => values.set(name, value),
  };
  clearDataServiceMemoryCache();
  t.after(() => {
    clearDataServiceMemoryCache();
    globalThis.localStorage = previous;
  });
  const gid = SHEETS[key].gid;
  const url = getGoogleSheetCsvUrl(gid);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    calls.push(input);
    const response = responses.shift();
    if (!response) throw Error('offline');
    return new Response(response);
  });
  const prefix = 'sxstxRemoteDataCache:';
  return { values, calls, url, canonical: prefix + 'google-sheet:' + gid, legacy: prefix + 'csv:' + url };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

test('old URL cache survives offline and malformed refreshes, then updates both views', async (t) => {
  const { values, calls, url, canonical, legacy } = fixture(t, 'seasonScore', [
    null, 'season,score\ntotal,4', 'season,score\ns2,19',
  ]);
  const old = JSON.stringify({ version: 'v1', data: 'season,score\ns2,15' });
  values.set(legacy, old);
  values.set(canonical, JSON.stringify({ version: 'v2', data: 'wrong\nheaders' }));
  for (let i = 0; i < 3; i++) {
    assert.equal((await loadSheet('seasonScore'))[0].score, 15);
    await settled();
    assert.equal(values.get(legacy), old);
  }
  assert.equal((await loadSheetRows('seasonScore'))[1][1], '19');
  assert.equal((await loadSheet('seasonScore'))[0].score, 19);
  assert.equal(JSON.parse(values.get(canonical)).data, 'season,score\ns2,19');
  assert.deepEqual(calls, [url, url, url]);
});

test('failed resource validation is retryable and memory expires without a manual reset', async (t) => {
  const { values, calls, canonical } = fixture(t, 'resources', [
    'season,resource\ns1,exp', 'resource,type,season,x\nexp,bond,,4', 'resource,type,season,x\nexp,bond,,8',
  ]);
  await assert.rejects(loadSheet('resources'), { code: 'sheet_missing_headers' });
  assert.ok(!values.has(canonical));
  const rows = await loadSheet('resources');
  assert.equal(rows[0].x, 4);
  assert.equal(rows[0].season, '');
  const later = Date.now() + 120000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await loadSheet('resources'))[0].x, 4);
  await settled();
  assert.equal((await loadSheet('resources'))[0].x, 8);
  assert.equal(calls.length, 3);
});

test('server merge and time presets share the submission request and retain original date text', async (t) => {
  const { calls, url } = fixture(t, 'serverSubmissions', [
    SHEETS.servers.requiredHeaders.join(',') + '\n6000101,First,0101,01,,,,,single',
    '時間戳記,server_name,伺服器編號,description,time,extra\n2026-02-01,Second,6000102,Start,2026/02/01,0001',
  ]);
  const [servers, presets] = await Promise.all([loadServers(), loadSheetRows('serverSubmissions')]);
  assert.equal(calls.filter((request) => request === url).length, 1);
  assert.deepEqual(presets[1].slice(-2), ['2026/02/01', '0001']);
  assert.deepEqual(servers.map((row) => row.server_id), ['6000101', '6000102']);
});

test('a repeated-column edit is visible to listeners without another download', async (t) => {
  const oldWindow = globalThis.window;
  const events = globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = oldWindow; });
  const first = 'season,dungeon,item,item\ns2,A,001,002';
  const { calls } = fixture(t, 'dungeons', [first, first.replace('001', '003')]);
  await loadSheetRows('dungeons');
  clearDataServiceMemoryCache();
  let updated;
  events.addEventListener(CACHE_UPDATED_EVENT, () => { updated = loadSheetRows('dungeons'); });
  assert.equal((await loadSheetRows('dungeons'))[1][2], '001');
  await settled();
  assert.equal((await updated)[1][2], '003');
  assert.equal(calls.length, 2);
});

test('old dungeon cache serves positional data while offline', async (t) => {
  const { values } = fixture(t, 'dungeons', []);
  values.set('sxstxRemoteDataCache:google-sheet:dungeon-power', JSON.stringify({
    version: 'v2', data: 'season,dungeon,extra\ns4,Castle,0001',
  }));
  assert.deepEqual((await loadSheetRows('dungeons'))[1], ['s4', 'Castle', '0001']);
  await settled();
});
