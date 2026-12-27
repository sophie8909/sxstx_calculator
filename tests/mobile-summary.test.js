import test from 'node:test';
import assert from 'node:assert/strict';
import { resourceGaps, summaryFor } from '../src/features/progression/mobileSummary.js';

const byId = (id) => id;
const summary = (mode, payload) => summaryFor(mode, payload, byId, String);

test('summary uses the actual total and does not substitute an unrelated mode', () => {
  const result = { derived: { primordialStarTotal: 79 } };
  assert.deepEqual(summary('target', result), { target: 'primordial-star-cumulative', text: 'primordial_star_total 79' });
  assert.equal(summary('resources', result), null);
  assert.equal(summary('gift', result), null);
  for (const total of [0, NaN, Infinity, undefined]) {
    assert.equal(summary('target', { derived: { primordialStarTotal: total } }), null);
  }
  assert.equal(summary('target', { ...result, error: 'invalid' }), null);
});

test('experience follows the live independent target including completion and invalidation', () => {
  const eta = { textContent: '10 min', closest: () => 'block' };
  const lookup = (id) => id === 'bed-target-eta' ? eta : { textContent: 'Lv.42' };
  const current = () => summaryFor('experience', {}, lookup);
  assert.deepEqual(current(), { target: 'block', text: 'Lv.42 10 min' });
  eta.textContent = 'Done';
  assert.equal(current().text, 'Lv.42 Done');
  eta.textContent = '--';
  assert.equal(current(), null);
  assert.equal(summaryFor('experience', null, lookup), null);
});

test('gaps follow result order, mark estimates and omit unknown or unavailable materials', () => {
  const data = {
    required: { rola: 1, stoneOre: 8, essence: 10, sand: 20, freezeDried: 100 },
    deficit: { exp: 50, rola: Infinity, stoneOre: 8, essence: 7, sand: 12, freezeDried: 99 },
    materialErrors: { stoneOre: ['missing'] }, estimated: { essence: new Set(['1-2']) },
  };
  assert.deepEqual(resourceGaps(data), [
    { id: 'essence', value: 7, estimated: true }, { id: 'sand', value: 12, estimated: false },
  ]);
  assert.deepEqual(summary('resources', data), {
    target: 'results', text: 'summary_deficit material_essence \u2248-7 / material_sand -12',
  });
  assert.equal(summary('resources', { ...data, error: 'invalid' }), null);
  assert.equal(summary('resources', { ...data, deficit: { rola: 0 } }), null);
});
