import test from 'node:test';
import assert from 'node:assert/strict';
import { handleUpgradeReports } from '../worker/upgrade-reports.js';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const id = '1a234567-1234-4234-8234-123456789abc';
const valid = () => ({ id, season: 's5', category: 'equipment', rows: [{ level: 1, cost_stone_ore: 10, cost_rola: 20 }] });
function database() {
  const records = new Map();
  return { records, prepare(sql) { return { bind(...args) { return {
    async run() { assert.match(sql, /^INSERT/); if (!records.has(args[0])) records.set(args[0], args[1]); },
    async first() { assert.match(sql, /^SELECT/); return records.has(args[0]) ? { payload: records.get(args[0]) } : null; },
  }; } }; } };
}
function request(body, options = {}) {
  return new Request('https://example.com/api/sxstx/upgrade-reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.com', ...options.headers },
    body: typeof body === 'string' ? body : JSON.stringify(body), ...options, ...(options.headers ? { headers: { 'Content-Type': 'application/json', Origin: 'https://example.com', ...options.headers } } : {}),
  });
}
async function result(body, env, options) {
  const res = await handleUpgradeReports(request(body, options), env);
  return [res.status, await res.json()];
}

test('stores one submission and makes identical retries idempotent', async () => {
  const db = database(), env = { UPGRADE_REPORTS_DB: db };
  assert.deepEqual(await result(valid(), env), [200, { id, count: 1 }]);
  const reordered = { rows: [{ cost_rola: 20, cost_stone_ore: 10, level: 1 }], category: 'equipment', season: 's5', id };
  assert.deepEqual(await result(reordered, env), [200, { id, count: 1 }]);
  assert.equal(db.records.size, 1);
  assert.deepEqual(await result({ ...valid(), rows: [{ level: 1, cost_rola: 21 }] }, env), [409, { error: 'id_conflict' }]);
});

test('accepts relic costs at level zero', async () => {
  const env = { UPGRADE_REPORTS_DB: database() };
  assert.deepEqual(await result({ id, season: 's5', category: 'relic', rows: [{ level: 0, cost_sand: 12, cost_rola: 3 }] }, env), [200, { id, count: 1 }]);
});

test('rejects invalid fields, numbers, identifiers, and row counts', async () => {
  const env = { UPGRADE_REPORTS_DB: database() };
  const invalid = [
    { ...valid(), id: 'bad' }, { ...valid(), season: 'S5' }, { ...valid(), season: 's0' }, { ...valid(), category: 'toString' },
    { ...valid(), rows: [] }, { ...valid(), rows: Array(21).fill({ level: 1, cost_rola: 1 }) },
    { ...valid(), extra: true }, { ...valid(), rows: [{ level: 1 }] },
    { ...valid(), rows: [{ level: 0, cost_rola: 1 }] }, { ...valid(), rows: [{ level: 1, cost_rola: 0 }] },
    { ...valid(), rows: [{ level: 1, cost_rola: 1.1 }] }, { ...valid(), rows: [{ level: 1, cost_rola: Number.MAX_SAFE_INTEGER + 1 }] },
    { ...valid(), rows: [{ level: 1, cost_exp: 1 }] },
    { ...valid(), rows: [{ level: 1, cost_rola: 1 }, { level: 1, cost_stone_ore: 2 }] },
  ];
  for (const payload of invalid) assert.deepEqual(await result(payload, env), [400, { error: 'invalid_payload' }]);
  assert.equal(env.UPGRADE_REPORTS_DB.records.size, 0);
});

test('enforces request boundaries and reports failures', async () => {
  const env = { UPGRADE_REPORTS_DB: database() };
  assert.deepEqual(await result('{', env), [400, { error: 'invalid_json' }]);
  assert.deepEqual(await result(' '.repeat(16385), env), [413, { error: 'body_too_large' }]);
  assert.deepEqual(await result(valid(), env, { headers: { Origin: 'https://evil.example' } }), [403, { error: 'forbidden_origin' }]);
  assert.deepEqual(await result(valid(), env, { headers: { 'Content-Type': 'text/plain' } }), [415, { error: 'unsupported_media_type' }]);
  assert.deepEqual(await result(valid(), {}), [503, { error: 'service_unavailable' }]);
  assert.deepEqual(await result(valid(), { ...env, UPGRADE_REPORT_LIMIT: { limit: async () => ({ success: false }) } }), [429, { error: 'rate_limited' }]);
  assert.deepEqual(await result(valid(), { UPGRADE_REPORTS_DB: { prepare() { throw new Error('offline'); } } }), [503, { error: 'service_unavailable' }]);
  const get = await handleUpgradeReports(new Request('https://example.com/api/sxstx/upgrade-reports'), env);
  assert.equal(get.status, 400);
});

test('public projection scopes indexed history and keeps the first value for each field', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0001_upgrade_reports.sql', '0002_upgrade_report_review_status.sql', '0003_upgrade_report_scope.sql']) {
    sqlite.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  const insert = sqlite.prepare('INSERT INTO upgrade_reports (id, payload, created_at, review_status) VALUES (?, ?, ?, ?)');
  const add = (n, season, category, rows, status = 'pending') => {
    const reportId = `1a234567-1234-4234-8234-${String(n).padStart(12, '0')}`;
    insert.run(reportId, JSON.stringify({ id: reportId, season, category, rows }), '2026-01-01T00:00:00.000Z', status);
  };
  add(1, 's5', 'equipment', [{ level: 2, cost_rola: 7 }]);
  add(2, 's5', 'equipment', [{ level: 2, cost_rola: 99, cost_stone_ore: 8 }, { level: 1, cost_rola: 3 }]);
  add(3, 's5', 'equipment', [{ level: 2, cost_refining_stone: 1 }], 'rejected');
  add(4, 's6', 'equipment', [{ level: 2, cost_refining_stone: 2 }]);
  add(5, 's5', 'relic', [{ level: 0, cost_sand: 12 }]);
  const db = { prepare(sql) { const statement = sqlite.prepare(sql); return { bind(...args) { return {
    async all() { return { results: statement.all(...args) }; },
  }; } }; } };
  const get = (query) => handleUpgradeReports(new Request(`https://example.com/api/sxstx/upgrade-reports${query}`), { UPGRADE_REPORTS_DB: db });
  const res = await get('?season=s5');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { entries: {
    character: [], skill: [], equipment: [{ level: 1, cost_rola: 3 }, { level: 2, cost_rola: 7, cost_stone_ore: 8 }], pet: [], relic: [{ level: 0, cost_sand: 12 }],
  } });
  for (const query of ['', '?season=S5', '?season=s0', '?season=s5&season=s6']) assert.equal((await get(query)).status, 400);
  const plan = sqlite.prepare("EXPLAIN QUERY PLAN SELECT payload FROM upgrade_reports WHERE json_valid(payload) AND json_extract(payload, '$.season') = ? AND review_status != 'rejected' ORDER BY created_at, rowid").all('s5');
  assert.match(plan.map((row) => row.detail).join(' '), /upgrade_reports_season_created/);
  sqlite.close();
});
