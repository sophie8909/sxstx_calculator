import { renderBootstrapError, runShellBootstrap } from './bootstrap.js';
import { UPGRADE_REPORTS_UPDATED_EVENT } from '../features/contribution/upgrade-schema.js';
import { t } from '../i18n-inline.js';

export function createApplicationLifecycle({
  document, beforeRestart, mountShell, restorePreferences, initializeGlobalContext,
  bindRuntime, initializeActiveFeature,
}) {
  let initialization = null;
  let events;
  let isAppLoading = true;

  function init() {
    if (!initialization) {
      initialization = initializeApplication().finally(() => { initialization = null; });
    }
    return initialization;
  }

  function retryInitialization() {
    return initialization ? initialization.then(init) : init();
  }

  async function initializeApplication() {
    beforeRestart();
    events?.abort();
    events = new AbortController();
    const { signal } = events;
    let containers = null;
    let saved = {};
    let recordControls = null;

    const bootstrap = await runShellBootstrap({
      documentLike: document,
      loadingMessage: t('loading_app_data'),
      onLoadingChange(loading) {
        isAppLoading = loading;
        if (recordControls) recordControls.disabled = loading;
      },
      mountShell() {
        containers = mountShell();
      },
      async restorePreferences() {
        saved = await restorePreferences(containers, signal, (controls) => {
          recordControls = controls;
          recordControls.disabled = isAppLoading;
        });
      },
      initializeGlobalContext: () => initializeGlobalContext(containers, saved),
      onError(error, stage) {
        console.error('[bootstrap]', stage, error);
        renderBootstrapError(document, error, retryInitialization);
      },
      onTimeout(error) {
        console.error('[bootstrap watchdog]', error);
        renderBootstrapError(document, error, retryInitialization);
      },
    });
    if (!bootstrap.ok || !containers) return;
    bindRuntime(containers, signal);
    initializeActiveFeature(containers, saved);
  }

  return { init, retryInitialization, isLoading: () => isAppLoading };
}

export function bindRuntimeEvents({
  window, signal, flushInputUpdates, reload, refreshLanguage, isActiveSeason,
  refreshBedProgressSummary, updateClock,
}) {
  const bedTimer = window.setInterval(refreshBedProgressSummary, 1000);
  const clockTimer = window.setInterval(updateClock, 1000);
  signal.addEventListener('abort', () => {
    window.clearInterval(bedTimer);
    window.clearInterval(clockTimer);
  }, { once: true });
  updateClock();

  function refresh() {
    flushInputUpdates();
    reload();
  }
  window.addEventListener('languagechange', () => {
    flushInputUpdates();
    refreshLanguage();
    reload();
  }, { signal });
  window.addEventListener('sxstx:tool-change', refresh, { signal });
  window.addEventListener(UPGRADE_REPORTS_UPDATED_EVENT, (event) => {
    if (isActiveSeason(event.detail?.season)) refresh();
  }, { signal });
}
