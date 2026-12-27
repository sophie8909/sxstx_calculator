import { fetchTextWithCache, RemoteDataError } from './dataCache.js';
import { getSheetDefinition, isSeasonId, SPREADSHEET_ID } from './sheetRegistry.js';
import { mergeServerRows, normalizeSubmittedServerRows } from '../core/serverData.js';
import { fillMissingUpgradeExperience } from '../core/upgradeExperience.js';
import { RELIC_SAND_UNITS, UPGRADE_REPORT_TYPES } from '../features/contribution/upgrade-schema.js';

const requestCache = new Map();

// Share sequential bootstrap consumers as well as concurrent requests.
const MEMORY_TTL_MS = 60_000;

export class SheetDataError extends RemoteDataError {
  constructor(code, message, definition, metadata = {}, options = {}) {
    super(message, {
      code,
      sheet: definition?.title,
      gid: definition?.gid,
      ...metadata,
    }, options);
    this.name = 'SheetDataError';
  }
}

export function getGoogleSheetCsvUrl(gid) {
  return `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/export?format=csv&gid=${gid}`;
}

export function normalizeHeader(value) {
  return String(value || '').replace(/^\uFEFF/, '').trim().toLowerCase();
}

export function parseCsvRows(text, definition) {
  const source = String(text ?? '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    const nextCharacter = source[index + 1];
    if (character === '"' && inQuotes && nextCharacter === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      inQuotes = !inQuotes;
    } else if (character === ',' && !inQuotes) {
      row.push(cell);
      cell = '';
    } else if ((character === '\r' || character === '\n') && !inQuotes) {
      if (character === '\r' && nextCharacter === '\n') index += 1;
      row.push(cell);
      if (row.some((value) => String(value).trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  if (inQuotes) {
    throw new SheetDataError('sheet_invalid_csv', `${definition?.title || 'Google Sheet'} contains an unterminated quoted field`, definition);
  }
  row.push(cell);
  if (row.some((value) => String(value).trim() !== '')) rows.push(row);
  if (!rows.length) {
    throw new SheetDataError('sheet_empty', `${definition?.title || 'Google Sheet'} contains no rows`, definition);
  }
  return rows;
}

function parseCell(value) {
  const text = String(value ?? '').trim();
  if (text === '') return '';
  if (/^(?:true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  const numeric = text.replace(/,/g, '');
  if (!/^[+-]?(?:\d+|\d*\.\d+)$/.test(numeric)) return text;
  const number = Number(numeric);
  return Number.isFinite(number) ? number : text;
}

function resolveAlias(headers, definition, field) {
  const candidates = [field, ...(definition.aliases?.[field] || [])].map(normalizeHeader);
  return candidates.find((candidate) => headers.includes(candidate)) || null;
}

export function validateSheetHeaders(headers, definition) {
  const normalized = headers.map(normalizeHeader);
  const missing = (definition.requiredHeaders || []).filter((header) => {
    const canonical = normalizeHeader(header);
    if (normalized.includes(canonical)) return false;
    return !Object.entries(definition.aliases || {}).some(([field, aliases]) => (
      normalizeHeader(field) === canonical
      && aliases.some((alias) => normalized.includes(normalizeHeader(alias)))
    ));
  });
  if (missing.length) {
    throw new SheetDataError(
      'sheet_missing_headers',
      `${definition.title} is missing required headers: ${missing.join(', ')}`,
      definition,
      { missingHeaders: missing }
    );
  }
  return normalized;
}

function findHeaderRowIndex(csvRows, definition) {
  if (!(definition.requiredHeaders || []).length) return 0;
  return csvRows.findIndex((row) => {
    try {
      validateSheetHeaders(row, definition);
      return true;
    } catch {
      return false;
    }
  });
}

export function rowsToObjects(csvRows, definition, headerIndex = findHeaderRowIndex(csvRows, definition)) {
  if (headerIndex < 0) {
    validateSheetHeaders(csvRows[0] || [], definition);
  }
  const rawHeaders = csvRows[headerIndex] || [];
  const dataRows = csvRows.slice(headerIndex + 1);
  const headers = validateSheetHeaders(rawHeaders, definition);
  const aliases = Object.keys(definition.aliases || {}).map((field) => [field, resolveAlias(headers, definition, field)]);
  return dataRows.map((row) => {
    const object = {};
    headers.forEach((header, index) => {
      if (header) object[header] = parseCell(row[index]);
    });
    aliases.forEach(([field, sourceHeader]) => {
      if (sourceHeader) object[field] = object[sourceHeader];
    });
    if (object.season !== undefined) object.season = String(object.season).trim().toLowerCase();
    if (object.server_id !== undefined) object.server_id = String(object.server_id).trim();
    return object;
  });
}

export function clearDataServiceMemoryCache(gid) {
  if (gid === undefined || gid === null) requestCache.clear();
  else requestCache.delete(Number(gid));
}

function getSheetRequest(sheetKey, { refresh = false, timeoutMs, isCurrent } = {}) {
  const definition = getSheetDefinition(sheetKey);
  const { gid, legacyCacheKey } = definition;
  const existing = requestCache.get(gid);
  if (existing && !refresh && existing.expires > Date.now()) return existing;

  const url = getGoogleSheetCsvUrl(gid);
  const entry = { expires: Infinity };
  const parse = (text) => {
    const rows = parseCsvRows(text, definition);
    const index = findHeaderRowIndex(rows, definition);
    const objects = rowsToObjects(rows, definition, index);
    if (sheetKey === 'seasonScore' && !objects.some((row) => isSeasonId(row.season))) {
      throw new SheetDataError('sheet_empty_seasons', 'Season data is unavailable.', definition);
    }
    return { text, objects, rows: rows.slice(index) };
  };
  let parsed;
  const resolve = (text) => parsed?.text === text ? parsed : parse(text);
  const discard = () => {
    if (requestCache.get(gid) === entry) requestCache.delete(gid);
  };
  entry.request = fetchTextWithCache(`google-sheet:${gid}`, url, {
    refresh, timeoutMs,
    legacyKeys: [legacyCacheKey, `csv:${url}`].filter(Boolean),
    metadata: { sheetKey, sheet: definition.title, gid, isCurrent },
    validate(text) {
      parsed = parse(text);
      // Changes in repeated columns must also refresh positional consumers.
      return { signature: JSON.stringify(parsed.rows) };
    },
    onBackgroundResult(text) {
      if (text === null) return discard();
      const updated = resolve(text);
      entry.rows = updated.rows;
      entry.request = Promise.resolve(updated.objects);
      entry.expires = Date.now() + MEMORY_TTL_MS;
    },
  }).then((text) => {
    const result = resolve(text);
    entry.rows = result.rows;
    entry.expires = Date.now() + MEMORY_TTL_MS;
    return result.objects;
  });
  requestCache.set(gid, entry);
  entry.request.catch(discard);
  return entry;
}

export function loadSheet(sheetKey, options) {
  return getSheetRequest(sheetKey, options).request;
}

// Positional consumers need original strings, repeated columns and a mutable header list.
export async function loadSheetRows(sheetKey, options) {
  const entry = getSheetRequest(sheetKey, options);
  await entry.request;
  return entry.rows.map((row) => row.slice());
}

export function refreshSheet(sheetKey, options = {}) {
  return loadSheet(sheetKey, { ...options, refresh: true });
}

const playerUpgradeRequests = new Map();
const positiveCost = (value) => Number.isFinite(Number(value)) && Number(value) > 0;

function loadPlayerUpgrades(season, refresh) {
  if (!/^s[1-9]\d{0,5}$/.test(season)) return Promise.resolve({});
  if (!refresh && playerUpgradeRequests.has(season)) return playerUpgradeRequests.get(season);

  const request = fetch('/api/sxstx/upgrade-reports?season=' + season, {
    cache: 'no-store',
    signal: AbortSignal.timeout(3500),
  }).then(async (response) => {
    if (!response.ok) return {};
    return (await response.json())?.entries || {};
  }).catch(() => ({})).finally(() => {
    if (playerUpgradeRequests.get(season) === request) playerUpgradeRequests.delete(season);
  });
  playerUpgradeRequests.set(season, request);
  return request;
}

export async function loadReportedUpgradeRows(category, season, { refresh = false, refreshReports = refresh, isCurrent } = {}) {
  if (!Object.hasOwn(UPGRADE_REPORT_TYPES, category)) throw new RangeError('Unknown upgrade category: ' + category);
  const { sheetKey, fields, minLevel = 1 } = UPGRADE_REPORT_TYPES[category];
  const normalizedSeason = String(season || '').trim().toLowerCase();
  const [googleRows, playerUpgrades] = await Promise.all([
    loadSheet(sheetKey, { refresh, isCurrent }),
    loadPlayerUpgrades(normalizedSeason, refreshReports),
  ]);
  const rows = googleRows.filter((row) => row.season === normalizedSeason).map((row) => ({ ...row, category }));
  const reportedFields = new Map();
  const byLevel = new Map();
  const knownCosts = new Map();
  for (const row of rows) {
    if (category === 'relic' && !positiveCost(row.cost_sand)) {
      if (positiveCost(row.cost_blue_sand)) row.cost_sand = Number(row.cost_blue_sand) * RELIC_SAND_UNITS.blue;
      else if (positiveCost(row.cost_purple_sand)) row.cost_sand = Number(row.cost_purple_sand) * RELIC_SAND_UNITS.purple;
    }
    if (row.level === '') continue;
    const level = Number(row.level);
    byLevel.set(level, row);
    if (!knownCosts.has(level)) knownCosts.set(level, new Set());
    fields.filter((key) => positiveCost(row[key])).forEach((key) => knownCosts.get(level).add(key));
  }

  const reports = playerUpgrades[category];
  if (!Array.isArray(reports)) return { rows, reportedFields };

  let addedLevels = false;
  for (const report of reports) {
    const level = report?.level;
    if (!Number.isSafeInteger(level) || level < minLevel) continue;
    const contributed = fields.filter((key) => !knownCosts.get(level)?.has(key)
      && Number.isSafeInteger(report[key]) && report[key] > 0);
    if (!contributed.length) continue;
    let row = byLevel.get(level);
    if (!row) {
      row = { level, season: normalizedSeason, category };
      byLevel.set(level, row);
      rows.push(row);
      addedLevels = true;
    }
    const tags = reportedFields.get(row) || new Set();
    for (const field of contributed) {
      if (tags.has(field)) continue;
      row[field] = report[field];
      tags.add(field);
    }
    reportedFields.set(row, tags);
  }
  if (addedLevels) rows.sort((left, right) => Number(left.level) - Number(right.level));
  return { rows, reportedFields };
}

export async function loadUpgradeCosts(category, season, isCurrent) {
  const categoryKey = String(category || '').trim();
  const { rows } = await loadReportedUpgradeRows(categoryKey, season, { isCurrent });
  return fillMissingUpgradeExperience(rows, categoryKey, season);
}

export async function loadUpgradeCostTablesForSeason(season, { previous = {}, missingFiles = [], isCurrent } = {}) {
  const categories = Object.entries(UPGRADE_REPORT_TYPES);
  const results = await Promise.allSettled(categories.map(([category, { sheetKey }]) =>
    previous[sheetKey] ?? loadUpgradeCosts(category, season, isCurrent)
  ));
  const tables = {};
  results.forEach((result, index) => {
    const { sheetKey } = categories[index][1];
    if (result.status === 'fulfilled') tables[sheetKey] = result.value;
    else missingFiles.push(sheetKey);
  });
  return tables;
}

export async function loadServers() {
  const [canonicalRows, submissionRows] = await Promise.all([
    loadSheet('servers'),
    loadSheet('serverSubmissions'),
  ]);
  const canonical = canonicalRows
    .filter((row) => /^600\d{4}$/.test(String(row.server_id || '').trim()))
    .map((row) => ({
      ...row,
      server_id: String(row.server_id || '').trim(),
      server_name: String(row.server_name || '').trim(),
      server_short: String(row.server_short || row.server_id.slice(3)).padStart(4, '0'),
      realm_id: String(row.realm_id || row.server_id.slice(3, 5)).padStart(2, '0'),
    }))
    .filter((row) => row.server_name);
  const submissions = normalizeSubmittedServerRows(submissionRows).rows;

  return mergeServerRows(canonical, submissions)
    .filter((row) => String(row.server_name || '').trim())
    .sort((left, right) => Number(left.server_id) - Number(right.server_id));
}

export function loadRallyRules(options) {
  return loadSheet('rallyRules', options);
}

export function loadGameSettings(options) {
  return loadSheet('gameSettings', options);
}
