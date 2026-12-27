export function selectSeasonRows(rows, seasonId) {
  // Legacy formulas expect numeric blanks as zero. Keep the shared sheet intact.
  return rows.filter((row) => !row.season || row.season === seasonId)
    .map((row) => Object.fromEntries(Object.entries(row).map(([field, value]) =>
      [field, field !== 'season' && value === '' ? 0 : value])));
}

export function buildSeasonScoreData(rows) {
  const result = {};
  rows.forEach((r) => {
    result[r.season] = r;
  });
  return result;
}

export function buildResourceDataForSeason(rows, seasonId) {
  const resourceData = {};

  rows.forEach((r) => {
    const season = String(r.season || '').toLowerCase();
    if (season && season !== seasonId.toLowerCase()) return;

    const resKey = String(r.resource || '').trim();
    const typeKey = String(r.type || '').toLowerCase(); // dungeon / explore / store
    if (!resKey || !typeKey) return;

    if (!resourceData[typeKey]) resourceData[typeKey] = {};
    resourceData[typeKey][resKey] = r;
  });
  return resourceData;
}

export function buildMaterialDefaults(resourceData) {
  const empty = () => ({ dungeon: {}, explore: {}, bond: {}, store: {} });
  const materialAvgDefaults = empty();
  const materialRolaCostDefaults = empty();
  const materialPowerCostDefaults = empty();
  for (const [key, materials] of Object.entries(resourceData)) {
    const source = key.toLowerCase();
    if (!Object.hasOwn(materialAvgDefaults, source)) continue;
    for (const [material, row] of Object.entries(materials)) {
      for (const [field, defaults] of [
        ['avg_defaults', materialAvgDefaults],
        ['rola_cost', materialRolaCostDefaults],
        ['power_cost', materialPowerCostDefaults],
      ]) {
        const value = Number(row[field]);
        if (Number.isFinite(value)) defaults[source][material] = value;
      }
    }
  }
  return { materialAvgDefaults, materialRolaCostDefaults, materialPowerCostDefaults };
}
