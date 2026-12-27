import { loadSheet, loadGameSettings, loadUpgradeCostTablesForSeason, clearDataServiceMemoryCache } from '../../services/dataService.js';
import { buildMaterialDefaults, buildResourceDataForSeason, buildSeasonScoreData, selectSeasonRows } from './seasonData.js';
import { clearTargetSummary, updateTargetSummary } from './targetSummary.js';
import {
  buildCumulativeCostData,
  getCharacterCumulativeExpFromTable,
} from '../../core/upgradeCost.js';
import {
  calculateSeasonScore as calculateSeasonScoreFromData,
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

export { saveAllInputs, loadAllInputs } from './inputSnapshots.js';
export { getCumulative } from '../../core/upgradeCost.js';

export const MAX_LEVEL = 200;
export { STORAGE_KEY } from '../../services/storageService.js';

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


export function preprocessCostData() {
  state.cumulativeCostData = buildCumulativeCostData(state.gameData);
}

export function clearRemoteDataMemoryCaches() {
  clearDataServiceMemoryCache();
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
  const previous = retryMissing && state.loadedSeason === seasonId ? state.gameData : {};
  const loadSupplement = async (key, sheetKey, build) => {
    try {
      const rows = await loadSheet(sheetKey, { isCurrent: active });
      const selected = selectSeasonRows(rows, seasonId);
      next[key] = build(selected, seasonId);
    } catch {
      missingFiles.push(key);
    }
  };
  try {
    const [settings, gameData] = await Promise.all([
      loadGameSettings({ isCurrent: active }),
      loadUpgradeCostTablesForSeason(seasonId, { previous, missingFiles, isCurrent: active }),
      loadSupplement('resource', 'resources', buildResourceDataForSeason),
      loadSupplement('seasonScore', 'seasonScore', buildSeasonScoreData),
    ]);
    if (!active()) return false;
    next.gameData = gameData;
    applyGameSettings(settings);
    Object.assign(state, next, { loadedSeason: seasonId });
    return true;
  } catch (error) {
    if (active()) throw error;
    return false;
  }
}

export async function loadMaterialAvgDefaults() {
  Object.assign(state, buildMaterialDefaults(state.resource || {}));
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
    clearTargetSummary(document);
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

  updateTargetSummary(document, targets, result, state);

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
