import { clearCalculatorData, hasStorageFailures, watchStorageFailures } from '../services/storageService.js';
import { mountLocalRecordControls } from '../features/local-records/controls.js';
import { t } from '../i18n-inline.js';

export function bindLocalPreferences(signal, flushInputUpdates) {
  const recordControls = mountLocalRecordControls(document.getElementById('local-record-controls'), {
    beforeSwitch() {
      flushInputUpdates();
      if (hasStorageFailures() && !confirm(t('calculator_storage_switch_warning'))) {
        throw new Error('Unsaved local changes');
      }
    },
  });
  const warning = document.createElement('p');
  warning.id = 'calculator-storage-warning';
  warning.className = 'notice-panel notice-panel--warning';
  warning.setAttribute('role', 'alert');
  warning.dataset.i18n = 'calculator_storage_warning';
  warning.textContent = t('calculator_storage_warning');
  document.getElementById('local-record-controls').append(warning);
  watchStorageFailures((failed) => { warning.hidden = !failed; });

  const clearLocalDataBtn = document.getElementById('clear-local-data-btn');
  clearLocalDataBtn?.addEventListener('click', () => {
    if (confirm(t('confirm_clear_local_data'))) {
      if (!clearCalculatorData()) return;
      alert(t('alert_local_data_cleared'));
      location.reload();
    }
  }, { signal });
  return recordControls;
}
