export function clearResults(window, results) {
  results?.replaceChildren();
  window.dispatchEvent(new CustomEvent('sxstx:results'));
}

export function createRecalculate({
  window, state, isLoading, refreshBedProgressSummary, computeAll, renderResults, saveAllInputs,
}) {
  return function triggerRecalculate(containers) {
    if (isLoading()) return;
    if (state.seasonUnavailable || state.loadedSeason !== state.seasonId) {
      saveAllInputs();
      return;
    }
    refreshBedProgressSummary();
    const payload = computeAll(containers);
    renderResults(containers, payload, state.missingFiles, { cacheFallback: state.cacheFallback });
    window.dispatchEvent(new CustomEvent('sxstx:results', {
      detail: state.missingFiles.length || state.cacheFallback ? null : payload,
    }));
    saveAllInputs();
  };
}
