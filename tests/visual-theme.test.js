import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { restoreTheme, themeSettings, VISUAL_THEMES } from '../src/themePreferences.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('visual theme persists separately from the light and dark preference', async () => {
  const [html, theme, shell, fantasy] = await Promise.all([
    read('index.html'), read('src/theme.js'), read('src/app/shell.js'), read('src/styles/fantasy.css'),
  ]);
  assert.match(html, /data-visual-theme-select/);
  assert.equal(themeSettings.visualKey, 'sxstx_visual_theme');
  assert.equal(themeSettings.ids.at(-1), 'christmas');
  assert.match(theme, /document\.documentElement\.dataset\.visualTheme/);
  assert.match(theme, /applyVisualThemePreference\(select.value\)/);
  assert.doesNotMatch(shell, /visualTheme\.cloneNode/);
  const mobile = await read('src/app/mobileControls.js');
  assert.match(mobile, /settings\.prepend\(visual\)/);
  assert.match(mobile, /before\(visual\)/);
  assert.match(shell, /faviconUrl = new URL/);
  assert.match(fantasy, /sidebar-illustration/);
});

test('twilight castle switches both controls, localizes, and survives reload independently of dark mode', async () => {
  const source = (await read('src/theme.js'))
    .replace(/^import .* from '.\/themePreferences.js';/, () => restoreTheme.toString())
    .replaceAll('export function', 'function');
  const storage = new Map([['sxstx_ui_theme', 'dark'], ['sxstx_visual_theme', 'dream-carnival']]);
  function load(themes = VISUAL_THEMES) {
    const controls = Array.from({ length: 2 }, () => ({
      dataset: {}, value: '',
      replaceChildren(...options) {
        this.options = options;
        this.value = options.find(option => option.selected).value;
      },
      setAttribute() {}, addEventListener(event, handler) { this[event] = handler; },
    }));
    const document = {
      documentElement: { lang: 'zh-Hant', dataset: {}, style: {} },
      querySelectorAll: selector => selector === '[data-visual-theme-select]' ? controls : [],
    };
    const events = {};
    const context = vm.createContext({
      VISUAL_THEMES: themes,
      themeSettings: { ...themeSettings, ids: themes.map(theme => theme.id) },
      Option: class {
        constructor(textContent, value, defaultSelected, selected) {
          Object.assign(this, { textContent, value, defaultSelected, selected });
        }
      },
      document,
      localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
      window: { addEventListener: (event, handler) => { events[event] = handler; } },
    });
    vm.runInContext(source, context);
    return { controls, document, events, context };
  }
  let page = load();
  assert.equal(page.document.documentElement.dataset.visualTheme, 'christmas');
  assert.equal(page.document.documentElement.dataset.theme, 'dark');
  assert.equal(storage.has(themeSettings.releaseKey), false);
  page.controls[1].value = 'twilight-castle';
  page.controls[1].change();
  assert.equal(storage.get('sxstx_visual_theme'), 'twilight-castle');
  assert.equal(storage.get(themeSettings.releaseKey), 'christmas');
  assert.equal(storage.get('sxstx_ui_theme'), 'dark');
  page = load();
  assert.equal(page.document.documentElement.dataset.visualTheme, 'twilight-castle');
  assert.equal(page.document.documentElement.dataset.theme, 'dark');
  for (const [lang, label] of [['zh-Hant', '暮夜古堡'], ['zh-Hans', '暮夜古堡'], ['en', 'Twilight Castle']]) {
    page.document.documentElement.lang = lang;
    page.events.languagechange();
    for (const control of page.controls) {
      assert.equal(control.value, 'twilight-castle');
      assert.equal(control.options[2].textContent, label);
    }
  }
  page.context.applyVisualThemePreference('dream-carnival');
  assert.equal(page.document.documentElement.dataset.visualTheme, 'dream-carnival');
  page.context.applyVisualThemePreference('invalid');
  assert.equal(page.document.documentElement.dataset.visualTheme, 'christmas');
  page.context.applyVisualThemePreference('moon-rabbit');
  page.context.applyThemePreference('light');
  assert.equal(load().document.documentElement.dataset.visualTheme, 'moon-rabbit');
  const next = load([...VISUAL_THEMES, { id: 'next', 'zh-Hant': 'Next' }]);
  assert.equal(next.document.documentElement.dataset.visualTheme, 'next');
  assert.equal(next.document.documentElement.dataset.theme, 'light');
});

test('twilight castle provides a selectable theme, light and dark palettes, and sidebar artwork', async () => {
  const [tokens, themes, fantasy, artwork] = await Promise.all([
    read('src/styles/tokens.css'), read('src/styles/themes.css'), read('src/styles/fantasy.css'),
    readFile(new URL('images/theme-twilight-castle.webp', root)),
  ]);
  assert.equal(VISUAL_THEMES.find(theme => theme.id === 'twilight-castle')['zh-Hant'], '暮夜古堡');
  assert.match(tokens, /:root\[data-visual-theme="twilight-castle"\]/);
  assert.match(themes, /:root\[data-theme="dark"\]\[data-visual-theme="twilight-castle"\]/);
  assert.match(fantasy, /html\[data-visual-theme='twilight-castle'\] \.sidebar-illustration \{ background-image: url\('\.\.\/\.\.\/images\/theme-twilight-castle.webp'\)/);
  assert.equal(artwork.toString('ascii', 8, 12), 'WEBP');
});
