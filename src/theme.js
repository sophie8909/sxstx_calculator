import { restoreTheme, themeSettings, VISUAL_THEMES } from './themePreferences.js';

const { modeKey, visualKey, releaseKey, ids } = themeSettings;
const latest = ids[ids.length - 1];
let mode;

const THEME_LABELS = {
  'zh-Hant': { dark: '夜間模式', light: '日間模式', system: '系統設定' },
  'zh-Hans': { dark: '夜间模式', light: '日间模式', system: '系统设置' },
  en: { dark: 'Dark mode', light: 'Light mode', system: 'System settings' },
};

const THEME_EMOJIS = { dark: '🌙', light: '☀️', system: '⚙️' };

const VISUAL_THEME_TITLES = {
  'zh-Hant': '選擇視覺主題',
  'zh-Hans': '选择视觉主题',
  en: 'Select visual theme',
};

function updateThemeControl(preference) {
  const language = document.documentElement.lang || 'zh-Hant';
  const labels = THEME_LABELS[language] ?? THEME_LABELS['zh-Hant'];
  document.querySelectorAll('[data-theme-select]').forEach((select) => {
    select.value = preference;
    select.setAttribute('aria-label', labels[preference]);
    Array.from(select.options).forEach((option) => {
      option.textContent = THEME_EMOJIS[option.value] + ' ' + labels[option.value];
    });
  });
}

function updateVisualThemeControl(visualTheme) {
  const language = document.documentElement.lang || 'zh-Hant';
  const title = VISUAL_THEME_TITLES[language] ?? VISUAL_THEME_TITLES['zh-Hant'];
  document.querySelectorAll('[data-visual-theme-select]').forEach((select) => {
    select.replaceChildren(...VISUAL_THEMES.map(theme => {
      const selected = theme.id === visualTheme;
      return new Option(theme[language] ?? theme['zh-Hant'], theme.id, selected, selected);
    }));
    select.setAttribute('aria-label', title);
    select.setAttribute('title', title);
  });
}

function syncControls() {
  updateThemeControl(mode);
  updateVisualThemeControl(document.documentElement.dataset.visualTheme);
}

function syncFromStorage() {
  mode = restoreTheme(themeSettings);
  syncControls();
}

export function applyThemePreference(preference) {
  mode = ['dark', 'light'].includes(preference) ? preference : 'system';
  restoreTheme(themeSettings, { mode, visual: document.documentElement.dataset.visualTheme });
  updateThemeControl(mode);
  try {
    localStorage.setItem(modeKey, mode);
  } catch { /* Keep the selection for this page. */ }
}

export function applyVisualThemePreference(visualTheme) {
  const normalized = ids.includes(visualTheme) ? visualTheme : latest;
  document.documentElement.dataset.visualTheme = normalized;
  updateVisualThemeControl(normalized);
  try {
    localStorage.setItem(visualKey, normalized);
    localStorage.setItem(releaseKey, latest);
  } catch { /* Keep the selection for this page. */ }
}

function initTheme() {
  syncFromStorage();

  document.querySelectorAll('[data-theme-select]').forEach((select) => {
    if (select.dataset.themeBound) return;
    select.dataset.themeBound = '1';
    select.addEventListener('change', () => applyThemePreference(select.value));
  });

  document.querySelectorAll('[data-visual-theme-select]').forEach((select) => {
    if (select.dataset.visualThemeBound) return;
    select.dataset.visualThemeBound = '1';
    select.addEventListener('change', () => applyVisualThemePreference(select.value));
  });

  const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
  mediaQuery?.addEventListener?.('change', () => {
    if (mode === 'system') restoreTheme(themeSettings, { mode, visual: document.documentElement.dataset.visualTheme });
  });
}

window.addEventListener('languagechange', syncControls);
window.addEventListener('pageshow', event => {
  if (event.persisted) syncFromStorage();
});
window.addEventListener('storage', event => {
  if ([null, modeKey, visualKey, releaseKey].includes(event.key)) syncFromStorage();
});

initTheme();
