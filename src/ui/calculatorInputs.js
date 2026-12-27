import { readCalculatorData, writeCalculatorData } from '../services/storageService.js';

export function createInputQueue(timers = globalThis) {
  const pendingInputUpdates = new Map();
  let inputUpdateTimer = null;

  function flushInputUpdates() {
    timers.clearTimeout(inputUpdateTimer);
    inputUpdateTimer = null;
    const updates = [...pendingInputUpdates.values()];
    pendingInputUpdates.clear();
    updates.forEach((update) => update());
  }

  function queueInputUpdate(feature, update) {
    pendingInputUpdates.set(feature, update);
    timers.clearTimeout(inputUpdateTimer);
    inputUpdateTimer = timers.setTimeout(flushInputUpdates, 120);
  }

  return { flushInputUpdates, queueInputUpdate };
}

function isCalculatorInput(input) {
  return Boolean(input?.id && (
    input.id === 'job-select'
    || input.closest('#calculator-page-content, #fragment-calculator-panel, #gift-calculator-panel')
  ));
}

export function bindCalculatorInputs({
  document, window, signal, isLoading, queue, saveAllInputs,
  mirrorCompactCurrentLevelInput, markTargetRecommendationCustom, syncDerivedInputs,
  updateEquipmentSeasonScore, updateFragmentCalculator, updateGiftCalculatorResult,
  updateFragmentFeeRates, updateDungeonFragmentYield, initEquipmentSeasonScore,
  recalculate, selectRecommendation,
}) {
  const { flushInputUpdates, queueInputUpdate } = queue;
  const equipment = () => { updateEquipmentSeasonScore(); saveAllInputs('equipment'); };
  const fragment = () => { updateFragmentCalculator(); saveAllInputs('equipment'); };
  const gift = () => { updateGiftCalculatorResult(); saveAllInputs('gift'); };

  const inputValues = new WeakMap();
  const valueOf = (input) => input.type === 'checkbox' ? input.checked : input.value;

  document.addEventListener('input', (e) => {
    if (isLoading()) return;
    const t = e.target;
    if (t.tagName !== 'INPUT' || t.type === 'checkbox' || !isCalculatorInput(t)) return;
    inputValues.set(t, valueOf(t));
    mirrorCompactCurrentLevelInput(t);
    if (t.id.startsWith('equipment-season-')) {
      queueInputUpdate('equipment', equipment);
      return;
    }
    if (t.id.startsWith('fragment-')) {
      queueInputUpdate('fragment', fragment);
      return;
    }
    if (t.id.startsWith('gift-')) {
      queueInputUpdate('gift', gift);
      return;
    }
    markTargetRecommendationCustom(t);
    syncDerivedInputs(t);
    queueInputUpdate('primordial', recalculate);
  }, { signal });

  document.addEventListener('change', (e) => {
    if (isLoading()) return;
    const t = e.target;
    if (!['INPUT', 'SELECT'].includes(t.tagName) || !isCalculatorInput(t)) return;
    if (t.id === 'relic-completed-level' || t.id === 'relic-next-progress') {
      const saved = readCalculatorData();
      delete saved['relic-migration-needs-reentry'];
      writeCalculatorData(saved);
      document.querySelector('[data-relic-migration-notice]')?.remove();
    }
    const alreadyUpdated = t.tagName === 'INPUT' && inputValues.has(t) && inputValues.get(t) === valueOf(t);
    flushInputUpdates();
    if (alreadyUpdated) return;
    if (t.id === 'job-select') {
      saveAllInputs('job');
      void initEquipmentSeasonScore(readCalculatorData());
      return;
    }
    if (t.id.startsWith('equipment-season-')) {
      equipment();
      return;
    }
    if (t.id.startsWith('fragment-')) {
      if (t.id === 'fragment-discount-fee') updateFragmentFeeRates();
      if (t.id === 'fragment-dungeon-select') updateDungeonFragmentYield();
      fragment();
      return;
    }
    if (t.id.startsWith('gift-')) {
      gift();
      return;
    }
    if (t.tagName === 'INPUT') markTargetRecommendationCustom(t);
    if (t.id === 'target-recommendation-type') {
      saveAllInputs();
      selectRecommendation(t.value);
      return;
    }
    syncDerivedInputs(t);
    recalculate();
  }, { signal });

  window.addEventListener('pagehide', flushInputUpdates, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushInputUpdates();
  }, { signal });
}

export function bindCalculatorClicks({
  document, signal, isLoading, flushInputUpdates, targets, switchCurrentLevelLayout,
  enableLevelUpNotifications, enableTargetLevelCalendar, enableNextSeasonExpHoardCalendar,
  openExpRequiredFormInterface, selectFeeMode, retryMissing,
}) {
  document.addEventListener('click', (e) => {
    if (isLoading()) {
      e.preventDefault();
      return;
    }

    flushInputUpdates();
    const characterExpAction = e.target.closest(
      '#enable-levelup-notify-btn, #enable-target-notify-btn, #enable-hoard-exp-notify-btn, #open-exp-required-form-btn'
    );
    if (characterExpAction) {
      e.preventDefault();
      if (characterExpAction.id === 'enable-levelup-notify-btn') enableLevelUpNotifications();
      if (characterExpAction.id === 'enable-target-notify-btn') enableTargetLevelCalendar();
      if (characterExpAction.id === 'enable-hoard-exp-notify-btn') enableNextSeasonExpHoardCalendar();
      if (characterExpAction.id === 'open-exp-required-form-btn') openExpRequiredFormInterface(e);
      return;
    }

    const feeButton = e.target.closest('.fragment-fee-mode-btn');
    if (feeButton) {
      const checkbox = document.getElementById('fragment-discount-fee');
      if (!checkbox) return;

      checkbox.checked = feeButton.dataset.mode === 'discount';
      selectFeeMode();
      return;
    }

    const currentLayoutButton = e.target.closest('.current-layout-mode-btn');
    if (currentLayoutButton) {
      switchCurrentLevelLayout(currentLayoutButton.dataset.category, currentLayoutButton.dataset.mode);
      return;
    }

    const retry = e.target.closest('#retry-missing-data');
    if (retry) {
      retry.disabled = true;
      retryMissing();
      return;
    }

    if (e.target.closest('#target-apply-all')) {
      targets.applyAll();
      return;
    }

    const targetLayoutButton = e.target.closest('.target-layout-mode-btn');
    if (targetLayoutButton) {
      targets.switchTargetLayout(targetLayoutButton.dataset.mode);
      return;
    }

    const targetRelicButton = e.target.closest('.target-relic-mode-btn');
    if (targetRelicButton) {
      targets.switchTargetRelicLayout(targetRelicButton.dataset.mode);
      return;
    }

  }, { signal });
}
