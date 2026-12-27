// Calculation safeguard, independent of game rules and available sheet rows.
export const TARGET_LEVEL_LIMIT = 10000;

export function isValidTargetLevel(value) {
  if (value === '' || value == null) return true;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return false;
  const level = Number(value);
  return Number.isSafeInteger(level) && level >= 0 && level <= TARGET_LEVEL_LIMIT;
}

export function assertTargetLevel(value) {
  if (!isValidTargetLevel(value)) throw new RangeError('Invalid target level');
}
