// Append in release order. The newest ID is also the version of a manual choice.
export const VISUAL_THEMES = [
  { id: 'moon-rabbit', 'zh-Hant': '桂月生輝', 'zh-Hans': '桂月生辉', en: 'Moonlit Radiance' },
  { id: 'dream-carnival', 'zh-Hant': '夢幻嘉年華', 'zh-Hans': '梦幻嘉年华', en: 'Dream Carnival' },
  { id: 'twilight-castle', 'zh-Hant': '暮夜古堡', 'zh-Hans': '暮夜古堡', en: 'Twilight Castle' },
  { id: 'christmas', 'zh-Hant': '聖誕星願', 'zh-Hans': '圣诞星愿', en: 'Christmas Wishes' },
];

export const themeSettings = {
  modeKey: 'sxstx_ui_theme',
  visualKey: 'sxstx_visual_theme',
  releaseKey: 'sxstx_visual_theme_release',
  ids: VISUAL_THEMES.map(theme => theme.id),
};

// Vite also runs this function inline before the first paint. Keep it self-contained.
export function restoreTheme({ modeKey, visualKey, releaseKey, ids }, current) {
  const latest = ids[ids.length - 1];
  let { mode = 'system', visual = latest } = current ?? {};
  if (!current) {
    try {
      const savedMode = localStorage.getItem(modeKey);
      if (savedMode === 'light' || savedMode === 'dark') mode = savedMode;
      const saved = localStorage.getItem(visualKey);
      if (localStorage.getItem(releaseKey) === latest && ids.includes(saved)) visual = saved;
    } catch {
      // Storage can be unavailable in a private browsing context.
    }
  }
  const root = document.documentElement;
  const dark = mode === 'dark' || (mode === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = root.dataset.theme;
  root.dataset.visualTheme = visual;
  return mode;
}
