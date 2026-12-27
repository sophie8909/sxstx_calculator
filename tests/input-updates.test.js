import assert from 'node:assert/strict';
import test from 'node:test';
import { createApplicationLifecycle, bindRuntimeEvents } from '../src/app/applicationLifecycle.js';
import { bindCalculatorInputs, createInputQueue } from '../src/ui/calculatorInputs.js';
import { runShellBootstrap } from '../src/app/bootstrap.js';

function createInputContext() {
  const document = new EventTarget();
  const window = new EventTarget();
  const timers = new Map();
  let timerId = 0;
  const calls = [];
  document.querySelector = () => null;
  const queue = createInputQueue({
    setTimeout: (callback) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id) => timers.delete(id),
  });
  const events = new AbortController();
  const bind = (signal) => bindCalculatorInputs({
    document, window, signal, queue, isLoading: () => false,
    mirrorCompactCurrentLevelInput: (input) => { if (input.id === 'equipment-current') calls.push('mirror'); },
    markTargetRecommendationCustom() {}, syncDerivedInputs: () => calls.push('sync'),
    updateEquipmentSeasonScore: () => calls.push('equipment'),
    updateFragmentCalculator: () => calls.push('fragment'),
    updateGiftCalculatorResult: () => calls.push('gift'),
    updateFragmentFeeRates: () => calls.push('fees'),
    updateDungeonFragmentYield: () => calls.push('dungeon'),
    recalculate: () => calls.push('primordial'),
    saveAllInputs: () => calls.push('save'),
  });
  bind(events.signal);
  const field = (id, type = 'number', inCalculator = true) => ({
    id, type, tagName: 'INPUT', value: '1', checked: false,
    closest: (selector) => selector.includes('#calculator-page-content') && inCalculator ? {} : null,
    classList: { contains: () => false }, dataset: {},
  });
  const emit = (type, target) => {
    const event = new Event(type);
    Object.defineProperty(event, 'target', { value: target });
    document.dispatchEvent(event);
  };
  const tick = () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach((callback) => callback()); };
  return { events, bind, document, window, timers, calls, field, emit, tick };
}

test('input bursts coalesce and the matching change does not recalculate or save twice', () => {
  const { calls, timers, field, emit, tick } = createInputContext();
  const input = field('gift-current');
  emit('input', input);
  input.value = '12';
  emit('input', input);
  input.value = '123';
  emit('input', input);
  assert.equal(timers.size, 1);
  assert.deepEqual(calls, []);
  tick();
  emit('change', input);
  assert.deepEqual(calls, ['gift', 'save']);
});

test('change and pagehide flush the latest pending calculation before data can be lost', () => {
  const { calls, timers, field, emit, window } = createInputContext();
  const input = field('gift-current');
  emit('input', input);
  emit('change', input);
  assert.deepEqual(calls, ['gift', 'save']);
  assert.equal(timers.size, 0);
  input.value = '9';
  emit('input', input);
  window.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(calls, ['gift', 'save', 'gift', 'save']);
  assert.equal(timers.size, 0);
});

test('unrelated form input is ignored and checkbox changes retain fee updates', () => {
  const { calls, field, emit } = createInputContext();
  emit('input', field('relay-server-name-manual', 'text', false));
  emit('change', field('player-code-input', 'text', false));
  assert.deepEqual(calls, []);
  const checkbox = field('fragment-discount-fee', 'checkbox');
  checkbox.checked = true;
  emit('input', checkbox);
  emit('change', checkbox);
  assert.deepEqual(calls, ['fees', 'fragment', 'save']);
});

test('aborting old bindings prevents duplicate delegated updates after Retry', () => {
  const { events, bind, calls, field, emit } = createInputContext();
  events.abort();
  bind(new AbortController().signal);
  emit('change', field('gift-current'));
  assert.deepEqual(calls, ['gift', 'save']);
});

test('timeout cannot become success or start later bootstrap stages after its request settles', async () => {
  let watchdog;
  let finish;
  let restores = 0;
  let timeouts = 0;
  const result = runShellBootstrap({
    documentLike: {},
    mountShell: () => new Promise((resolve) => { finish = resolve; }),
    restorePreferences: () => { restores += 1; },
    onTimeout: () => { timeouts += 1; },
    timers: { setTimeout: (callback) => { watchdog = callback; return 1; }, clearTimeout() {} },
  });
  watchdog();
  finish();
  assert.equal((await result).error.code, 'bootstrap_timeout');
  assert.equal((await result).ok, false);
  assert.equal(restores, 0);
  assert.equal(timeouts, 1);
});

test('Retry waits for the in-flight bootstrap and concurrent init calls share it', async () => {
  const releases = [];
  let calls = 0;
  const context = createApplicationLifecycle({
    document: {}, beforeRestart() {}, mountShell() { return {}; },
    restorePreferences() {
      calls += 1;
      return new Promise((resolve) => releases.push(resolve));
    },
    initializeGlobalContext() {}, bindRuntime() {}, initializeActiveFeature() {},
  });
  const first = context.init();
  assert.equal(context.init(), first);
  const retry = context.retryInitialization();
  await Promise.resolve();
  assert.equal(calls, 1);
  releases.shift()();
  await first;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 2);
  releases.shift()();
  await retry;
});

test('derived fields update immediately and hidden documents flush all pending tools once', () => {
  const { document, calls, emit, field, timers } = createInputContext();
  emit('input', field('equipment-current'));
  emit('input', field('gift-current'));
  assert.deepEqual(calls, ['mirror', 'sync']);
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(calls, ['mirror', 'sync', 'primordial', 'gift', 'save']);
  assert.equal(timers.size, 0);
});

test('reinitialization replaces runtime listeners and timers and flushes before reloading', async () => {
  const window = new EventTarget();
  const timers = new Set();
  window.setInterval = (fn) => { timers.add(fn); return fn; };
  window.clearInterval = (fn) => timers.delete(fn);
  const calls = [];
  let generation = 0;
  const app = createApplicationLifecycle({
    document: {}, beforeRestart() {}, mountShell: () => ({ id: ++generation }),
    restorePreferences() { window.dispatchEvent(new Event('sxstx:tool-change')); },
    initializeGlobalContext() {}, initializeActiveFeature() {},
    bindRuntime({ id }, signal) {
      bindRuntimeEvents({
        window, signal, updateClock() {}, refreshBedProgressSummary() {},
        flushInputUpdates: () => calls.push('flush'), reload: () => calls.push(id),
        refreshLanguage: () => calls.push('language'), isActiveSeason: () => false,
      });
    },
  });
  await app.init();
  await app.init();
  assert.equal(timers.size, 2);
  window.dispatchEvent(new Event('sxstx:tool-change'));
  window.dispatchEvent(new Event('languagechange'));
  assert.deepEqual(calls, ['flush', 2, 'flush', 'language', 2]);
});
