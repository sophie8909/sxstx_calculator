import { isValidTargetLevel, TARGET_LEVEL_LIMIT } from '../core/targetLevels.js';
import { t } from '../i18n-inline.js';

export const hiddenTargetLayout = '.target-layout-compact.hidden, .target-layout-detailed.hidden, .target-relic-elements.hidden, .target-relic-individuals.hidden';

export function validateTargetInput(input) {
  const valid = isValidTargetLevel(input.value);
  const message = valid ? '' : t('invalid_target_level', { max: TARGET_LEVEL_LIMIT });
  input.setCustomValidity(message);
  input.setAttribute('aria-invalid', String(!valid));
  const id = input.id + '-error';
  let hint = document.getElementById(id);
  if (!valid && !hint) {
    hint = document.createElement('span');
    hint.className = 'semantic-danger text-sm block';
    hint.id = id;
    hint.setAttribute('role', 'alert');
    input.setAttribute('aria-describedby', id);
    input.after(hint);
  }
  if (hint) {
    hint.textContent = message;
    hint.hidden = valid;
  }
  return valid;
}

export function validateTargetInputs() {
  let valid = true;
  document.querySelectorAll('[data-target-level]').forEach((input) => {
    if (!input.closest(hiddenTargetLayout) && !validateTargetInput(input)) valid = false;
  });
  return valid;
}
