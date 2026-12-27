import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as layouts from '../src/core/targetLayouts.js';
import { renderTargetLevels } from '../src/ui/view.js';
import { validateTargetInputs } from '../src/ui/targetValidation.js';
import { saveAllInputs, loadAllInputs, STORAGE_KEY, computeAll } from '../src/features/progression/legacyAdapter.js';
import { readCalculatorData } from '../src/services/storageService.js';

const controller = await readFile(new URL('../src/ui/controller.js', import.meta.url), 'utf8');
const section = (start, end) => controller.slice(controller.indexOf(start), controller.indexOf(end));

// Only the DOM operations used by the target renderer and delegated click handler.
function node(tag) {
  const classes = new Set();
  return {
    tagName: tag.toUpperCase(), dataset: {}, children: [], value: '',
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
    },
    setAttribute(key, value) { this[key] = value; }, setCustomValidity(value) { this.message = value; },
    insertAdjacentHTML() {}, set innerHTML(value) { if (!value) this.children = []; },
    get lastElementChild() { return this.children.at(-1); },
    get options() { return this.children; },
    append(...children) { children.forEach((child) => this.appendChild(child)); },
    appendChild(child) { this.children.push(child); child.parentElement = this; },
    after(child) { this.parentElement.appendChild(child); },
    matches(selector) {
      return selector.split(', ').some((item) => {
        if (item.startsWith('.')) return item.slice(1).split('.').every((key) => classes.has(key));
        if (item.startsWith('#')) return this.id === item.slice(1);
        if (item === '[data-target-score-for]') return !!this.dataset.targetScoreFor;
        if (item === '[data-target-level]') return !!this.dataset.targetLevel;
        if (item.startsWith('input[type=')) return this.type === item.slice(11, -1);
        return tag === item;
      });
    },
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector); },
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [child, ...child.querySelectorAll('*')])
        .filter((child) => selector === '*' || child.matches(selector));
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0]; },
  };
}

test('rendered buttons and record snapshots preserve unequal levels, blanks and zero until explicit apply', (t) => {
  const previous = { document: globalThis.document, localStorage: globalThis.localStorage };
  t.after(() => Object.assign(globalThis, previous));
  const events = {};
  const root = node('div');
  const fields = node('div');
  fields.id = 'calculator-page-content';
  const apply = node('button');
  apply.id = 'target-apply-all';
  root.append(fields, apply);
  const get = (id) => root.querySelector('#' + id);
  const document = globalThis.document = Object.assign(root, {
    createElement: node, getElementById: get, addEventListener(type, fn) { events[type] = fn; },
  });
  const storage = new Map();
  let record = 'first';
  const localStorage = globalThis.localStorage = {
    getItem: (key) => storage.get(record + key), setItem: (key, value) => storage.set(record + key, value),
  };
  const context = vm.createContext({ document, window: new EventTarget(), controllerEvents: new AbortController(),
    isAppLoading: false, clearTimeout, setTimeout, localStorage, STORAGE_KEY, readCalculatorData, ...layouts, renderTargetLevels,
    saveAllInputs, loadAllInputs, triggerRecalculate: () => saveAllInputs(), validateTargetInputs, fields });
  vm.runInContext(section('function readTargetDomValues', 'function markTargetRecommendationCustom')
    + section('const pendingInputUpdates', 'function getFeatureStatusTarget')
    + 'bindGlobalHandlers({ targetLevels: fields });', context);
  const reload = () => { renderTargetLevels(fields); loadAllInputs(); };
  const click = (mode) => events.click({ target: root.querySelectorAll('button').find((button) => button.dataset.mode === mode) });
  const groups = [layouts.EQUIPMENT_TARGET_IDS, layouts.SKILL_TARGET_IDS, layouts.PET_TARGET_IDS, layouts.ELEMENT_TARGET_IDS];
  reload();
  get('target-equipment_resonance').value = '50';
  saveAllInputs();
  click('detailed');
  assert.equal(get(groups[0][1]).value, '50');
  for (const ids of groups) ['80', '100', '', '100'].forEach((value, index) => { get(ids[index]).value = value; });
  get(groups[0][4]).value = '';
  get(groups[1][3]).value = '0';
  click('compact');
  assert.equal(get('target-equipment_resonance').value, '80');
  assert.equal(get('target-skill_resonance').value, '0');
  get('target-equipment_resonance').value = '90';
  saveAllInputs();
  record = 'second';
  reload();
  click('detailed');
  assert.equal(get(groups[0][0]).value, '');
  get(groups[0][0]).value = '55';
  saveAllInputs();
  record = 'first';
  reload();
  click('detailed');
  for (const ids of groups) assert.deepEqual(ids.slice(0, 4).map((id) => get(id).value), ['80', '100', '', ids === groups[1] ? '0' : '100']);
  click('individual');
  get('target-relic-2').value = '100';
  get('target-relic-3').value = '';
  click('element');
  click('individual');
  click('compact');
  reload();
  click('detailed');
  assert.deepEqual(layouts.RELIC_TARGET_IDS.slice(0, 3).map((id) => get(id).value), ['80', '100', '']);
  click('compact');
  get('target-equipment_resonance').value = '90';
  get('target-relic_resonance').value = '9';
  events.click({ target: apply });
  reload();
  click('detailed');
  assert.ok(groups[0].every((id) => get(id).value === '90'));
  assert.ok(layouts.RELIC_TARGET_IDS.every((id) => get(id).value === '9'));
  const input = get('target-character');
  for (const invalid of ['500000', '10abc', '-1', '1.5', 'Infinity']) {
    input.value = invalid;
    assert.ok(computeAll({}).error);
    assert.equal(input['aria-invalid'], 'true');
    assert.ok(get('target-character-error').textContent);
  }
  input.value = '0';
  assert.ok(validateTargetInputs());
  assert.equal(input.message, '');
  assert.equal(get('target-character-error').hidden, true);
});
