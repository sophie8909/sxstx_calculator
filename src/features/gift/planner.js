import { parseNumberValue } from '../../shared/format.js';
import { t } from '../../i18n-inline.js';

export function calculateGiftFavorNeeded(levelRows, currentLevel, currentFavor, targetLevel) {
  if (!levelRows.length || targetLevel <= currentLevel) {
    return { totalNeeded: 0, missingLevels: [] };
  }

  const levelMap = new Map(levelRows.map((row) => [row.level, row.requiredFavor]));
  const missingLevels = [];
  let total = 0;
  for (let level = currentLevel; level < targetLevel; level += 1) {
    const required = levelMap.get(level);
    if (!Number.isFinite(required)) {
      missingLevels.push(level);
      continue;
    }
    if (level === currentLevel) {
      total += Math.max(0, required - currentFavor);
    } else {
      total += required;
    }
  }

  return {
    totalNeeded: missingLevels.length ? null : total,
    missingLevels,
  };
}

export function getGiftKingdomLabel(kingdom) {
  return kingdom.name || t(kingdom.labelKey);
}

export function createGiftPlanner(giftKingdoms) {
  function getGiftAvailableKingdoms(row, category) {
    const candidateRows = category ? getGiftKingdomRowsByCategory(String(row?.categories?.[category] || '')) : getGiftAvailableKingdomRowsAll(row);
    return candidateRows.length
      ? candidateRows.map((kingdom) => getGiftKingdomLabel(kingdom)).join(', ')
      : t('gift_no_available_kingdoms');
  }

  function getGiftKingdomRowsByCategory(value) {
    const names = String(value || '').split('、').map((name) => name.trim()).filter(Boolean);
    if (!names.length) return [];

    return giftKingdoms
      .map((kingdom, fallbackRank) => {
        const aliasRanks = kingdom.aliases
          .map((alias) => names.indexOf(alias))
          .filter((rank) => rank >= 0);
        if (!aliasRanks.length) return null;
        return {
          ...kingdom,
          sourceRank: Math.min(...aliasRanks) * giftKingdoms.length + fallbackRank,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.sourceRank - b.sourceRank);
  }

  function getGiftAvailableKingdomRowsAll(row) {
    const rowsByKingdom = new Map();
    const categories = row?.categories || {};

    Object.values(categories).forEach((value) => {
      getGiftKingdomRowsByCategory(value).forEach((kingdom) => {
        const existing = rowsByKingdom.get(kingdom.id);
        if (!existing || kingdom.sourceRank < existing.sourceRank) {
          rowsByKingdom.set(kingdom.id, kingdom);
        }
      });
    });

    return [...rowsByKingdom.values()].sort((a, b) => a.sourceRank - b.sourceRank);
  }

  function calculateGiftQualityResult(row, totalNeeded, category) {
    const favorPerGift = parseNumberValue(row?.favor);
    const canCalculateQuantity = Number.isFinite(totalNeeded) && totalNeeded >= 0;
    const giftsNeeded = canCalculateQuantity && favorPerGift > 0 ? Math.ceil(totalNeeded / favorPerGift) : null;
    const totalCost = giftsNeeded === null ? null : giftsNeeded * parseNumberValue(row?.price);
    const overflowFavor = giftsNeeded === null ? null : Math.max(0, giftsNeeded * favorPerGift - totalNeeded);
    return {
      quality: row?.quality || '',
      favorPerGift,
      price: parseNumberValue(row?.price),
      giftsNeeded,
      totalCost,
      overflowFavor,
      kingdoms: getGiftAvailableKingdoms(row, category),
    };
  }

  function getAvailableGiftKingdoms(row, category) {
    return getGiftKingdomRowsByCategory(row?.categories?.[category]);
  }

  function getGiftSourceRank(source) {
    if (source?.kingdomId === 'owned' || source === 'owned') return -1;
    if (Number.isFinite(source?.sourceRank)) return source.sourceRank;
    const kingdomId = source?.kingdomId || source;
    const index = giftKingdoms.findIndex((kingdom) => kingdom.id === kingdomId);
    return index >= 0 ? index : giftKingdoms.length;
  }

  function getGiftPlanMetrics(plan) {
    const purchases = plan?.purchases || [];
    const paidPurchases = purchases.filter((purchase) => purchase.kingdomId !== 'owned');
    const paidLocations = new Set(paidPurchases.map((purchase) => purchase.kingdomId));
    const sourceSignature = [...paidLocations]
      .map((kingdomId) => getGiftSourceRank(purchases.find((purchase) => purchase.kingdomId === kingdomId) || kingdomId))
      .sort((a, b) => a - b)
      .map((rank) => String(rank).padStart(2, '0'))
      .join('|');

    return {
      paidGiftCount: paidPurchases.reduce((sum, purchase) => sum + purchase.quantity, 0),
      paidLocationCount: paidLocations.size,
      cost: plan?.cost || 0,
      totalGiftCount: plan?.gifts || 0,
      sourceSignature,
    };
  }

  function compareGiftMetricValues(left, right) {
    if (left.cost !== right.cost) return left.cost < right.cost ? -1 : 1;
    if (left.paidGiftCount !== right.paidGiftCount) return left.paidGiftCount < right.paidGiftCount ? -1 : 1;
    if (left.paidLocationCount !== right.paidLocationCount) return left.paidLocationCount < right.paidLocationCount ? -1 : 1;
    if (left.sourceSignature !== right.sourceSignature) return left.sourceSignature.localeCompare(right.sourceSignature);
    if (left.totalGiftCount !== right.totalGiftCount) return left.totalGiftCount < right.totalGiftCount ? -1 : 1;
    return 0;
  }

  function compareGiftPlanState(a, b) {
    if (!b) return a;
    if (!a) return b;
    return compareGiftMetricValues(getGiftPlanMetrics(a), getGiftPlanMetrics(b)) <= 0 ? a : b;
  }

  function addGiftPurchase(purchases, option, quantity) {
    if (quantity <= 0) return purchases;
    const next = purchases.map((purchase) => ({ ...purchase }));
    const existing = next.find((purchase) => purchase.kingdomId === option.kingdom.id && purchase.quality === option.quality);
    if (existing) {
      existing.quantity += quantity;
      existing.spent += option.price * quantity;
      existing.obtainedFavor += option.favor * quantity;
    } else {
      next.push({
        kingdomId: option.kingdom.id,
        kingdomLabel: getGiftKingdomLabel(option.kingdom),
        quality: option.quality,
        favorPerGift: option.favor,
        price: option.price,
        sourceRank: getGiftSourceRank(option.kingdom),
        quantity,
        spent: option.price * quantity,
        obtainedFavor: option.favor * quantity,
      });
    }
    return next;
  }

  function buildGiftPurchaseOptions(qualityRows, category, coinsByKingdom) {
    const options = [];
    qualityRows.forEach((row) => {
      const favor = Math.trunc(parseNumberValue(row.favor));
      const price = Math.trunc(parseNumberValue(row.price));
      if (!row.quality || favor <= 0 || price <= 0) return;

      getAvailableGiftKingdoms(row, category).forEach((kingdom) => {
        const budget = coinsByKingdom.get(kingdom.id) || 0;
        const maxCount = Math.floor(budget / price);
        if (maxCount <= 0) return;
        options.push({
          kingdom,
          quality: row.quality,
          favor,
          price,
          maxCount,
        });
      });
    });
    return options;
  }

  function buildOwnedGiftOptions(qualityRows, ownedGiftCounts) {
    return qualityRows
      .map((row) => ({
        kingdom: { id: 'owned', labelKey: 'gift_owned_source_label' },
        quality: row.quality,
        favor: Math.trunc(parseNumberValue(row.favor)),
        price: 0,
        maxCount: ownedGiftCounts.get(row.quality) || 0,
      }))
      .filter((option) => option.quality && option.favor > 0 && option.maxCount > 0);
  }

  function optimizeGiftKingdomOptions(options, favorCap, budget) {
    let states = new Map([[0, { favor: 0, cost: 0, gifts: 0, purchases: [] }]]);

    options.forEach((option) => {
      let remaining = option.maxCount;
      let chunkSize = 1;
      while (remaining > 0) {
        const quantity = Math.min(chunkSize, remaining);
        const chunk = {
          favor: option.favor * quantity,
          cost: option.price * quantity,
          gifts: quantity,
          option,
          quantity,
        };
        const nextStates = new Map(states);
        states.forEach((stateValue) => {
          if (stateValue.cost + chunk.cost > budget) return;
          const favor = Math.min(favorCap, stateValue.favor + chunk.favor);
          const candidate = {
            favor,
            cost: stateValue.cost + chunk.cost,
            gifts: stateValue.gifts + chunk.gifts,
            purchases: addGiftPurchase(stateValue.purchases, chunk.option, chunk.quantity),
          };
          nextStates.set(favor, compareGiftPlanState(candidate, nextStates.get(favor)));
        });
        states = nextStates;
        remaining -= quantity;
        chunkSize *= 2;
      }
    });

    return states;
  }

  function combineGiftKingdomPlans(currentStates, kingdomStates, favorCap) {
    const nextStates = new Map();
    currentStates.forEach((currentState) => {
      kingdomStates.forEach((kingdomState) => {
        const favor = Math.min(favorCap, currentState.favor + kingdomState.favor);
        const candidate = {
          favor,
          cost: currentState.cost + kingdomState.cost,
          gifts: currentState.gifts + kingdomState.gifts,
          purchases: [...currentState.purchases, ...kingdomState.purchases],
        };
        nextStates.set(favor, compareGiftPlanState(candidate, nextStates.get(favor)));
      });
    });
    return nextStates;
  }

  function compareGiftFinalPlan(candidate, best, neededFavor) {
    if (!best) return candidate;
    const candidateReachable = candidate.favor >= neededFavor;
    const bestReachable = best.favor >= neededFavor;
    if (candidateReachable !== bestReachable) return candidateReachable ? candidate : best;

    if (candidateReachable) {
      const candidateOverflow = candidate.favor - neededFavor;
      const bestOverflow = best.favor - neededFavor;
      if (candidateOverflow !== bestOverflow) return candidateOverflow < bestOverflow ? candidate : best;
      const metricComparison = compareGiftMetricValues(getGiftPlanMetrics(candidate), getGiftPlanMetrics(best));
      if (metricComparison !== 0) return metricComparison < 0 ? candidate : best;
      return best;
    }

    if (candidate.favor !== best.favor) return candidate.favor > best.favor ? candidate : best;
    const metricComparison = compareGiftMetricValues(getGiftPlanMetrics(candidate), getGiftPlanMetrics(best));
    return metricComparison < 0 ? candidate : best;
  }

  function optimizeGiftPurchases(qualityRows, category, coinsByKingdom, ownedGiftCounts, neededFavor, ownedFirst = false) {
    if (!Number.isFinite(neededFavor) || neededFavor <= 0) {
      return { favor: 0, cost: 0, gifts: 0, purchases: [], reachable: neededFavor === 0 };
    }

    const ownedOptions = buildOwnedGiftOptions(qualityRows, ownedGiftCounts);
    const paidOptions = buildGiftPurchaseOptions(qualityRows, category, coinsByKingdom);
    const options = [
      ...ownedOptions,
      ...paidOptions,
    ];
    const maxGiftFavor = options.reduce((max, option) => Math.max(max, option.favor), 0);
    const favorCap = Math.max(neededFavor, neededFavor + maxGiftFavor - 1);
    let combinedStates = new Map([[0, { favor: 0, cost: 0, gifts: 0, purchases: [] }]]);

    const ownedStates = optimizeGiftKingdomOptions(ownedOptions, favorCap, 0);
    if (ownedFirst) {
      let ownedBase = null;
      ownedStates.forEach((stateValue) => {
        ownedBase = compareGiftFinalPlan(stateValue, ownedBase, neededFavor);
      });
      if (ownedBase?.favor >= neededFavor) {
        return { ...ownedBase, reachable: true };
      }
      combinedStates = new Map([[ownedBase?.favor || 0, ownedBase || { favor: 0, cost: 0, gifts: 0, purchases: [] }]]);
    } else {
      combinedStates = combineGiftKingdomPlans(combinedStates, ownedStates, favorCap);
    }

    giftKingdoms.forEach((kingdom) => {
      const kingdomOptions = paidOptions.filter((option) => option.kingdom.id === kingdom.id);
      const kingdomStates = optimizeGiftKingdomOptions(kingdomOptions, favorCap, coinsByKingdom.get(kingdom.id) || 0);
      combinedStates = combineGiftKingdomPlans(combinedStates, kingdomStates, favorCap);
    });

    let best = null;
    combinedStates.forEach((stateValue) => {
      best = compareGiftFinalPlan(stateValue, best, neededFavor);
    });

    return {
      ...(best || { favor: 0, cost: 0, gifts: 0, purchases: [] }),
      reachable: Boolean(best && best.favor >= neededFavor),
    };
  }

  return { getGiftSourceRank, optimizeGiftPurchases, calculateGiftQualityResult };
}
