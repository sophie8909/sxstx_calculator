export function createFeatureStatus(document, setGlobalDataStatus) {
  function getFeatureStatusTarget(tool) {
    if (tool === 'gift') return document.getElementById('gift-calculator-status');
    if (tool === 'world-rally') return document.getElementById('world-rally-result');
    if (tool === 'equipment') return document.getElementById('fragment-calculator-status');
    return document.getElementById('global-data-status');
  }

  function setFeatureLoading(tool) {
    const target = getFeatureStatusTarget(tool);
    if (!target) return;
    if (tool === 'world-rally') target.innerHTML = '<p class="world-rally-state">Loading World Rally data...</p>';
    else target.textContent = 'Loading feature data...';
  }

  function renderFeatureUnavailable(tool, error, retry) {
    const target = getFeatureStatusTarget(tool) || document.getElementById('global-data-status');
    if (!target) return;
    setGlobalDataStatus('unavailable', `${error?.sheet || 'Required Google data'} is unavailable.`);
    target.replaceChildren();
    const message = document.createElement('span');
    const sheet = error?.sheet ? `${error.sheet} (gid ${error.gid})` : 'Required Google data';
    message.textContent = `${sheet} is unavailable: ${error?.message || 'Unknown error'}`;
    target.appendChild(message);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'data-retry-button';
    button.textContent = 'Retry';
    button.addEventListener('click', retry, { once: true });
    target.appendChild(button);
  }

  return { setFeatureLoading, renderFeatureUnavailable };
}
