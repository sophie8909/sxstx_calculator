export function mountMobileControls(root) {
  const compact = window.matchMedia('(max-width: 1199px)');
  const visual = root.querySelector('[data-visual-theme-select-wrap]');
  const settings = root.querySelector('#topbar-controls');
  const job = root.querySelector('#feature-settings');
  const context = root.querySelector('#context-fields');
  const timeCard = root.querySelector('#target-time-card');
  const tabs = root.querySelector('#calculator-page-content > .feature-tabs');
  const label = root.querySelector('.context-toggle small');
  const selector = '.compact-toggle, .context-toggle';
  const panelFor = (button) => document.getElementById(button.getAttribute('aria-controls'));

  function refreshContext() {
    const selected = ['season-select', 'job-select'].map((id) =>
      document.getElementById(id)?.selectedOptions[0]?.textContent.trim());
    label.textContent = selected.filter(Boolean).join(' / ');
  }
  // Options and saved selections can be restored without a change event.
  const observer = new MutationObserver(refreshContext);
  for (const id of ['season-select', 'job-select', 'global-data-status']) {
    observer.observe(document.getElementById(id), { childList: true, subtree: true, characterData: true });
  }
  root.addEventListener('change', refreshContext);
  refreshContext();

  function close(button, restore = false) {
    button.setAttribute('aria-expanded', 'false');
    if (restore) button.focus({ preventScroll: true });
  }
  function layout() {
    const focused = document.activeElement;
    const toggles = [...root.querySelectorAll(selector)];
    const owner = toggles.find((button) => panelFor(button).contains(focused));
    const tabFocused = tabs.contains(focused);
    const jobFocused = job.contains(focused);
    toggles.forEach((button) => close(button));
    if (compact.matches) {
      // A dungeon preset can add five rows to the shared time card.
      timeCard.before(tabs);
      settings.prepend(visual);
      context.insertBefore(job, root.querySelector('#context-status'));
      if (jobFocused) root.querySelector('.context-toggle').focus();
      else if (owner || visual.contains(focused)) (owner || toggles[0]).focus();
    } else {
      timeCard.after(tabs);
      root.querySelector('.sidebar-links').before(visual);
      root.querySelector('.feature-toolbar').append(job);
      if (toggles.includes(focused)) panelFor(focused).querySelector('select, input')?.focus();
      else if (owner) focused.focus({ preventScroll: true });
    }
    if (tabFocused) focused.focus({ preventScroll: true });
  }
  layout();
  compact.addEventListener('change', layout);

  // Record controls are recreated on bootstrap retry. Delegate once to the shell.
  const expanded = () => root.querySelector(':is(.compact-toggle, .context-toggle)[aria-expanded="true"]');
  document.addEventListener('click', (event) => {
    if (!compact.matches) return;
    const button = event.target.closest(selector);
    const active = expanded();
    if (active && !panelFor(active).contains(event.target)) {
      close(active, panelFor(active).contains(document.activeElement));
    }
    if (button && button !== active) button.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('keydown', (event) => {
    const active = expanded();
    if (active && event.key === 'Escape') {
      event.preventDefault();
      close(active, true);
    }
  });
}
