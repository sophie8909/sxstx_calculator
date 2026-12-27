import { loadSeasonOptions, fillSeasonSelect } from '../services/seasons.js';
import { getSheetDefinition } from '../services/sheetRegistry.js';
import { CACHE_FALLBACK_EVENT, CACHE_UPDATED_EVENT } from '../services/dataCache.js';
import { readCalculatorData } from '../services/storageService.js';
import { saveAllInputs } from '../features/progression/inputSnapshots.js';
import { hasGiftRows, clearGiftRows, renderGiftCalculator } from '../features/gift/calculator.js';

export function bindDataCacheHandlers({
  window, document, signal, containers, state, globalStore, setGlobalDataStatus, triggerRecalculate, initGlobalContext,
}) {
  window.addEventListener(CACHE_FALLBACK_EVENT, (event) => {
    if (event.detail?.isCurrent?.() === false) return;
    state.cacheFallback = true;
    const sheet = event.detail?.sheet || 'Google data';
    if (state.seasonUnavailable || state.missingFiles.length) return;
    setGlobalDataStatus('stale', `${sheet} refresh failed; showing cached data.`);
    if (containers?.results && globalStore.getState().activeTool === 'primordial') triggerRecalculate(containers);
  }, { signal });

  window.addEventListener(CACHE_UPDATED_EVENT, async (event) => {
    if (event.detail?.isCurrent?.() === false) return;
    if (Number(event.detail?.gid) === getSheetDefinition('seasonScore').gid) {
      try {
        await loadSeasonOptions();
        const select = document.getElementById('season-select');
        fillSeasonSelect(select);
        if (select?.value && select.value !== state.seasonId) {
          select.dispatchEvent(new Event('change'));
        }
      } catch (error) {
        setGlobalDataStatus('error', error.message);
        return;
      }
    }
    if (globalStore.getState().activeTool === 'gift' && hasGiftRows() && (
      Number(event.detail?.gid) === getSheetDefinition('seasonScore').gid ||
      Number(event.detail?.gid) === getSheetDefinition('gifts').gid
    )) {
      saveAllInputs('gift');
      clearGiftRows();
      try {
        await renderGiftCalculator(readCalculatorData());
      } catch (error) {
        setGlobalDataStatus('error', error.message);
        return;
      }
    }
    const sheet = event.detail?.sheet || 'Google data';
    if (!state.seasonUnavailable && !state.missingFiles.length) setGlobalDataStatus('ready', sheet + ' refreshed.');
    const serverGids = new Set([
      getSheetDefinition('servers').gid,
      getSheetDefinition('serverSubmissions').gid,
    ]);
    if (serverGids.has(Number(event.detail?.gid))) {
      const saved = readCalculatorData();
      void initGlobalContext(containers, saved).catch((error) => {
        console.error('[server data refresh]', error);
      });
    }
  }, { signal });
}
