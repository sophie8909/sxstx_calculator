import { calculateSeasonScoreBreakdown } from '../../core/calculator.js';
import { t } from '../../i18n-inline.js';

export function clearTargetSummary(document) {
  document.querySelectorAll('[data-target-score-for], #target-char-reachable-level').forEach((node) => {
    node.textContent = '--';
  });
  for (const id of ['target-primordial_star', 'primordial-star-current-season', 'primordial-star-total']) {
    const field = document.getElementById(id);
    if (field) field.value = '';
  }
}

export function updateTargetSummary(document, targets, result, state) {
  const reachableEl = document.getElementById('target-char-reachable-level');
  if (reachableEl) {
    const value = state.cumulativeCostData.character?.length && result.derived?.reachableLevel > 0 ? result.derived.reachableLevel : '--';
    reachableEl.textContent = t('reachable_label', { value });
  }

  const scoreBreakdown = calculateSeasonScoreBreakdown(targets, state.seasonScore, state.seasonId);
  document.querySelectorAll('[data-target-score-for]').forEach((element) => {
    const key = element.dataset.targetScoreFor || '';
    let score = 0;
    if (key.startsWith('equipment_')) score = scoreBreakdown.equipment[key] || 0;
    else if (key.startsWith('skill_')) score = scoreBreakdown.skills[key] || 0;
    else if (key.startsWith('pet')) score = scoreBreakdown.pets[key] || 0;
    else if (key.startsWith('relic_')) score = scoreBreakdown.relics[key] || 0;
    else if (key.startsWith('relic-element-')) {
      const index = Number(key.replace('relic-element-', ''));
      score = [0, 1, 2, 3].reduce((sum, offset) => sum + (scoreBreakdown.relics[`relic_${(index - 1) * 4 + offset + 1}`] || 0), 0);
    }
    element.textContent = t('target_individual_score', { score });
  });
  const primordialStarInput = document.getElementById('target-primordial_star');
  if (primordialStarInput) primordialStarInput.value = result.derived?.primordialStar || 0;

  const currentSeasonPrimordialStarInput = document.getElementById('primordial-star-current-season');
  if (currentSeasonPrimordialStarInput) currentSeasonPrimordialStarInput.value = result.derived?.primordialStar || 0;

  const totalPrimordialStarInput = document.getElementById('primordial-star-total');
  if (totalPrimordialStarInput) totalPrimordialStarInput.value = result.derived?.primordialStarTotal || 0;
}
