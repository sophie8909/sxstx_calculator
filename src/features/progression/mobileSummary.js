import { element } from '../../shared/components.js';
import { t } from '../../i18n-inline.js';
import { fmt } from '../../utils/format.js';

export const RESULT_MATERIALS = ['rola', 'stoneOre', 'essence', 'sand', 'freezeDried'];

export function resourceGaps(payload) {
  if (!payload || payload.error) return [];
  // Keep the full result order. Quantities in different units are not comparable.
  return RESULT_MATERIALS.filter((id) =>
    !payload.materialErrors?.[id] && payload.required?.[id] > 0 &&
    Number.isFinite(payload.deficit?.[id]) && payload.deficit[id] > 0
  ).slice(0, 2).map((id) => ({
    id, value: payload.deficit[id], estimated: Boolean(Array.from(payload.estimated?.[id] || []).length),
  }));
}

export function summaryFor(mode, payload, byId, translate = t) {
  if (!payload) return null;
  if (mode === 'experience') {
    const eta = byId('bed-target-eta');
    if (!eta?.textContent || eta.textContent === '--') return null;
    return {
      target: eta.closest('section'),
      text: byId('bed-target-summary-title').textContent + ' ' + eta.textContent,
    };
  }
  if (payload.error) return null;
  if (mode === 'target') {
    const total = payload.derived?.primordialStarTotal;
    if (!Number.isFinite(total) || total <= 0) return null;
    return {
      target: byId('primordial-star-cumulative'),
      text: translate('primordial_star_total') + ' ' + fmt(total),
    };
  }
  if (mode !== 'resources') return null;
  const gaps = resourceGaps(payload);
  if (!gaps.length) return null;
  const values = gaps.map(({ id, value, estimated }) =>
    translate('material_' + id) + ' ' + (estimated ? '\u2248' : '') + '-' + fmt(value));
  return { target: byId('results'), text: translate('summary_deficit') + ' ' + values.join(' / ') };
}

export function mountMobileSummary(root) {
  const byId = (id) => document.getElementById(id);
  const nav = root.querySelector('.mobile-navigation');
  const bar = root.querySelector('.top-bar');
  const compact = window.matchMedia('(max-width: 1199px)');
  const toggle = element('button', {
    type: 'button', className: 'btn-secondary', 'data-i18n': 'result_summary',
    'aria-controls': 'summary-jump', 'aria-expanded': 'true',
  });
  const jump = element('button', { type: 'button', id: 'summary-jump' });
  const box = element('aside', { id: 'mobile-summary', hidden: true }, [toggle, jump]);
  nav.before(box);
  let payload;
  let frame;
  let destination;

  function update() {
    frame = null;
    destination = null;
    if (!compact.matches || !payload || byId('calculator-page-content').classList.contains('hidden')
      || document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')
      || window.visualViewport?.height < window.innerHeight * 0.75) return hide();
    const mode = root.querySelector('[id^="primordial-workspace-tab-"][aria-selected="true"]')?.dataset.tab;
    const summary = summaryFor(mode, payload, byId);
    if (!summary?.target?.getClientRects().length) return hide();
    const rect = summary.target.getBoundingClientRect();
    const bottom = nav.getBoundingClientRect().top;
    const top = Math.max(0, bar.getBoundingClientRect().bottom);
    if (rect.bottom > top && rect.top < bottom) return hide();
    destination = summary.target;
    box.style.bottom = (window.innerHeight - bottom + 6) + 'px';
    if (jump.textContent !== summary.text) {
      jump.textContent = summary.text;
      jump.setAttribute('aria-label', t('result_jump') + ' ' + summary.text);
    }
    box.hidden = false;
  }
  function schedule() {
    frame ??= requestAnimationFrame(update);
  }
  toggle.addEventListener('click', () => {
    jump.hidden = !jump.hidden;
    toggle.setAttribute('aria-expanded', String(!jump.hidden));
  });
  jump.addEventListener('click', () => {
    if (!destination) return;
    destination.tabIndex = -1;
    destination.focus({ preventScroll: true });
    destination.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  window.addEventListener('sxstx:results', (event) => {
    payload = event.detail;
    schedule();
  });
  function hide() {
    box.hidden = true;
  }
  function clear() {
    payload = null;
    hide();
  }
  window.addEventListener('sxstx:tool-change', clear);
  window.addEventListener('languagechange', clear);
  byId('calculator-page-content').addEventListener('input', clear);
  for (const name of ['focusin', 'focusout', 'resize', 'scroll']) {
    window.addEventListener(name, schedule, { passive: true });
  }
  window.visualViewport?.addEventListener('resize', schedule);
  const observer = new MutationObserver(schedule);
  observer.observe(byId('char-bed-inputs'), { childList: true, subtree: true });
  observer.observe(byId('primordial-workspace-tab-target').parentNode,
    { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
  const sizes = new ResizeObserver(schedule);
  sizes.observe(nav);
  sizes.observe(byId('feature-workspace'));
}
