export const MAX_UPGRADE_REPORT_ROWS = 20;
export const RELIC_SAND_UNITS = Object.freeze({ white: 1, blue: 5, purple: 25 });
export const UPGRADE_REPORTS_UPDATED_EVENT = 'sxstx:upgrade-reports-updated';

export const UPGRADE_REPORT_TYPES = Object.freeze({
  character: { sheetKey: 'characterUpgradeCosts', fields: ['cost_exp'] },
  skill: { sheetKey: 'skillUpgradeCosts', fields: ['cost_essence'] },
  equipment: { sheetKey: 'equipmentUpgradeCosts', fields: ['cost_stone_ore', 'cost_rola', 'cost_refining_stone'] },
  pet: { sheetKey: 'petUpgradeCosts', fields: ['cost_exp', 'cost_freeze_dried'] },
  relic: { sheetKey: 'relicUpgradeCosts', fields: ['cost_sand', 'cost_rola'], minLevel: 0 },
});
