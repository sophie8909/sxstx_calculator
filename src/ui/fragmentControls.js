import { t } from '../i18n-inline.js';
import { escapeHtml } from '../shared/format.js';

const FRAGMENT_FEE_RATES = {
  normal: [10, 20, 30, 50, 70],
  discount: [5, 12, 20, 40, 60],
};

export function createFragmentControls({
  document, fetchFragmentRows, filterRowsForCurrentAndPreviousFinal, getFragmentDisplayName, updateFragmentCalculator,
}) {
  function updateFragmentFeeRates(savedRate) {
    const discount = document.getElementById('fragment-discount-fee')?.checked || false;
    const feeSelect = document.getElementById('fragment-fee-rate');
    if (!feeSelect) return;

    const mode = discount ? 'discount' : 'normal';
    const current = String(savedRate ?? feeSelect.value);
    const rates = FRAGMENT_FEE_RATES[mode];
    feeSelect.innerHTML = rates.map((rate) => `<option value="${rate}">${rate}%</option>`).join('');
    feeSelect.value = rates.map(String).includes(current) ? current : String(rates[0]);

    document.querySelectorAll('.fragment-fee-mode-btn').forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  async function initFragmentCalculator(saved = {}, isCurrent = () => true) {
    const select = document.getElementById('fragment-kind');
    const status = document.getElementById('fragment-calculator-status');
    if (!select) return;

    if (status) status.textContent = t('fragment_loading');
    const rows = await fetchFragmentRows();
    if (!isCurrent()) return;
    const visibleRows = filterRowsForCurrentAndPreviousFinal(rows);
    select.innerHTML = visibleRows.map((row) => {
      const index = rows.indexOf(row);
      return `<option value="${index}">${escapeHtml(getFragmentDisplayName(row))}</option>`;
    }).join('');

    if (visibleRows.length === 0) {
      select.innerHTML = `<option value="">${t('fragment_no_current_season_options')}</option>`;
      select.disabled = true;
      if (status) status.textContent = t('fragment_no_current_season_status');
    } else {
      select.disabled = false;
      const savedValue = saved['fragment-kind'];
      const hasSavedOption = Array.from(select.options).some((option) => option.value === savedValue);
      if (hasSavedOption) select.value = savedValue;
      if (status) status.textContent = t('fragment_loaded_status', { count: visibleRows.length });
    }

    updateFragmentFeeRates(saved['fragment-fee-rate']);
    updateFragmentCalculator();
  }

  return { updateFragmentFeeRates, initFragmentCalculator };
}
