import { readCalculatorData } from '../services/storageService.js';
import { loadAllInputs, saveAllInputs } from '../features/progression/inputSnapshots.js';
import { convertTargetLayout, convertRelicLayout } from '../core/targetLayouts.js';
import { renderTargetLevels } from './view.js';
import { validateTargetInputs } from './targetValidation.js';

function readTargetDomValues() {
  const saved = readCalculatorData();
  const values = {};
  document.querySelectorAll('[data-target-level]').forEach((input) => {
    if (input.value !== '' || Object.hasOwn(saved, input.id) || !input.closest('.hidden')) {
      values[input.id] = input.value;
    }
  });
  return values;
}

function applyTargetDomValues(values) {
  Object.entries(values).forEach(([id, value]) => {
    const input = document.getElementById(id);
    if (input) input.value = value;
  });
}

export function createTargetActions(containers, triggerRecalculate) {
  function switchTargetLayout(nextMode) {
    const layoutSelect = document.getElementById('target-level-layout-mode');
    const currentMode = layoutSelect?.value || 'compact';
    if (!layoutSelect || currentMode === nextMode) return;
    const relicMode = document.getElementById('target-relic-layout-mode')?.value || 'element';
    const values = convertTargetLayout(readTargetDomValues(), currentMode, nextMode, relicMode);
    applyTargetDomValues(values);
    layoutSelect.value = nextMode;
    saveAllInputs();
    renderTargetLevels(containers.targetLevels);
    loadAllInputs(['season-select']);
    triggerRecalculate(containers);
  }

  function switchTargetRelicLayout(nextMode) {
    const relicSelect = document.getElementById('target-relic-layout-mode');
    const currentMode = relicSelect?.value || 'element';
    if (!relicSelect || currentMode === nextMode) return;
    const values = convertRelicLayout(readTargetDomValues(), currentMode, nextMode);
    applyTargetDomValues(values);
    relicSelect.value = nextMode;
    saveAllInputs();
    renderTargetLevels(containers.targetLevels);
    loadAllInputs(['season-select']);
    triggerRecalculate(containers);
  }

  function applyAll() {
    if (!validateTargetInputs()) return;
    if (document.getElementById('target-level-layout-mode')?.value === 'compact') {
      const values = readTargetDomValues();
      applyTargetDomValues(convertTargetLayout(values, 'compact', 'detailed', 'element', { applyAll: true }));
    }
    triggerRecalculate(containers);
  }
  return { switchTargetLayout, switchTargetRelicLayout, applyAll };
}
