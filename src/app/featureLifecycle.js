import { readToolFromLocation } from './router.js';
import { clearResults } from '../ui/resultSync.js';
import { t } from '../i18n-inline.js';

export function createFeatureLifecycle({
  window, state, globalStore, loadAllInputs, readCalculatorData, clearRemoteDataMemoryCaches,
  setGlobalDataStatus, setFeatureLoading, renderFeatureUnavailable, loaders,
  initTargetTimeControls, updateTargetTimeFormDefaults,
}) {
  let activeFeatureGeneration = 0;
  let hasCompletedInitialLoad = false;

  function captureCurrent() {
    const generation = activeFeatureGeneration;
    const seasonId = state.seasonId;
    return () => generation === activeFeatureGeneration && seasonId === state.seasonId;
  }

  function beginRequest() {
    activeFeatureGeneration++;
    return captureCurrent();
  }

  async function initializeActiveFeature(containers, saved = {}, { refresh = false, retryMissing = false } = {}) {
    const tool = globalStore.getState().activeTool || readToolFromLocation(window.location);
    const isCurrent = beginRequest();
    if (state.seasonUnavailable && tool === 'primordial') {
      loadAllInputs(['season-select']);
      setGlobalDataStatus('unavailable', t('season_load_failed'));
      return;
    }
    clearResults(window);
    setFeatureLoading(tool);
    if (refresh) clearRemoteDataMemoryCaches();

    try {
      loadAllInputs([], tool);
      const applied = await loaders[tool]({ containers, saved, isCurrent, retryMissing });
      if (!isCurrent() || applied === false) return;
      hasCompletedInitialLoad = true;
      if (state.seasonUnavailable || (tool === 'primordial' && state.missingFiles.length)) {
        setGlobalDataStatus('unavailable', t('data_status_unavailable'));
        return;
      }
      setGlobalDataStatus(
        state.cacheFallback ? 'stale' : 'ready',
        state.cacheFallback ? t('cache_fallback_notice') : t('data_status_ready')
      );
    } catch (error) {
      if (!isCurrent()) return;
      console.error('[feature initialization]', tool, error);
      renderFeatureUnavailable(tool, error, () => initializeActiveFeature(containers, saved, { refresh: true }));
    }
  }

  async function handleSeasonChange(containers) {
    state.cacheFallback = false;
    clearResults(window, containers.results);
    setGlobalDataStatus('loading', t('data_status_loading'));
    const isCurrent = beginRequest();
    const seasonId = state.seasonId;
    await initTargetTimeControls(containers, isCurrent).catch((error) => {
      if (isCurrent()) console.warn('[season presets]', error);
    });
    if (!isCurrent()) return;
    await initializeActiveFeature(containers, readCalculatorData());
    if (state.seasonId === seasonId) updateTargetTimeFormDefaults();
  }

  return {
    initializeActiveFeature, handleSeasonChange, captureCurrent,
    hasCompletedInitialLoad: () => hasCompletedInitialLoad,
    invalidate() { activeFeatureGeneration++; },
  };
}
