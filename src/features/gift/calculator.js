import { loadSeasonOptions } from '../../services/seasons.js';
import { loadSheetRows } from '../../services/dataService.js';
import { getCurrentLanguage, t } from '../../i18n-inline.js';
import { summaryMetric } from '../../shared/components.js';
import { escapeHtml, parseNumberValue, formatLocalizedNumber } from '../../shared/format.js';
import { parseGiftSheet } from './sheet.js';
import { calculateGiftFavorNeeded, createGiftPlanner, getGiftKingdomLabel } from './planner.js';

let giftRowsCache = null;
let giftKingdoms = [];
let planner = createGiftPlanner(giftKingdoms);

export function hasGiftRows() {
  return Boolean(giftRowsCache);
}

export function clearGiftRows() {
  giftRowsCache = null;
}

function getGiftLevelRows(rows, recipientType = 'partner') {
  const favorKey = recipientType === 'star_god' ? 'star_god_required_favor' : 'partner_required_favor';
  return rows
    .map((row) => ({
      level: parseNumberValue(row.level),
      requiredFavor: parseNumberValue(row[favorKey]),
    }))
    .filter((row) => Number.isFinite(row.level) && row.level > 0 && row.requiredFavor > 0)
    .sort((a, b) => a.level - b.level);
}

function getGiftQualityRows(rows) {
  return rows
    .map((row) => ({
      quality: String(row.quality || '').trim(),
      favor: parseNumberValue(row.favor),
      price: parseNumberValue(row.price),
      categories: row.categories || {},
    }))
    .filter((row) => row.quality && row.favor > 0)
    .sort((a, b) => a.price - b.price || a.favor - b.favor || a.quality.localeCompare(b.quality));
}

async function fetchGiftCalculatorRows() {
  try {
    const [seasons, rows] = await Promise.all([
      loadSeasonOptions(),
      loadSheetRows('gifts'),
    ]);
    const parsed = parseGiftSheet(rows, seasons);
    giftKingdoms = parsed.kingdoms;
    planner = createGiftPlanner(giftKingdoms);
    giftRowsCache = parsed.rows;
  } catch (err) {
    console.warn('[gift calculator] fetch failed', err);
    giftRowsCache = null;
    throw err;
  }

  return giftRowsCache;
}

function getGiftCategoryOptions() {
  return [
    ['daily', t('gift_category_daily')],
    ['flower', t('gift_category_flower')],
    ['book', t('gift_category_book')],
    ['valuables', t('gift_category_valuables')],
  ];
}


const GIFT_RECIPIENT_TYPES = [
  { id: 'partner', labelKey: 'gift_recipient_partner', totalNeededLabelKey: 'gift_partner_total_needed_label' },
  { id: 'star_god', labelKey: 'gift_recipient_star_god', totalNeededLabelKey: 'gift_star_god_total_needed_label' },
];

function getGiftRecipientType(value) {
  return GIFT_RECIPIENT_TYPES.find((type) => type.id === value) || GIFT_RECIPIENT_TYPES[0];
}

function getGiftRowsData(recipientType = 'partner') {
  const rows = giftRowsCache || [];
  return {
    levelRows: getGiftLevelRows(rows, recipientType),
    qualityRows: getGiftQualityRows(rows),
  };
}

const GIFT_CURRENT_LEVEL_BOUNDS = { min: 1, max: 99 };
const GIFT_TARGET_LEVEL_BOUNDS = { min: 1, max: 100 };

function clampGiftLevelInput(input, bounds, fallback) {
  if (!input) return fallback;

  input.min = String(bounds.min);
  input.max = String(bounds.max);
  input.step = '1';

  const rawValue = Number(input.value);
  const fallbackLevel = Number.isInteger(fallback) ? fallback : bounds.min;
  const integerValue = Number.isFinite(rawValue) ? Math.trunc(rawValue) : fallbackLevel;
  const clampedValue = Math.min(bounds.max, Math.max(bounds.min, integerValue));
  input.value = String(clampedValue);
  return clampedValue;
}

function getGiftOwnedGiftRows(qualityRows) {
  return qualityRows
    .slice()
    .sort((a, b) => (
      parseNumberValue(b.price) - parseNumberValue(a.price) ||
      parseNumberValue(b.favor) - parseNumberValue(a.favor) ||
      String(a.quality || '').localeCompare(String(b.quality || ''))
    ))
    .slice(0, 3)
    .flatMap((row) => [1, 2].map((slot) => ({
      ...row,
      slotLabel: `${row.quality} ${slot}`,
    })));
}

function formatGiftNumber(value) {
  if (!Number.isFinite(value)) return '--';
  return formatLocalizedNumber(value, 2);
}

function readGiftKingdomCoins() {
  return new Map(giftKingdoms.map((kingdom) => {
    const value = parseNumberValue(document.getElementById(`gift-coins-${kingdom.id}`)?.value);
    return [kingdom.id, Math.max(0, Math.trunc(value))];
  }));
}

function readOwnedGiftCounts(ownedGiftRows) {
  const counts = new Map();
  ownedGiftRows.forEach((row, index) => {
    const value = parseNumberValue(document.getElementById(`gift-owned-${index}`)?.value);
    counts.set(row.quality, (counts.get(row.quality) || 0) + Math.max(0, Math.trunc(value)));
  });
  return counts;
}

function renderGiftSummaryItem(labelKey, value, options = {}) {
  return summaryMetric({
    label: t(labelKey),
    value,
    ...options,
  });
}

function renderGiftPurchaseTable(purchases) {
  if (!purchases.length) {
    return `<div class="text-sm text-slate-600">${escapeHtml(t('gift_no_purchase_plan'))}</div>`;
  }

  const rows = purchases
    .slice()
    .sort((a, b) => planner.getGiftSourceRank(a) - planner.getGiftSourceRank(b) || a.price - b.price || a.quality.localeCompare(b.quality))
    .map((item) => `
      <tr>
        <td class="gift-table-cell border px-3 py-2 font-semibold">${escapeHtml(item.kingdomLabel)}</td>
        <td class="gift-table-cell border px-3 py-2">${escapeHtml(item.quality)}</td>
        <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.favorPerGift)}</td>
        <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.price)}</td>
        <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.quantity)}</td>
        <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.spent)}</td>
        <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.obtainedFavor)}</td>
      </tr>
    `).join('');

  return `
    <div class="responsive-table gift-table-shell">
      <table class="text-sm border-collapse">
        <thead>
          <tr>
            <th class="gift-table-cell border px-3 py-2 text-left">${escapeHtml(t('gift_table_kingdom'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-left">${escapeHtml(t('gift_table_quality'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_favor'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_price'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_quantity'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_spent'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_obtained'))}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderGiftPlanSection(titleKey, plan, neededFavor) {
  const missingFavor = Number.isFinite(neededFavor) ? Math.max(0, neededFavor - plan.favor) : null;
  const overflowFavor = Number.isFinite(neededFavor) && plan.reachable ? Math.max(0, plan.favor - neededFavor) : null;
  return `
    <div class="space-y-2">
      <h4 class="text-lg font-bold">${escapeHtml(t(titleKey))}</h4>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
        ${renderGiftSummaryItem('gift_obtainable_favor_label', formatGiftNumber(plan.favor), { variant: 'info' })}
        ${renderGiftSummaryItem('gift_missing_favor_label', formatGiftNumber(missingFavor), { variant: missingFavor > 0 ? 'shortage' : 'success' })}
        ${renderGiftSummaryItem('gift_overflow_label', formatGiftNumber(overflowFavor), { variant: 'overflow' })}
        ${renderGiftSummaryItem('gift_total_cost_label', formatGiftNumber(plan.cost))}
      </div>
      ${renderGiftPurchaseTable(plan.purchases)}
    </div>
  `;
}

function renderGiftComparisonTable(results) {
  const body = results.map((item) => `
    <tr>
      <td class="gift-table-cell border px-3 py-2 font-semibold">${escapeHtml(item.quality)}</td>
      <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.favorPerGift)}</td>
      <td class="gift-table-cell border px-3 py-2 text-right">${formatGiftNumber(item.price)}</td>
      <td class="gift-table-cell border px-3 py-2">${escapeHtml(item.kingdoms)}</td>
    </tr>
  `).join('');

  return `
    <div class="responsive-table gift-table-shell">
      <table class="text-sm border-collapse">
        <thead>
          <tr>
            <th class="gift-table-cell border px-3 py-2 text-left">${escapeHtml(t('gift_table_quality'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_favor'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-right">${escapeHtml(t('gift_table_price'))}</th>
            <th class="gift-table-cell border px-3 py-2 text-left">${escapeHtml(t('gift_table_kingdoms'))}</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  `;
}

export function updateGiftCalculatorResult() {
  const result = document.getElementById('gift-calculator-result');
  const purchaseTable = document.getElementById('gift-purchase-table');
  const comparison = document.getElementById('gift-comparison-table');
  const warning = document.getElementById('gift-level-warning');
  if (!result || !purchaseTable || !comparison) return;

  const recipientType = getGiftRecipientType(document.getElementById('gift-recipient-type')?.value);
  const { levelRows, qualityRows } = getGiftRowsData(recipientType.id);
  const currentLevelInput = document.getElementById('gift-current-level');
  const targetLevelInput = document.getElementById('gift-target-level');
  const currentLevel = clampGiftLevelInput(currentLevelInput, GIFT_CURRENT_LEVEL_BOUNDS, GIFT_CURRENT_LEVEL_BOUNDS.min);
  const currentFavor = Math.max(0, Math.trunc(parseNumberValue(document.getElementById('gift-current-favor')?.value)));
  const targetLevel = clampGiftLevelInput(targetLevelInput, GIFT_TARGET_LEVEL_BOUNDS, Math.min(GIFT_TARGET_LEVEL_BOUNDS.max, currentLevel + 1));
  const selectedCategory = document.getElementById('gift-category')?.value || 'daily';
  const { totalNeeded, missingLevels } = calculateGiftFavorNeeded(levelRows, currentLevel, currentFavor, targetLevel);

  if (!levelRows.length || !qualityRows.length) {
    if (warning) {
      warning.classList.add('hidden');
      warning.textContent = '';
    }
    result.innerHTML = `<div class="text-sm text-slate-600">${t('gift_no_data')}</div>`;
    purchaseTable.innerHTML = '';
    comparison.innerHTML = '';
    return;
  }

  if (warning) {
    if (missingLevels.length) {
      warning.textContent = t('gift_missing_level_data', { levels: missingLevels.join(getCurrentLanguage() === 'en' ? ', ' : '、') });
      warning.classList.remove('hidden');
    } else {
      warning.textContent = '';
      warning.classList.add('hidden');
    }
  }

  const coinsByKingdom = readGiftKingdomCoins();
  const ownedGiftRows = getGiftOwnedGiftRows(qualityRows);
  const ownedGiftCounts = readOwnedGiftCounts(ownedGiftRows);
  const canOptimize = Number.isFinite(totalNeeded);
  const minimumOverflowPlan = canOptimize
    ? planner.optimizeGiftPurchases(qualityRows, selectedCategory, coinsByKingdom, ownedGiftCounts, totalNeeded, false)
    : { favor: null, cost: null, purchases: [], reachable: false };
  const ownedFirstPlan = canOptimize
    ? planner.optimizeGiftPurchases(qualityRows, selectedCategory, coinsByKingdom, ownedGiftCounts, totalNeeded, true)
    : { favor: null, cost: null, purchases: [], reachable: false };
  const summaryPlan = minimumOverflowPlan;
  const missingFavor = Number.isFinite(totalNeeded) ? Math.max(0, totalNeeded - summaryPlan.favor) : null;
  const overflowFavor = canOptimize ? (summaryPlan.reachable ? Math.max(0, summaryPlan.favor - totalNeeded) : 0) : null;
  result.innerHTML = [
    renderGiftSummaryItem(recipientType.totalNeededLabelKey, formatGiftNumber(totalNeeded), { variant: 'default' }),
    renderGiftSummaryItem('gift_obtainable_favor_label', formatGiftNumber(summaryPlan.favor), { variant: 'info' }),
    renderGiftSummaryItem('gift_missing_favor_label', formatGiftNumber(missingFavor), { variant: missingFavor > 0 ? 'shortage' : 'success' }),
    renderGiftSummaryItem('gift_total_cost_label', formatGiftNumber(summaryPlan.cost), { variant: 'default' }),
    renderGiftSummaryItem('gift_overflow_label', formatGiftNumber(overflowFavor), { variant: 'overflow' }),
    renderGiftSummaryItem('gift_reachable_label', summaryPlan.reachable ? t('gift_reachable_yes') : t('gift_reachable_no'), {
      variant: summaryPlan.reachable ? 'success' : 'unavailable',
      statusIcon: summaryPlan.reachable ? '?' : '?',
    }),
  ].join('');

  purchaseTable.innerHTML = [
    renderGiftPlanSection('gift_plan_min_overflow_title', minimumOverflowPlan, totalNeeded),
    renderGiftPlanSection('gift_plan_owned_first_title', ownedFirstPlan, totalNeeded),
  ].join('');
  const comparisonResults = qualityRows.map((row) => planner.calculateGiftQualityResult(row, totalNeeded, null));
  comparison.innerHTML = renderGiftComparisonTable(comparisonResults);
}

export async function renderGiftCalculator(saved = {}, isCurrent = () => true) {
  const status = document.getElementById('gift-calculator-status');
  const currentLevelInput = document.getElementById('gift-current-level');
  const targetLevelInput = document.getElementById('gift-target-level');
  const recipientTypeSelect = document.getElementById('gift-recipient-type');
  const categorySelect = document.getElementById('gift-category');
  const currentFavorInput = document.getElementById('gift-current-favor');
  const kingdomCoinsContainer = document.getElementById('gift-kingdom-coins');
  const ownedGiftsContainer = document.getElementById('gift-owned-gifts');
  if (!currentLevelInput || !targetLevelInput || !recipientTypeSelect || !categorySelect || !kingdomCoinsContainer || !ownedGiftsContainer) return;

  if (status) status.textContent = t('gift_loading');
  await fetchGiftCalculatorRows();
  if (!isCurrent()) return;
  const savedRecipientType = getGiftRecipientType(saved['gift-recipient-type']);
  const { levelRows, qualityRows } = getGiftRowsData(savedRecipientType.id);

  recipientTypeSelect.innerHTML = GIFT_RECIPIENT_TYPES
    .map((type) => `<option value="${type.id}">${escapeHtml(t(type.labelKey))}</option>`)
    .join('');
  categorySelect.innerHTML = getGiftCategoryOptions()
    .map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`)
    .join('');
  kingdomCoinsContainer.innerHTML = giftKingdoms.map((kingdom) => {
    const inputId = `gift-coins-${kingdom.id}`;
    return `
      <label class="block min-w-0">
        <span class="block text-sm font-semibold mb-1">${escapeHtml(t('gift_kingdom_coin_label', { kingdom: getGiftKingdomLabel(kingdom) }))}</span>
        <input id="${escapeHtml(inputId)}" type="number" min="0" step="1" class="input-field rounded p-2 w-full text-right" value="0" />
      </label>
    `;
  }).join('');
  const ownedGiftRows = getGiftOwnedGiftRows(qualityRows);
  ownedGiftsContainer.innerHTML = ownedGiftRows.map((row, index) => {
    const inputId = `gift-owned-${index}`;
    return `
      <label class="block min-w-0">
        <span class="block text-sm font-semibold mb-1">${escapeHtml(row.slotLabel || row.quality)}</span>
        <input id="${inputId}" type="number" min="0" step="1" class="input-field rounded p-2 w-full text-right" value="0" />
      </label>
    `;
  }).join('');

  currentLevelInput.disabled = false;
  targetLevelInput.disabled = false;
  recipientTypeSelect.disabled = false;
  categorySelect.disabled = false;

  const defaultCurrentLevel = GIFT_CURRENT_LEVEL_BOUNDS.min;
  const defaultTargetLevel = Math.min(GIFT_TARGET_LEVEL_BOUNDS.max, defaultCurrentLevel + 1);
  const defaults = {
    'gift-current-level': String(defaultCurrentLevel),
    'gift-target-level': String(defaultTargetLevel),
    'gift-recipient-type': savedRecipientType.id,
    'gift-category': 'daily',
  };

  [currentLevelInput, targetLevelInput].forEach((input) => {
    const bounds = input.id === 'gift-current-level' ? GIFT_CURRENT_LEVEL_BOUNDS : GIFT_TARGET_LEVEL_BOUNDS;
    input.min = String(bounds.min);
    input.max = String(bounds.max);
    input.value = saved[input.id] || defaults[input.id] || String(bounds.min);
  });
  giftKingdoms.forEach((kingdom) => {
    const input = document.getElementById(`gift-coins-${kingdom.id}`);
    if (input) input.value = saved[input.id] ?? '0';
  });
  ownedGiftRows.forEach((row, index) => {
    const input = document.getElementById(`gift-owned-${index}`);
    if (input) input.value = saved[input.id] ?? '0';
  });

  [recipientTypeSelect, categorySelect].forEach((select) => {
    const desiredValue = saved[select.id] || defaults[select.id] || '';
    const hasOption = Array.from(select.options).some((option) => option.value === desiredValue);
    if (hasOption) select.value = desiredValue;
  });
  if (currentFavorInput && saved['gift-current-favor'] !== undefined) {
    currentFavorInput.value = saved['gift-current-favor'];
  }

  if (status) {
    status.textContent = levelRows.length && qualityRows.length
      ? t('gift_loaded_status', { levels: levelRows.length, qualities: qualityRows.length })
      : t('gift_no_data');
  }
  updateGiftCalculatorResult();
}
