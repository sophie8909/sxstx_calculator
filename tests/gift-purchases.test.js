import test from 'node:test';
import assert from 'node:assert/strict';
import { createGiftPlanner } from '../src/features/gift/planner.js';
import { parseGiftSheet } from '../src/features/gift/sheet.js';

test('dynamic sheet kingdoms reach purchase options and labels without substring matches', () => {
  const { rows, kingdoms } = parseGiftSheet([
    ['禮物品質', '好感', '價格', '新國度', '新國度東境'],
    ['藍', '200', '300', '日用品', '書'],
  ], [
    { id: 's7', kingdomName: '新國度' },
    { id: 's8', kingdomName: '新國度東境' },
    { id: 's9', kingdomName: '尚未販售國度' },
  ]);
  const planner = createGiftPlanner(kingdoms);
  const coins = new Map([['s7', 600], ['s8', 900], ['s9', 10000]]);
  const { purchases } = planner.optimizeGiftPurchases(rows, 'book', coins, new Map(), 400);
  const capped = planner.optimizeGiftPurchases(rows, 'book', coins, new Map(), 2000);
  assert.equal(capped.reachable, false);
  assert.equal(capped.purchases.length, 1);
  assert.equal(capped.purchases[0].quantity, 3);
  assert.equal(purchases.length, 1);
  assert.equal(purchases[0].kingdomId, 's8');
  assert.equal(purchases[0].kingdomLabel, '新國度東境');
  assert.equal(purchases[0].spent, 600);
  assert.equal(purchases[0].obtainedFavor, 400);
});
