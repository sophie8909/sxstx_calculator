import { MAX_UPGRADE_REPORT_ROWS, UPGRADE_REPORT_TYPES } from '../src/features/contribution/upgrade-schema.js';

const MAX_BODY_BYTES = 16384;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const response = (status, value) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error) => response(status, { error });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validNumber = (value) => Number.isSafeInteger(value) && value > 0;
const validSeason = (value) => typeof value === 'string' && /^s[1-9]\d{0,5}$/.test(value);

function normalize(payload) {
  if (!isObject(payload) || Object.keys(payload).some((key) => !['id', 'season', 'category', 'rows'].includes(key))) return null;
  const { id, season, category, rows } = payload;
  if (typeof id !== 'string' || !UUID_V4.test(id) || !validSeason(season) ||
      typeof category !== 'string' || !Object.hasOwn(UPGRADE_REPORT_TYPES, category) ||
      !Array.isArray(rows) || rows.length < 1 || rows.length > MAX_UPGRADE_REPORT_ROWS) return null;
  const fields = UPGRADE_REPORT_TYPES[category].fields;
  const normalizedRows = [];
  const levels = new Set();
  for (const row of rows) {
    if (!isObject(row) || !Number.isSafeInteger(row.level) || row.level < (UPGRADE_REPORT_TYPES[category].minLevel ?? 1) || Object.keys(row).some((key) => key !== 'level' && !fields.includes(key))) return null;
    if (levels.has(row.level)) return null;
    levels.add(row.level);
    const normalized = { level: row.level };
    let count = 0;
    for (const field of fields) {
      if (Object.hasOwn(row, field)) {
        if (!validNumber(row[field])) return null;
        normalized[field] = row[field];
        count++;
      }
    }
    if (!count) return null;
    normalizedRows.push(normalized);
  }
  return { id: id.toLowerCase(), season, category, rows: normalizedRows.sort((left, right) => left.level - right.level) };
}

async function readBody(request) {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)) throw new RangeError('body too large');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new RangeError('body too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export async function handleUpgradeReports(request, env) {
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const seasons = params.getAll('season');
    if (seasons.length !== 1 || !validSeason(seasons[0])) return fail(400, 'invalid_season');
    if (!env.UPGRADE_REPORTS_DB) return fail(503, 'service_unavailable');
    try {
      const { results } = await env.UPGRADE_REPORTS_DB.prepare(
        "SELECT payload FROM upgrade_reports WHERE json_valid(payload) AND json_extract(payload, '$.season') = ? AND review_status != 'rejected' ORDER BY created_at, rowid"
      ).bind(seasons[0]).all();
      const levels = Object.fromEntries(Object.keys(UPGRADE_REPORT_TYPES).map((category) => [category, new Map()]));
      for (const record of results) {
        const report = normalize(JSON.parse(record.payload));
        if (!report || report.season !== seasons[0]) continue;
        for (const row of report.rows) {
          let entry = levels[report.category].get(row.level);
          if (!entry) { entry = { level: row.level }; levels[report.category].set(row.level, entry); }
          for (const field of UPGRADE_REPORT_TYPES[report.category].fields) {
            if (Object.hasOwn(row, field) && !Object.hasOwn(entry, field)) entry[field] = row[field];
          }
        }
      }
      const entries = Object.fromEntries(Object.entries(levels).map(([category, rows]) => [category, [...rows.values()].sort((a, b) => a.level - b.level)]));
      return response(200, { entries });
    } catch { return fail(503, 'service_unavailable'); }
  }
  if (request.method !== 'POST') return fail(405, 'method_not_allowed');
  const origin = request.headers.get('origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return fail(403, 'forbidden_origin');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return fail(415, 'unsupported_media_type');
  if (env.UPGRADE_REPORT_LIMIT) {
    try {
      const { success } = await env.UPGRADE_REPORT_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
      if (!success) return fail(429, 'rate_limited');
    } catch { return fail(503, 'service_unavailable'); }
  }
  let payload;
  try { payload = normalize(JSON.parse(await readBody(request))); }
  catch (error) { return error instanceof RangeError ? fail(413, 'body_too_large') : fail(400, 'invalid_json'); }
  if (!payload) return fail(400, 'invalid_payload');
  if (!env.UPGRADE_REPORTS_DB) return fail(503, 'service_unavailable');
  try {
    const body = JSON.stringify(payload);
    await env.UPGRADE_REPORTS_DB.prepare('INSERT INTO upgrade_reports (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING').bind(payload.id, body).run();
    const existing = await env.UPGRADE_REPORTS_DB.prepare('SELECT payload FROM upgrade_reports WHERE id = ?').bind(payload.id).first();
    if (!existing) return fail(503, 'service_unavailable');
    if (existing.payload !== body) return fail(409, 'id_conflict');
    return response(200, { id: payload.id, count: payload.rows.length });
  } catch { return fail(503, 'service_unavailable'); }
}
