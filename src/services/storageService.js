import { getLocalRecordStorageKey } from './localRecords.js';

const GLOBAL_CONTEXT_KEY = getLocalRecordStorageKey('sxstxGlobalContext');
export const STORAGE_KEY = getLocalRecordStorageKey('sxstxCalculatorData');

const failures = new Set();
let statusListener;
export function watchStorageFailures(listener) {
  statusListener = listener;
  listener(failures.size > 0);
}

export function hasStorageFailures() {
  return failures.size > 0;
}

// A failed read must never turn a subsequent autosave into a destructive reset.
function createRecordSnapshot(key) {
  let memory = {};
  let unreadable = false;
  let pending = false;
  function status(failed) {
    if (failures.has(key) === failed) return;
    if (failed) failures.add(key);
    else failures.delete(key);
    statusListener?.(failures.size > 0);
  }
  function read() {
    if (!pending && !unreadable) {
      try {
        const raw = localStorage.getItem(key);
        const data = raw == null ? {} : JSON.parse(raw);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid record');
        memory = data;
      } catch {
        unreadable = true;
        status(true);
      }
    }
    return { ...memory };
  }
  function write(data) {
    memory = { ...data };
    if (unreadable) return false;
    try {
      localStorage.setItem(key, JSON.stringify(memory));
      pending = false;
    } catch {
      pending = true;
    }
    status(pending);
    return !pending;
  }
  function clear() {
    try {
      localStorage.removeItem(key);
      memory = {};
      unreadable = pending = false;
      status(false);
      return true;
    } catch {
      status(true);
      return false;
    }
  }
  return { read, write, clear };
}

const contextSnapshot = createRecordSnapshot(GLOBAL_CONTEXT_KEY);
const calculator = createRecordSnapshot(STORAGE_KEY);
export const readCalculatorData = calculator.read;
export const clearCalculatorData = calculator.clear;

export function readSavedSeason() {
  const context = contextSnapshot.read();
  return context.seasonId || context['season-select'];
}

export function writeCalculatorData(data) {
  for (const id of Object.keys(data)) {
    if (/^(?:relay-|field-|upgrade-report-|local-record-|language-select$|theme-select$|visual-theme-select$)/.test(id)) {
      delete data[id];
    }
  }
  return calculator.write(data);
}

export function loadGlobalContext() {
  const current = contextSnapshot.read();
  const legacy = readCalculatorData();
  const legacyServer = current['server-select'] || legacy['server-select'] || legacy.serverId || legacy.server || current.serverName;
  return {
    ...current,
    playerNumber: current.playerNumber || current['player-code-input'] || legacy['player-code-input'] || legacy.playerNumber || legacy.player_number || '',
    serverId: current.serverId || (typeof legacyServer === 'string' && /^\d{7}$/.test(legacyServer) ? legacyServer : ''),
    seasonId: current.seasonId || current['season-select'] || legacy['season-select'] || legacy.seasonId || legacy.season || 's2',
  };
}

export function saveGlobalContext(context) {
  return contextSnapshot.write({
    playerNumber: context.playerNumber,
    playerSuffix: context.playerSuffix,
    serverId: context.serverId,
    serverName: context.serverName,
    realmCode: context.realmCode,
    realm: context.realm,
    world: context.world,
    seasonId: context.seasonId,
    language: context.language,
    theme: context.theme,
    activeTool: context.activeTool,
  });
}
