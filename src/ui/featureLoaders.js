export function createProgressionLoader({
  state, loadDataForSeason, preprocessCostData, loadAllInputs, flushInputUpdates,
  renderAll, bindTooltipLayers, initEquipmentSeasonScore, renderPrimordialRecommendations,
  loadMaterialAvgDefaults, renderMaterialSource, syncDerivedFields, triggerRecalculate,
}) {
  return async ({ containers, saved, isCurrent, retryMissing }) => {
    loadAllInputs([], 'job');
    const costsOnly = retryMissing && state.missingFiles.every((key) => key.endsWith('UpgradeCosts'));
    const applied = await loadDataForSeason(state.seasonId, isCurrent, retryMissing);
    if (!isCurrent() || applied === false) return false;
    preprocessCostData();
    if (!costsOnly) {
      flushInputUpdates();
      renderAll(containers);
      bindTooltipLayers();
      loadAllInputs(['season-select']);
      await Promise.allSettled([
        initEquipmentSeasonScore(saved, isCurrent),
        renderPrimordialRecommendations(isCurrent),
        loadMaterialAvgDefaults(),
      ]);
      if (!isCurrent()) return;
      flushInputUpdates();
      renderMaterialSource(containers);
      loadAllInputs(['season-select']);
      syncDerivedFields();
    }
    triggerRecalculate(containers);
  };
}

export function createEquipmentLoader({
  initEquipmentSeasonScore, initFragmentCalculator, initDungeonFragmentYield,
  updateFragmentFeeRates, updateFragmentCalculator,
}) {
  return async ({ saved, isCurrent }) => {
    await Promise.all([
      initEquipmentSeasonScore(saved, isCurrent),
      initFragmentCalculator(saved, isCurrent),
      initDungeonFragmentYield(saved, isCurrent),
    ]);
    if (!isCurrent()) return;
    updateFragmentFeeRates();
    updateFragmentCalculator();
  };
}

export function createToolLoaders({
  primordial, equipment, renderGiftCalculator, initWorldRally, initTargetTimeControls, updateTargetTimeFormDefaults,
}) {
  return {
    primordial,
    equipment,
    gift: ({ saved, isCurrent }) => renderGiftCalculator(saved, isCurrent),
    'world-rally': () => initWorldRally(),
    async contribution({ containers, isCurrent }) {
      await initTargetTimeControls(containers, isCurrent);
      if (isCurrent()) updateTargetTimeFormDefaults();
    },
  };
}
