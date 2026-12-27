import { normalizeTool } from './router.js';

const ACTIVE_PAGE_STORAGE_KEY = 'sxstxCalculatorActivePage';

export function bindToolNavigation({ window, document, signal, globalStore, renderWorldRallyFromGlobalState }) {
  const navButtons = Array.from(document.querySelectorAll('.calculator-nav-btn'));
  const calculatorPageContent = document.getElementById('calculator-page-content');
  const fragmentCalculatorPanel = document.getElementById('fragment-calculator-panel');
  const giftCalculatorPanel = document.getElementById('gift-calculator-panel');
  const worldRallyPanel = document.getElementById('world-rally-panel');
  const targetTimeFormPanel = document.getElementById('target-time-form-panel');

  if (!navButtons.length || !calculatorPageContent || !fragmentCalculatorPanel || !giftCalculatorPanel || !worldRallyPanel || !targetTimeFormPanel) return;

  const scroll = bindToolScroll(window, document, signal);
  let activePage;

  const panels = {
    primordial: calculatorPageContent,
    fragment: fragmentCalculatorPanel,
    gift: giftCalculatorPanel,
    'world-rally': worldRallyPanel,
    'target-time-form': targetTimeFormPanel,
  };
  const pageToTool = {
    primordial: 'primordial',
    fragment: 'equipment',
    gift: 'gift',
    'world-rally': 'world-rally',
    'target-time-form': 'contribution',
  };
  const toolToPage = Object.fromEntries(Object.entries(pageToTool).map(([page, tool]) => [tool, page]));

  const showPage = (page, shouldScroll = true, { updateHistory = true, replaceHistory = false, upgradeReport } = {}) => {
    const requestedPage = panels[page] ? page : toolToPage[normalizeTool(page)];
    const targetPage = panels[requestedPage] ? requestedPage : 'primordial';
    if (shouldScroll && activePage === targetPage && !upgradeReport) {
      scroll.toStart();
      return;
    }
    if (updateHistory && !replaceHistory) scroll.save();
    activePage = targetPage;
    globalStore.update({ activeTool: pageToTool[targetPage] });
    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle('hidden', key !== targetPage);
    });
    if (targetPage === 'world-rally') renderWorldRallyFromGlobalState();

    navButtons.forEach((button) => {
      const active = button.dataset.page === targetPage;
      button.setAttribute('aria-current', active ? 'page' : 'false');
      button.setAttribute('aria-pressed', String(active));
    });

    try { window.localStorage.setItem(ACTIVE_PAGE_STORAGE_KEY, targetPage); }
    catch { /* Navigation remains available without storage. */ }
    if (updateHistory) {
      const tool = pageToTool[targetPage];
      const url = new URL(window.location.href);
      url.searchParams.set('tool', tool);
      if (upgradeReport) url.searchParams.set('section', 'upgrades');
      else if (tool !== 'contribution') url.searchParams.delete('section');
      window.history[replaceHistory ? 'replaceState' : 'pushState'](scroll.entry(tool, replaceHistory), '', `${url.pathname}${url.search}${url.hash}`);
      window.gtag?.('event', 'page_view', { page_title: `calculator:${tool}`, page_location: url.href });
    }
    window.dispatchEvent(new CustomEvent('sxstx:tool-change', { detail: { tool: pageToTool[targetPage], upgradeReport } }));
    if (shouldScroll) scroll.toStart();
  };

  navButtons.forEach((button) => {
    button.addEventListener('click', () => showPage(button.dataset.page || 'primordial'), { signal });
  });
  window.addEventListener('sxstx:open-upgrade-reports', (event) => {
    showPage('contribution', true, { upgradeReport: event.detail });
  }, { signal });
  window.addEventListener('popstate', (event) => {
    const tool = normalizeTool(new URLSearchParams(window.location.search).get('tool'));
    showPage(toolToPage[tool], false, { updateHistory: false });
    scroll.restore(event.state);
  }, { signal });

  const initialTool = normalizeTool(new URLSearchParams(window.location.search).get('tool'));
  showPage(toolToPage[initialTool], false, { replaceHistory: true });
}

// Popstate arrives after the history entry has changed. Keep positions by entry
// so forward navigation can recover the page we just left without writing on every scroll.
function bindToolScroll(window, document, signal) {
  const { history } = window;
  history.scrollRestoration = 'manual';
  const positions = new Map();
  let current = history.state?.entryId ?? 0;
  let serial = current;
  let pending;
  let timer;
  let observer;
  const move = (top) => window.scrollTo({ top, behavior: 'instant' });
  function stop() {
    if (pending == null) return;
    observer?.disconnect();
    window.clearTimeout(timer);
    pending = null;
  }
  function remember() {
    if (pending == null) positions.set(current, window.scrollY);
  }
  function save() {
    remember();
    history.replaceState({ ...history.state, scrollY: positions.get(current) }, '');
  }
  function restore(state) {
    stop();
    current = state?.entryId ?? 0;
    const top = positions.get(current) ?? state?.scrollY ?? 0;
    move(top);
    if (!top) return;
    // A temporary short layout may clamp scrollY while a sheet is loading.
    pending = top;
    observer = new window.ResizeObserver(() => {
      if (pending != null && window.scrollY !== pending) move(pending);
    });
    observer.observe(document.body);
    timer = window.setTimeout(stop, 20000);
  }
  window.addEventListener('scroll', remember, { passive: true, signal });
  window.addEventListener('pagehide', save, { signal });
  for (const name of ['pointerdown', 'touchstart', 'wheel', 'keydown']) {
    window.addEventListener(name, stop, { passive: true, signal });
  }
  signal.addEventListener('abort', stop, { once: true });
  return {
    save, restore,
    entry(tool, replace) {
      if (replace) return { ...history.state, tool, entryId: current };
      current = ++serial;
      return { tool, entryId: current };
    },
    toStart() {
      stop();
      positions.set(current, 0);
      move(0);
    },
  };
}
