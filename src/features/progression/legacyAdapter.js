// model.js

import { getGoogleSheetCsvUrl, loadGameSettings, loadUpgradeCostTablesForSeason, clearDataServiceMemoryCache, parseCsvRows } from '../../services/dataService.js';
import { fetchTextWithCache } from '../../services/dataCache.js';
import { getLocalRecordStorageKey } from '../../services/localRecords.js';
import {
  buildCumulativeCostData,
  getCharacterCumulativeExpFromTable,
  getCumulative as getCumulativeFromTable,
} from '../../core/upgradeCost.js';
import {
  calculateSeasonScore as calculateSeasonScoreFromData,
  calculateSeasonScoreBreakdown,
  calculateUpgradeResults,
  computeEtaToNextLevel as computeEtaToNextLevelFromData,
  computeEtaToTargetLevel as computeEtaToTargetLevelFromData,
  computeReachableCharacterLevel as computeReachableCharacterLevelFromData,
  convertPrimordialStar as convertPrimordialStarFromData,
  expCalculation as expCalculationFromData,
  getSpeedupHoursForDays as getSpeedupHoursForDaysFromState,
  getSpeedupHoursForHours as getSpeedupHoursForHoursFromState,
} from '../../core/calculator.js';
import { t } from '../../i18n-inline.js';
import { validateTargetInput, validateTargetInputs } from '../../ui/targetValidation.js';
import { TARGET_LEVEL_LIMIT } from '../../core/targetLevels.js';
import { normalizeTargetValues } from '../../core/targetLayouts.js';

export const MAX_LEVEL = 200;
export const STORAGE_KEY = getLocalRecordStorageKey('sxstxCalculatorData');

export const categories = [
  { id: 'character', name: 'Character' },
  { id: 'equipment_main_weapon', name: 'Main Weapon', group: 'Equipment' },
  { id: 'equipment_off_weapon', name: 'Off Weapon', group: 'Equipment' },
  { id: 'equipment_helmet', name: 'Helmet', group: 'Equipment' },
  { id: 'equipment_armor', name: 'Armor', group: 'Equipment' },
  { id: 'equipment_boots', name: 'Boots', group: 'Equipment' },
  { id: 'skill_combat1', name: 'Combat Skill 1', group: 'Skills' },
  { id: 'skill_combat2', name: 'Combat Skill 2', group: 'Skills' },
  { id: 'skill_combat3', name: 'Combat Skill 3', group: 'Skills' },
  { id: 'skill_combat4', name: 'Combat Skill 4', group: 'Skills' },
  { id: 'skill_arcane1', name: 'Arcane Skill 1', group: 'Skills' },
  { id: 'skill_arcane2', name: 'Arcane Skill 2', group: 'Skills' },
  { id: 'skill_arcane3', name: 'Arcane Skill 3', group: 'Skills' },
  { id: 'skill_arcane4', name: 'Arcane Skill 4', group: 'Skills' },
  { id: 'pet1', name: 'Pet 1', group: 'Pets' },
  { id: 'pet2', name: 'Pet 2', group: 'Pets' },
  { id: 'pet3', name: 'Pet 3', group: 'Pets' },
  { id: 'pet4', name: 'Pet 4', group: 'Pets' },
];

export { seasonOptions } from '../../services/seasons.js';

export const targetLevelConfig = [
  { id: 'character', name: 'Character' },
  { id: 'equipment_resonance', name: 'Equipment Resonance' },
  { id: 'skill_resonance', name: 'Skill Resonance' },
  { id: 'pet_resonance', name: 'Pet Resonance' },
  { id: 'relic_resonance', name: 'Relic Resonance' },
  { id: 'primordial_star', name: 'Primordial Star', readonly: true },
];

export const materials = {
  exp: { name: 'Experience', icon: 'EXP' },
  rola: { name: 'Rola', icon: 'R' },
  essence: { name: 'Essence', icon: 'E' },
  sand: { name: 'Sand', icon: 'S' },
  stoneOre: { name: 'Stone Ore', icon: 'O' },
  refiningStone: { name: 'Refining Stone', icon: 'RS' },
  freezeDried: { name: 'Freeze-Dried Food', icon: 'FD' },
};

export const productionSources = {
  rola: { materialId: 'rola' },
  essence: { materialId: 'essence' },
  stoneOre: { materialId: 'stoneOre' },
  sand: { materialId: 'sand' },
  freezeDried: { materialId: 'freezeDried' },
};

export let SPEEDUP_HOURS_PER_USE = 0;
export let NEXT_SEASON_EXP_HOARD_HOURS = 0;
export let NEXT_SEASON_EXP_HOARD_REMINDER_HOURS = 0;
export let RELIC_COUNT = 0;

export function getAvailableRelicLevels() {
  const relicRows = state.gameData?.relicUpgradeCosts;
  if (!Array.isArray(relicRows) || relicRows.length === 0) return [];

  return [...new Set(
    relicRows
      .map((row) => Number(row?.level))
      .filter((level) => Number.isFinite(level) && level > 0)
  )].sort((a, b) => a - b);
}

export function getDerivedRelicDistribution() {
  const completedInput = document.getElementById('relic-completed-level');
  const progressInput = document.getElementById('relic-next-progress');
  const completedLevel = Math.max(0, parseInt(completedInput?.value, 10) || 0);
  const rawProgress = parseInt(progressInput?.value, 10) || 0;
  const nextProgress = Math.max(0, Math.min(RELIC_COUNT, rawProgress));

  if (progressInput && progressInput.value !== '') {
    progressInput.value = String(nextProgress);
  }

  const distribution = [];
  if (completedLevel <= 0 && nextProgress <= 0) return distribution;

  const baseCount = RELIC_COUNT - nextProgress;
  if (baseCount > 0) {
    distribution.push({ level: completedLevel, count: baseCount });
  }
  if (nextProgress > 0) {
    distribution.push({ level: completedLevel + 1, count: nextProgress });
  }
  return distribution;
}

export const MATERIAL_TYPES = ['stone', 'essence', 'sand', 'rola', 'freeze_dried'];
export let STAMINA_BIG_MINE_RATE = 0;
export let STAMINA_BIG_MINE_EXPECTED_MULTIPLIER = 1;

export const MATERIAL_DISPLAY_NAMES = {
  stone: '石礦',
  essence: '精華',
  sand: '沙',
  rola: '蘿拉',
  freeze_dried: '凍乾',
};

const MATERIAL_DAILY_DEFAULTS = {
  dungeon: {},
  explore: {},
  bond: {
    freeze_dried: 0,
  },
  store: {},
};


/** Google Sheet gid values for runtime data. */
export const DATA_FILES_CONFIG = {
  characterUpgradeCosts: 314585849,
  equipmentUpgradeCosts: 1205841685,
  skillUpgradeCosts:     682954597,
  relicUpgradeCosts:     1548103854,
  petUpgradeCosts:       1910677696,
  resource:              751788076,
  seasonScore:          1012321192,
};
const REMOTE_DATA_FILES_CONFIG = {
  resource: DATA_FILES_CONFIG.resource,
  seasonScore: DATA_FILES_CONFIG.seasonScore,
};
const remoteDataRowsCache = new Map();

export const state = {
  seasonId: 's2',
  loadedSeason: null,
  seasonUnavailable: false,
  serverName: '\u53f0\u6e2f\u6fb3',
  gameData: {},
  seasonScore: {},
  resource: {},
  cumulativeCostData: {},
  missingFiles: [],
  cacheFallback: false,
  materialAvgDefaults: {
    dungeon: {},
    explore: {},
    bond: {},
    store: {},
  },
  materialRolaCostDefaults: {
    dungeon: {},
    explore: {},
    bond: {},
    store: {},
  },
  materialPowerCostDefaults: {
    dungeon: {},
    explore: {},
    bond: {},
    store: {},
  },
};


const normalizeKey = (k) => k ? k.replace(/^\uFEFF/, '').trim() : k;

export async function fetchAndParseCsv(url, isCurrent) {
  const text = await fetchTextWithCache(`csv:${url}`, url, { metadata: { isCurrent } });
  const csvRows = parseCsvRows(text);
  // Find the real header row; published sheets can contain preamble rows.
  const knownHeaders = new Set([
    'level',
    'cost_exp',
    'season',
    'type',
    'resource',
    'avg_defaults',
    'cost_stone_ore',
    'cost_rola',
    'cost_refining_stone',
    'cost_essence',
    'cost_freeze_dried',
    'cost_sand',
  ]);
  const headerIndex = csvRows.findIndex((row) =>
    row.some((cell) => knownHeaders.has(normalizeKey(cell).toLowerCase()))
  );
  const headerLineIndex = headerIndex === -1 ? 0 : headerIndex;
  const rawHeaders = csvRows[headerLineIndex].map(h => normalizeKey(h));
  const headers = rawHeaders.map(h => h.toLowerCase());
  const rows = csvRows.slice(headerLineIndex + 1).map(values => {
    const obj = {};
    headers.forEach((h, i) => {
      const raw = (values[i] ?? '').trim();
      const num = Number(raw.replace(/,/g, ''));
      obj[h] = Number.isFinite(num) ? num : (raw === '' ? 0 : raw);
    });
    return obj;
  });
  return rows;
}

export function preprocessCostData() {
  state.cumulativeCostData = buildCumulativeCostData(state.gameData);
}

export function clearRemoteDataMemoryCaches() {
  remoteDataRowsCache.clear();
  clearDataServiceMemoryCache();
}

function makeCsvUrl(gid) {
  return getGoogleSheetCsvUrl(gid);
}

export function applyGameSettings(rows) {
  const settings = Object.fromEntries((rows || []).map((row) => [String(row.key || '').trim(), Number(row.value)]));
  const required = ['speedup_hours_per_use', 'next_season_exp_hoard_hours', 'relic_count',
    'stamina_big_mine_rate', 'bond_freeze_dried_daily'];
  if (required.some((key) => !Number.isFinite(settings[key]))) throw new Error('Google game settings are incomplete.');
  SPEEDUP_HOURS_PER_USE = settings.speedup_hours_per_use;
  NEXT_SEASON_EXP_HOARD_HOURS = settings.next_season_exp_hoard_hours;
  NEXT_SEASON_EXP_HOARD_REMINDER_HOURS = NEXT_SEASON_EXP_HOARD_HOURS - SPEEDUP_HOURS_PER_USE;
  RELIC_COUNT = settings.relic_count;
  STAMINA_BIG_MINE_RATE = settings.stamina_big_mine_rate;
  STAMINA_BIG_MINE_EXPECTED_MULTIPLIER = 1 + STAMINA_BIG_MINE_RATE;
  MATERIAL_DAILY_DEFAULTS.bond.freeze_dried = settings.bond_freeze_dried_daily;
}

let seasonRequest = 0;
export async function loadDataForSeason(seasonId, isCurrent = () => true, retryMissing = false) {
  const request = ++seasonRequest;
  const active = () => request === seasonRequest && state.seasonId === seasonId && isCurrent();
  const missingFiles = [];
  const next = { resource: {}, seasonScore: {}, missingFiles };
  const cache = new Map();
  try {
    const settings = await loadGameSettings({ isCurrent: active });
    if (!active()) return false;
    const previous = retryMissing && state.loadedSeason === seasonId ? state.gameData : {};
    next.gameData = await loadUpgradeCostTablesForSeason(seasonId, { previous, missingFiles, isCurrent: active });
    if (!active()) return false;
    await Promise.all(Object.entries(REMOTE_DATA_FILES_CONFIG).map(async ([key, gid]) => {
      try {
        const rows = remoteDataRowsCache.get(key) || await fetchAndParseCsv(makeCsvUrl(gid), active);
        const filtered = rows.filter((row) => !row.season || String(row.season).toLowerCase() === seasonId);
        next[key] = key === 'resource'
          ? buildResourceDataForSeason(filtered, seasonId)
          : buildSeasonScoreData(filtered);
        cache.set(key, rows);
      } catch {
        missingFiles.push(key);
      }
    }));
    if (!active()) return false;
    applyGameSettings(settings);
    cache.forEach((rows, key) => remoteDataRowsCache.set(key, rows));
    Object.assign(state, next, { loadedSeason: seasonId });
    return true;
  } catch (error) {
    if (active()) throw error;
    return false;
  }
}

function buildSeasonScoreData(rows) {
  const result = {};
  rows.forEach((r) => {
    result[r.season] = r;
  });
  return result;
}

function buildResourceDataForSeason(rows, seasonId) {
  const resourceData = {}; // TODO: { dungeon: { stone: row, ... }, explore: {...}, store: {...} }

  rows.forEach((r) => {
    const season = String(r.season || '').toLowerCase();
    if (season && season !== seasonId.toLowerCase()) return;

    const resKey = String(r.resource || '').trim();
    const typeKey = String(r.type || '').toLowerCase(); // dungeon / explore / store
    if (!resKey || !typeKey) return;

    if (!resourceData[typeKey]) resourceData[typeKey] = {};
    resourceData[typeKey][resKey] = r;
  });
  console.log('[data load] built resource data for season:', seasonId, resourceData);
  return resourceData;
}
export async function loadMaterialAvgDefaults() {
  const avgDefaults = {
    dungeon: {},
    explore: {},
    bond: {},
    store: {},
  };
  const rolaCostDefaults = {
    dungeon: {},
    explore: {},
    bond: {},
    store: {},
  };
  const powerCostDefaults = {
    dungeon: {},
    explore: {},
    bond: {},
    store: {},
  };

  const resourceData = state.resource || {};
  const toNum = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  Object.entries(resourceData).forEach(([typeKey, byMat]) => {
    const type = typeKey.toLowerCase();
    let targetSource = null;
    console.log('[data load] processing material avg defaults for type:', type, byMat);
    if (type === 'dungeon') targetSource = 'dungeon';
    else if (type === 'explore') targetSource = 'explore';
    else if (type === 'bond') targetSource = 'bond';
    else if (type === 'store') targetSource = 'store';

    if (!targetSource) return;

    Object.entries(byMat).forEach(([mat, row]) => {
      const avg = toNum(row['avg_defaults']);
      const rolaCost = toNum(row['rola_cost']);
      const powerCost = toNum(row['power_cost']);

      if (avg !== undefined) {
        if (!avgDefaults[targetSource]) avgDefaults[targetSource] = {};
        avgDefaults[targetSource][mat] = avg;
      }
      if (rolaCost !== undefined) {
        if (!rolaCostDefaults[targetSource]) rolaCostDefaults[targetSource] = {};
        rolaCostDefaults[targetSource][mat] = rolaCost;
      }
      if (powerCost !== undefined) {
        if (!powerCostDefaults[targetSource]) powerCostDefaults[targetSource] = {};
        powerCostDefaults[targetSource][mat] = powerCost;
      }
    });
  });

  console.log('[data load] loaded material average defaults:', avgDefaults);
  state.materialAvgDefaults = avgDefaults;
  state.materialRolaCostDefaults = rolaCostDefaults;
  state.materialPowerCostDefaults = powerCostDefaults;
}


export function getMaterialSourceConfig() {
  const avgDefaults =
    state.materialAvgDefaults || { dungeon: {}, explore: {}, bond: {}, store: {} };
  const rolaCostDefaults =
    state.materialRolaCostDefaults || { dungeon: {}, explore: {}, bond: {}, store: {} };
  const powerCostDefaults =
    state.materialPowerCostDefaults || { dungeon: {}, explore: {}, bond: {}, store: {} };

  return {
    displayNames: MATERIAL_DISPLAY_NAMES,
    dailyDefaults: MATERIAL_DAILY_DEFAULTS,
    avgDefaults,
    rolaCostDefaults,
    powerCostDefaults,
    sourceMaterials: {
      dungeon: ['stone', 'essence', 'sand', 'rola'],
      explore: ['stone', 'essence', 'sand', 'rola'],
      bond: ['freeze_dried'],
      store: ['stone', 'essence', 'sand', 'freeze_dried'],
    },
  };
}


export function getCumulative(costTable, level) {
  return getCumulativeFromTable(costTable, level);
}

export function getCharacterCumulativeExp(level) {
  return getCharacterCumulativeExpFromTable(state.cumulativeCostData.character, level);
}

export function calculateSeasonScore(targets) {
  return calculateSeasonScoreFromData(targets, state.seasonScore, state.seasonId);
}

export function convertPrimordialStar(score) {
  return convertPrimordialStarFromData(score, state.seasonScore, state.seasonId);
}

function readNumberInput(id) {
  const node = document.getElementById(id);
  if (!node) return 0;

  if (node.type === 'checkbox') return node.checked ? 1 : 0;

  const value = Number(node.value);
  return Number.isFinite(value) ? value : 0;
}

export function getSpeedupState() {
  return {
    freeUsedToday: !!document.getElementById('free-speedup-used-today')?.checked,
    stoneCount: Math.max(0, Math.floor(readNumberInput('speedup-stone-count'))),
  };
}

export function getSpeedupHoursForDays(dayCount) {
  return getSpeedupHoursForDaysFromState(dayCount, getSpeedupState(), SPEEDUP_HOURS_PER_USE);
}

export function getSpeedupHoursForHours(hours) {
  return getSpeedupHoursForHoursFromState(hours, getSpeedupState(), SPEEDUP_HOURS_PER_USE);
}

function getBedProgressTargetTime() {
  const targetTimeInput = document.getElementById('target-time');
  const targetTime = targetTimeInput?.value || '';
  const shouldHoardExp = !!document.getElementById('next-season-exp-hoard-enabled')?.checked;

  if (!shouldHoardExp || targetTimeInput?.dataset.presetKind !== 'season_end' || !targetTime) {
    return targetTime;
  }

  const targetTs = new Date(targetTime).getTime();
  if (!Number.isFinite(targetTs)) return targetTime;

  return new Date(targetTs - NEXT_SEASON_EXP_HOARD_REMINDER_HOURS * 60 * 60 * 1000).toISOString();
}

export function computeReachableCharacterLevel(curLv, ownedExp, bedExpHourly, targetTimeStr) {
  return computeReachableCharacterLevelFromData({
    cumulativeCostData: state.cumulativeCostData,
    currentLevel: curLv,
    ownedExp,
    bedExpHourly,
    targetTime: targetTimeStr,
    speedupState: getSpeedupState(),
    speedupHoursPerUse: SPEEDUP_HOURS_PER_USE,
  });
}

export function computeAll(containers) {
  const readInteger = (id) => parseInt(document.getElementById(id)?.value, 10) || 0;
  const readFloat = (id) => parseFloat(document.getElementById(id)?.value) || 0;

  const experienceTarget = document.getElementById('character-exp-target');
  if (experienceTarget) validateTargetInput(experienceTarget);
  if (!validateTargetInputs()) {
    document.querySelectorAll('[data-target-score-for], #target-char-reachable-level').forEach((node) => {
      node.textContent = '--';
    });
    for (const id of ['target-primordial_star', 'primordial-star-current-season', 'primordial-star-total']) {
      const field = document.getElementById(id);
      if (field) field.value = '';
    }
    return { error: t('invalid_target_level', { max: TARGET_LEVEL_LIMIT }) };
  }
  const targetValues = {};
  document.querySelectorAll('[id^="target-"]').forEach((input) => {
    targetValues[input.id] = input.value;
  });
  const targets = normalizeTargetValues(
    targetValues,
    document.getElementById('target-level-layout-mode')?.value || 'compact',
    document.getElementById('target-relic-layout-mode')?.value || 'element'
  );

  const categoryCurrentLevels = {};
  categories.forEach((category) => {
    categoryCurrentLevels[category.id] = readInteger(category.id + '-current');
  });

  const materialSourceMap = {
    stone: 'stoneOre',
    essence: 'essence',
    sand: 'sand',
    rola: 'rola',
    freeze_dried: 'freezeDried',
  };
  const materialSourceGains = {};
  document.querySelectorAll('.material-source-total').forEach((span) => {
    const materialId = materialSourceMap[span.dataset.material];
    if (!materialId) return;

    const total = Number(String(span.textContent || '').replace(/,/g, '').trim()) || 0;
    if (total > 0) materialSourceGains[materialId] = (materialSourceGains[materialId] || 0) + total;
  });
  const productionHourly = {};
  Object.keys(productionSources).forEach((sourceId) => {
    productionHourly[sourceId] = readFloat('manual-hourly-' + sourceId);
  });

  const ownedMaterials = {};
  Object.keys(materials).forEach((materialId) => {
    ownedMaterials[materialId] = readInteger('owned-' + materialId);
  });

  const result = calculateUpgradeResults(
    {
      targets,
      categoryCurrentLevels,
      relicDistribution: getDerivedRelicDistribution(),
      speedupState: getSpeedupState(),
      bedProgress: {
        currentLevel: readInteger('character-current'),
        ownedExp: readInteger('owned-exp'),
        bedExpHourly: readFloat('bed-exp-hourly'),
        targetTime: getBedProgressTargetTime(),
      },
      primordial: {
        accumulated: readInteger('primordial-star-accumulated'),
        currentSeason: readInteger('primordial-star-current-season'),
      },
      productionHourly,
      materialSourceGains,
      ownedMaterials,
      now: Date.now(),
    },
    {
      categories,
      missingFiles: state.missingFiles,
      cumulativeCostData: state.cumulativeCostData,
      materials,
      messages: {
        relicCountError: 'Invalid relic count. Please make sure the total is 20.',
      },
      productionSources,
      relicCountRequired: RELIC_COUNT,
      seasonId: state.seasonId,
      seasonScore: state.seasonScore,
      speedupHoursPerUse: SPEEDUP_HOURS_PER_USE,
    }
  );

  const reachableEl = document.getElementById('target-char-reachable-level');
  if (reachableEl) {
    const value = state.cumulativeCostData.character?.length && result.derived?.reachableLevel > 0 ? result.derived.reachableLevel : '--';
    reachableEl.textContent = t('reachable_label', { value });
  }

  const scoreBreakdown = calculateSeasonScoreBreakdown(targets, state.seasonScore, state.seasonId);
  document.querySelectorAll('[data-target-score-for]').forEach((element) => {
    const key = element.dataset.targetScoreFor || '';
    let score = 0;
    if (key.startsWith('equipment_')) score = scoreBreakdown.equipment[key] || 0;
    else if (key.startsWith('skill_')) score = scoreBreakdown.skills[key] || 0;
    else if (key.startsWith('pet')) score = scoreBreakdown.pets[key] || 0;
    else if (key.startsWith('relic_')) score = scoreBreakdown.relics[key] || 0;
    else if (key.startsWith('relic-element-')) {
      const index = Number(key.replace('relic-element-', ''));
      score = [0, 1, 2, 3].reduce((sum, offset) => sum + (scoreBreakdown.relics[`relic_${(index - 1) * 4 + offset + 1}`] || 0), 0);
    }
    element.textContent = t('target_individual_score', { score });
  });
  const primordialStarInput = document.getElementById('target-primordial_star');
  if (primordialStarInput) primordialStarInput.value = result.derived?.primordialStar || 0;

  const currentSeasonPrimordialStarInput = document.getElementById('primordial-star-current-season');
  if (currentSeasonPrimordialStarInput) currentSeasonPrimordialStarInput.value = result.derived?.primordialStar || 0;

  const totalPrimordialStarInput = document.getElementById('primordial-star-total');
  if (totalPrimordialStarInput) totalPrimordialStarInput.value = result.derived?.primordialStarTotal || 0;

  return result;
}

export function expCalculation(currentLevel, ownedExp, bedExpHourly, targetLevel, bonusHours = 0) {
  return expCalculationFromData({
    cumulativeCostData: state.cumulativeCostData,
    currentLevel,
    ownedExp,
    bedExpHourly,
    targetLevel,
    bonusHours,
  });
}

export function computeEtaToNextLevel(currentLevel, ownedExp, bedExpHourly, bonusHours = 0) {
  const { levelupTs, minutesNeeded, expNeeded } = computeEtaToNextLevelFromData({
    cumulativeCostData: state.cumulativeCostData,
    currentLevel,
    ownedExp,
    bedExpHourly,
    bonusHours,
  });
  return { levelupTs, minutesNeeded, expNeeded };
}

export function computeEtaToTargetLevel(currentLevel, ownedExp, bedExpHourly, targetLevel, bonusHours = 0) {
  return computeEtaToTargetLevelFromData({
    cumulativeCostData: state.cumulativeCostData,
    currentLevel,
    ownedExp,
    bedExpHourly,
    targetLevel,
    bonusHours,
    speedupState: getSpeedupState(),
    speedupHoursPerUse: SPEEDUP_HOURS_PER_USE,
  });
}

export function saveAllInputs() {
  // Lazy-loaded tools may not have mounted their saved fields yet.
  const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  delete data['language-select'];
  document.querySelectorAll('input[type=number], input[type=text], input[type=datetime-local], input[type=checkbox], select')
    .forEach(input => {
      if (!input.id || input.id === 'language-select') return;
      if (input.tagName === 'SELECT' && input.options.length === 0) return;
      // An unvisited hidden layout has no snapshot. A saved blank is intentional.
      if (input.dataset?.targetLevel && input.value === '' && input.closest('.hidden')
        && !Object.hasOwn(data, input.id)) return;
      data[input.id] = input.type === 'checkbox' ? input.checked : input.value;
    });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function loadAllInputs(excludeKeys = []) {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  const data = JSON.parse(raw);
  let migrated = false;
  if (data['relic-ui-mode'] === 'legacy') {
    const relicCounts = Object.entries(data)
      .map(([id, value]) => {
        const match = id.match(/^relic-level-(\d+)$/);
        return match ? { level: Number(match[1]), count: Math.max(0, parseInt(value, 10) || 0) } : null;
      })
      .filter((entry) => entry && entry.count > 0)
      .sort((a, b) => a.level - b.level);
    const totalCount = relicCounts.reduce((sum, entry) => sum + entry.count, 0);
    const equivalent = totalCount === 20 && relicCounts.length <= 2
      && (relicCounts.length < 2 || relicCounts[1].level === relicCounts[0].level + 1);
    if (equivalent && relicCounts.length > 0) {
      data['relic-completed-level'] = String(relicCounts[0].level);
      data['relic-next-progress'] = String(relicCounts.length === 2 ? relicCounts[1].count : 0);
      migrated = true;
    } else if (relicCounts.length > 0) {
      data['relic-legacy-backup'] = Object.fromEntries(relicCounts.map(({ level, count }) => [level, count]));
      data['relic-migration-needs-reentry'] = 'true';
      data['relic-completed-level'] = '';
      data['relic-next-progress'] = '';
    }
    data['relic-ui-mode'] = 'compact';
    migrated = true;
  }
  Object.keys(data).forEach(id => {
    // Language is owned by sxstx_ui_language, never by calculator form snapshots.
    if (id === 'language-select' || excludeKeys.includes(id)) return;
    const n = document.getElementById(id);
    if (!n) return;
    if (n.type === 'checkbox') n.checked = !!data[id];
    else n.value = data[id];
  });
  if (data['relic-migration-needs-reentry'] === 'true') {
    const card = document.getElementById('relic-card');
    if (card && !card.querySelector('[data-relic-migration-notice]')) {
      const notice = document.createElement('p');
      notice.dataset.relicMigrationNotice = 'true';
      notice.dataset.i18n = 'relic_saved_distribution_needs_reentry';
      notice.className = 'text-sm text-amber-700 mt-3';
      notice.textContent = t('relic_saved_distribution_needs_reentry');
      card.appendChild(notice);
    }
  }
  if (migrated || data['relic-migration-needs-reentry'] === 'true') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }
}
