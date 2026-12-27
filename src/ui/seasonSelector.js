import { t } from '../i18n-inline.js';
import { readSavedSeason } from '../services/storageService.js';

export function createSeasonSelector({
  document, signal, state, globalStore, seasonOptions, loadSeasonOptions, fillSeasonSelect,
  flushInputUpdates, readCalculatorData, writeCalculatorData,
  initGlobalContext, initializeActiveFeature, handleSeasonChange,
}) {
  async function restoreSeasonOptions(containers, saved) {
    const select = document.getElementById('season-select');
    try {
      await loadSeasonOptions({ refresh: Boolean(state.seasonUnavailable) });
    } catch {
      state.seasonUnavailable = true;
      select.disabled = true;
      let notice = document.getElementById('season-load-error');
      if (!notice) {
        notice = document.createElement('div');
        notice.id = 'season-load-error';
        notice.className = 'notice-panel notice-panel--warning';
        notice.setAttribute('role', 'alert');
        const context = document.getElementById('context-fields');
        (context || select).after(notice);
      }
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'data-retry-button';
      retry.textContent = t('data_status_retry');
      const message = document.createElement('span');
      message.dataset.i18n = 'season_load_failed';
      message.textContent = t('season_load_failed');
      retry.dataset.i18n = 'data_status_retry';
      notice.replaceChildren(message, retry);
      retry.addEventListener('click', async () => {
        retry.disabled = true;
        flushInputUpdates();
        const latest = readCalculatorData();
        if (!await restoreSeasonOptions(containers, latest)) return;
        globalStore.update({ seasonId: state.seasonId });
        try {
          await initGlobalContext(containers, latest);
        } catch (error) {
          console.warn('[global context]', error);
        }
        initializeActiveFeature(containers, latest);
      }, { once: true, signal });
      return false;
    }
    document.getElementById('season-load-error')?.remove();
    state.seasonUnavailable = false;
    select.disabled = false;
    initSeasonSelector(containers, saved);
    return true;
  }

  function initSeasonSelector(containers, saved = null) {
    const seasonSelector = document.getElementById('season-select');
    if (!seasonSelector) return;

    fillSeasonSelect(seasonSelector);

    const data = saved ?? readCalculatorData();
    const savedSeason = data['season-select'] ?? data.seasonId ?? data.season ?? readSavedSeason();
    const defaultId = seasonOptions[0].id;

    if (savedSeason && seasonOptions.some((s) => s.id === savedSeason)) {
      seasonSelector.value = savedSeason;
      state.seasonId = savedSeason;
    } else {
      seasonSelector.value = defaultId;
      state.seasonId = defaultId;
    }

    seasonSelector.addEventListener('change', async () => {
      flushInputUpdates();
      state.seasonId = seasonSelector.value || state.seasonId || 's2';
      globalStore.update({ seasonId: state.seasonId });

      const latest = readCalculatorData();
      latest['season-select'] = state.seasonId;
      writeCalculatorData(latest);

      await handleSeasonChange(containers);
    }, { signal });
  }

  return restoreSeasonOptions;
}
