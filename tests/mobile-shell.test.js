import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const controls = await readFile(new URL('../src/app/mobileControls.js', import.meta.url), 'utf8');
const summary = await readFile(new URL('../src/features/progression/mobileSummary.js', import.meta.url), 'utf8');

function environment() {
  const nodes = new Map();
  const events = {};
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {
      id, style: {}, dataset: {}, classList: { contains: () => false },
      getAttribute(key) { return this[key]; },
      setAttribute(key, value) { this[key] = value; },
      matches: () => false,
      focus() { document.activeElement = this; },
      contains(child) { return child?.parent === this; },
      before(child) { this.previous = child; child.parent = this.parent; },
      after(child) { this.next = child; child.parent = this.parent; },
      prepend(child) { child.parent = this; },
      append(child) { child.parent = this; },
      insertBefore(child) { child.parent = this; },
      closest() { return this['aria-controls'] ? this : null; },
      addEventListener(type, handler) { events[id + type] = handler; },
      getClientRects: () => [{}],
      getBoundingClientRect() { return this.rect; },
    });
    return nodes.get(id);
  }
  const media = node('media');
  media.matches = true;
  const document = node('document');
  document.getElementById = node;
  const window = node('window');
  window.matchMedia = (query) => {
    assert.equal(query, '(max-width: 1199px)');
    return media;
  };
  const root = node('root');
  const buttons = ['topbar-controls', 'context-fields', 'record-actions'].map((id) => {
    const button = node(id + '-toggle');
    button['aria-controls'] = id;
    return button;
  });
  root.querySelectorAll = () => buttons;
  root.querySelector = (selector) => {
    if (selector.startsWith(':is')) return buttons.find((button) => button['aria-expanded'] === 'true');
    if (selector.startsWith('[id^=')) return node('tab');
    return node(selector.replace(/^#/, ''));
  };
  class Observer { observe() {} }
  const context = { document, window, root, MutationObserver: Observer, ResizeObserver: Observer };
  return { node, media, window, document, events, buttons, context };
}

test('disclosures close on Escape or outside click and move the same controls back to desktop', () => {
  const { node, media, document, events, buttons, context } = environment();
  node('season-select').selectedOptions = [{ textContent: 'S3' }];
  node('job-select').selectedOptions = [{ textContent: 'Knight' }];
  vm.runInNewContext(controls.replace('export ', '') + '\nmountMobileControls(root);', context);
  const visual = node('[data-visual-theme-select-wrap]');
  const tabs = node('calculator-page-content > .feature-tabs');
  assert.equal(node('target-time-card').previous, tabs);
  assert.equal(visual.parent, node('topbar-controls'));
  assert.equal(node('feature-settings').parent, node('context-fields'));
  assert.equal(node('.context-toggle small').textContent, 'S3 / Knight');
  const click = (target) => events.documentclick({ target });
  click(buttons[0]);
  click(visual);
  assert.equal(buttons[0]['aria-expanded'], 'true');
  events.documentkeydown({ key: 'Escape', preventDefault() {} });
  assert.equal(buttons[0]['aria-expanded'], 'false');
  assert.equal(document.activeElement, buttons[0]);
  click(buttons[2]);
  click(buttons[1]);
  assert.equal(buttons[2]['aria-expanded'], 'false');
  assert.equal(buttons[1]['aria-expanded'], 'true');
  node('outside').focus();
  click(document.activeElement);
  assert.equal(buttons[1]['aria-expanded'], 'false');
  assert.equal(document.activeElement, node('outside'));
  media.matches = false;
  events.mediachange();
  assert.equal(node('feature-settings').parent, node('.feature-toolbar'));
  assert.equal(node('target-time-card').next, tabs);
  assert.equal(node('.sidebar-links').previous, visual);
});

test('mobile summary clears on navigation, hides for keyboard and visible results, and jumps to the result', () => {
  const { node, media, window, events, document, context } = environment();
  let render;
  const element = (tag, options) => Object.assign(node(options.id || tag), options);
  const target = node('primordial-star-cumulative');
  target.rect = { top: 900, bottom: 1000 };
  target.scrollIntoView = () => { target.rect = { top: 100, bottom: 200 }; };
  window.innerHeight = 812;
  node('.mobile-navigation').rect = { top: 740 };
  node('.top-bar').rect = { bottom: 60 };
  node('tab').dataset.tab = 'target';
  vm.runInNewContext(summary.replace(/^import .*$/gm, '').replaceAll('export ', '') +
    '\nmountMobileSummary(root);', { ...context, element, t: String, fmt: String,
    requestAnimationFrame(fn) { render = fn; return 1; } });
  const box = node('mobile-summary');
  const jump = node('summary-jump');
  events['windowsxstx:results']({ detail: { derived: { primordialStarTotal: 76 } } });
  render();
  assert.equal(box.hidden, false);
  assert.equal(box.style.bottom, '78px');
  events.buttonclick();
  assert.equal(jump.hidden, true);
  events.buttonclick();
  assert.equal(jump.hidden, false);
  document.activeElement = { matches: () => true };
  render();
  assert.equal(box.hidden, true);
  document.activeElement = null;
  media.matches = false;
  render();
  assert.equal(box.hidden, true);
  media.matches = true;
  render();
  events['summary-jumpclick']();
  assert.equal(document.activeElement, target);
  render();
  assert.equal(box.hidden, true);
  target.rect = { top: -200, bottom: -100 };
  render();
  assert.equal(box.hidden, false);
  node('tab').dataset.tab = 'resources';
  const results = node('results');
  results.rect = { top: 1200, bottom: 1580 };
  results.scrollIntoView = (options) => {
    assert.equal(options.block, 'start');
    assert.equal(options.inline ?? 'nearest', 'nearest');
    results.rect = { top: 110, bottom: 490 };
  };
  events['windowsxstx:results']({ detail: { required: { rola: 100 }, deficit: { rola: 50 } } });
  render();
  events.buttonclick();
  assert.equal(node('button')['aria-expanded'], 'false');
  events.buttonclick();
  assert.equal(node('button')['aria-expanded'], 'true');
  events['summary-jumpclick']();
  assert.equal(document.activeElement, results);
  render();
  assert.equal(box.hidden, true);
  results.rect = { top: -400, bottom: -20 };
  render();
  assert.equal(box.hidden, false);
  events['windowsxstx:tool-change']();
  render();
  assert.equal(box.hidden, true);
});
