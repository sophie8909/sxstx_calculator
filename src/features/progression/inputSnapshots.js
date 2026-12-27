import { readCalculatorData, writeCalculatorData } from '../../services/storageService.js';
import { t } from '../../i18n-inline.js';

function calculatorFields(tool) {
  const panelId = {
    primordial: 'calculator-page-content',
    equipment: 'fragment-calculator-panel',
    gift: 'gift-calculator-panel',
  }[tool];
  const panel = panelId && document.getElementById(panelId);
  const fields = panel ? [...panel.querySelectorAll(
    'input[type=number], input[type=text], input[type=datetime-local], input[type=checkbox], select'
  )] : [];
  if (tool === 'equipment' || tool === 'job') {
    const job = document.getElementById('job-select');
    if (job) fields.push(job);
  }
  // The time controls and shared player, server and season have dedicated writers.
  return fields.filter(({ id }) => id && !id.startsWith('target-time-'));
}

export function saveAllInputs(tool = 'primordial') {
  const data = readCalculatorData();
  for (const input of calculatorFields(tool)) {
    if (input.tagName === 'SELECT' && (!input.options.length || input.disabled)) continue;
    // An unvisited hidden layout has no snapshot. A saved blank is intentional.
    if (input.dataset?.targetLevel && input.value === '' && input.closest('.hidden')
      && !Object.hasOwn(data, input.id)) continue;
    data[input.id] = input.type === 'checkbox' ? input.checked : input.value;
  }
  return writeCalculatorData(data);
}

export function loadAllInputs(excludeKeys = [], tool = 'primordial') {
  const data = readCalculatorData();
  let migrated = false;
  if (tool === 'primordial' && data['relic-ui-mode'] === 'legacy') {
    const relicCounts = Object.entries(data)
      .map(([id, value]) => {
        const match = id.match(/^relic-level-(\d+)$/);
        return match ? { level: Number(match[1]), count: Math.max(0, parseInt(value, 10) || 0) } : null;
      })
      .filter((entry) => entry && entry.count > 0)
      .sort((a, b) => a.level - b.level);
    const totalCount = relicCounts.reduce((sum, entry) => sum + entry.count, 0);
    const equivalent = totalCount === 20 && relicCounts.length <= 2
      && (relicCounts.length < 2 || relicCounts[1].level === relicCounts[0].level + 1);
    if (equivalent && relicCounts.length > 0) {
      data['relic-completed-level'] = String(relicCounts[0].level);
      data['relic-next-progress'] = String(relicCounts.length === 2 ? relicCounts[1].count : 0);
    } else if (relicCounts.length > 0) {
      data['relic-legacy-backup'] = Object.fromEntries(relicCounts.map(({ level, count }) => [level, count]));
      data['relic-migration-needs-reentry'] = 'true';
      data['relic-completed-level'] = '';
      data['relic-next-progress'] = '';
    }
    data['relic-ui-mode'] = 'compact';
    migrated = true;
  }
  for (const input of calculatorFields(tool)) {
    const { id } = input;
    if (!Object.hasOwn(data, id) || excludeKeys.includes(id)) continue;
    if (input.type === 'checkbox') input.checked = !!data[id];
    else input.value = data[id];
  }
  if (tool === 'primordial' && data['relic-migration-needs-reentry'] === 'true') {
    const card = document.getElementById('relic-card');
    if (card && !card.querySelector('[data-relic-migration-notice]')) {
      const notice = document.createElement('p');
      notice.dataset.relicMigrationNotice = 'true';
      notice.dataset.i18n = 'relic_saved_distribution_needs_reentry';
      notice.className = 'text-sm text-amber-700 mt-3';
      notice.textContent = t('relic_saved_distribution_needs_reentry');
      card.appendChild(notice);
    }
  }
  if (migrated) writeCalculatorData(data);
}
