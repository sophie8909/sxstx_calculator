export const MAX_UPGRADE_REPORT_ROWS = 20;

export const UPGRADE_REPORT_TYPES = Object.freeze({
  character: { sheetKey: 'characterUpgradeCosts', fields: ['cost_exp'] },
  skill: { sheetKey: 'skillUpgradeCosts', fields: ['cost_essence'] },
  equipment: { sheetKey: 'equipmentUpgradeCosts', fields: ['cost_stone_ore', 'cost_rola', 'cost_refining_stone'] },
  pet: { sheetKey: 'petUpgradeCosts', fields: ['cost_exp', 'cost_freeze_dried'] },
});
