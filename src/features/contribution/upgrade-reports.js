import { element } from '../../shared/components.js';
import { loadReportedUpgradeRows } from '../../services/dataService.js';
import { loadSeasonOptions } from '../../services/seasons.js';
import { UPGRADE_REPORT_COPY } from './upgrade-copy.js';
import { MAX_UPGRADE_REPORT_ROWS, RELIC_SAND_UNITS, UPGRADE_REPORTS_UPDATED_EVENT, UPGRADE_REPORT_TYPES } from './upgrade-schema.js';

const positiveInteger = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const categories = Object.keys(UPGRADE_REPORT_TYPES);
const copy = () => UPGRADE_REPORT_COPY[document.documentElement.lang] || UPGRADE_REPORT_COPY['zh-Hant'];

export function mountUpgradeReports(panel) {
  const drafts = new Map();
  let seasons = [];
  let loadingSeasons = false;
  let category = 'character';
  let season = '';
  let referenceRows = [];
  let reportedFields = new Map();
  let referenceState = 'loading';
  let status = {};
  let submitting = false;
  let prefill = null;

  const seasonSelect = element('select', { id: 'upgrade-report-season' });
  const seasonLabel = element('span');
  const categoryButtons = categories.map((key) => element('button', {
    type: 'button', className: 'feature-tab', 'data-category': key,
  }));
  const heading = element('h3');
  const instructions = element('p', { className: 'upgrade-report-help' });
  const feedback = element('p', { className: 'upgrade-report-feedback', role: 'status' });
  const loadStatus = element('div', { role: 'status' });
  const referenceTitle = element('summary');
  const reference = element('div');
  const editor = element('div');
  const add = element('button', { type: 'button', className: 'btn-secondary' });
  const submit = element('button', { type: 'submit', className: 'btn-primary' });
  const formFields = element('fieldset', { className: 'upgrade-report-fields' }, [
    element('div', { className: 'upgrade-report-controls' }, [
      element('label', {}, [seasonLabel, seasonSelect]),
      element('div', { className: 'upgrade-report-categories' }, categoryButtons),
    ]),
    loadStatus,
    heading,
    instructions,
    editor,
    element('div', { className: 'upgrade-report-actions' }, [add, submit]),
  ]);
  const form = element('form', { noValidate: true }, [formFields, feedback]);
  panel.append(element('section', { className: 'section-card upgrade-reports' }, [
    form,
    element('details', { className: 'upgrade-report-reference', open: true }, [referenceTitle, reference]),
  ]));

  function draft() {
    const key = season + ':' + category;
    if (!drafts.has(key)) drafts.set(key, { rows: [{}], attempt: null });
    return drafts.get(key);
  }

  function setStatus(key, type, count) {
    status = { key, type, count };
    renderStatus();
  }

  function renderStatus() {
    const message = copy()[status.key];
    feedback.textContent = typeof message === 'function' ? message(status.count) : (message || '');
    feedback.dataset.type = status.type || '';
  }

  function createTable(fields, rows, action, { referenceTable = false } = {}) {
    const headers = fields.map((key) => element('th', {
      scope: 'col', text: key === 'cost_sand' && referenceTable ? copy().sandReference : copy().fields[key],
    }));
    const actionHeader = element('th', { scope: 'col', ariaLabel: action });
    const table = element('table', { className: 'upgrade-report-table' }, [
      element('thead', {}, [element('tr', {}, [...headers, actionHeader])]),
      element('tbody', {}, rows),
    ]);
    return element('div', { className: 'upgrade-report-scroll' }, [table]);
  }

  function addLevel(level = '') {
    const rows = draft().rows;
    const existing = level === '' ? -1 : rows.findIndex((row) => String(row.level) === String(level));
    const blank = rows.findIndex((row) => Object.entries(row).every(([key, value]) => key === 'sandUnit' || value === ''));
    const target = existing >= 0 ? existing : (level !== '' && blank >= 0 ? blank : rows.length);
    if (target >= MAX_UPGRADE_REPORT_ROWS) return;
    if (existing < 0) rows[target] = { level: String(level) };
    renderEditor();
    const fields = editor.querySelectorAll('tbody tr')[target]?.querySelectorAll('input');
    fields?.[level === '' ? 0 : 1]?.focus();
  }

  function renderEditor() {
    if (!season) {
      editor.replaceChildren();
      add.disabled = true;
      submit.disabled = true;
      return;
    }
    const { fields: costs, minLevel = 1 } = UPGRADE_REPORT_TYPES[category];
    const fields = ['level', ...costs];
    const rows = draft().rows;
    const entries = rows.map((row, index) => {
      const cells = fields.map((key) => {
        const input = element('input', {
          type: 'number', min: key === 'level' ? String(minLevel) : '1', step: '1', inputMode: 'numeric', value: row[key] ?? '',
          ariaLabel: copy().fields[key] + ' (' + (index + 1) + ')',
        });
        input.addEventListener('input', () => {
          row[key] = input.value;
          input.removeAttribute('aria-invalid');
        });
        const cell = element('td', { 'data-field-label': copy().fields[key] }, [input]);
        if (key === 'cost_sand') {
          const unit = element('select', {
            ariaLabel: copy().sandUnit + ' (' + (index + 1) + ')',
          }, Object.entries(copy().sandUnits).map(([value, text]) => element('option', { value, text })));
          unit.value = row.sandUnit || 'white';
          unit.addEventListener('change', () => { row.sandUnit = unit.value; });
          cell.replaceChildren(element('div', { className: 'upgrade-report-sand-input' }, [input, unit]));
        }
        return cell;
      });
      const remove = element('button', { type: 'button', className: 'btn-secondary', text: copy().remove });
      remove.addEventListener('click', () => {
        rows.splice(index, 1);
        if (!rows.length) rows.push({});
        renderEditor();
        editor.querySelectorAll('tbody tr')[Math.min(index, rows.length - 1)]?.querySelector('input')?.focus();
      });
      return element('tr', {}, [...cells, element('td', {}, [remove])]);
    });
    editor.replaceChildren(createTable(fields, entries, copy().remove));
    add.disabled = rows.length >= MAX_UPGRADE_REPORT_ROWS;
    submit.disabled = submitting;
  }

  function renderReference() {
    if (!season) {
      reference.replaceChildren();
      return;
    }
    if (referenceState !== 'ready' || !referenceRows.length) {
      const label = referenceState === 'ready' ? copy().empty : copy()[referenceState];
      const note = element('p', { className: 'upgrade-report-help', text: label });
      const retry = element('button', { type: 'button', className: 'btn-secondary', text: copy().retry });
      retry.addEventListener('click', () => loadReference({ refresh: true }));
      reference.replaceChildren(...(referenceState === 'loadError' ? [note, retry] : [note]));
      return;
    }
    const fields = ['level', ...UPGRADE_REPORT_TYPES[category].fields];
    const formatter = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 12 });
    const rows = referenceRows.map((row) => {
      const edit = element('button', {
        type: 'button', className: 'btn-secondary', text: copy().edit,
        ariaLabel: copy().edit + ' ' + row.level, disabled: submitting,
      });
      edit.addEventListener('click', () => addLevel(row.level));
      return element('tr', {}, [
        ...fields.map((key) => {
          const value = key === 'level' || Number(row[key]) > 0 ? formatter.format(row[key]) : '—';
          const tag = reportedFields.get(row)?.has(key)
            ? element('span', { className: 'upgrade-report-player-tag', text: copy().playerTag })
            : null;
          return element('td', { text: value }, [tag]);
        }),
        element('td', {}, [edit]),
      ]);
    });
    reference.replaceChildren(createTable(fields, rows, copy().edit, { referenceTable: true }));
  }

  let referenceRequest = 0;
  async function loadReference({ refresh = false, refreshReports = refresh } = {}) {
    const request = ++referenceRequest;
    const { minLevel = 1 } = UPGRADE_REPORT_TYPES[category];
    referenceState = 'loading';
    renderReference();
    try {
      const { rows, reportedFields: fields } = await loadReportedUpgradeRows(category, season, { refresh, refreshReports });
      if (request !== referenceRequest) return;
      referenceRows = rows.filter((row) => row.level !== '' && Number.isSafeInteger(Number(row.level)) && Number(row.level) >= minLevel)
        .sort((left, right) => Number(left.level) - Number(right.level));
      reportedFields = fields;
      referenceState = 'ready';
    } catch {
      if (request !== referenceRequest) return;
      referenceState = 'loadError';
    }
    renderReference();
  }

  function renderControls() {
    const labels = copy();
    seasonLabel.textContent = labels.season;
    seasonSelect.replaceChildren(...seasons.map(({ id, name }) => element('option', { value: id, text: name })));
    seasonSelect.value = season;
    seasonSelect.disabled = !seasons.length;
    categoryButtons.forEach((button) => {
      const key = button.dataset.category;
      button.textContent = labels.categories[key];
      button.setAttribute('aria-pressed', String(key === category));
      button.disabled = !seasons.length;
    });
    heading.textContent = labels.entry;
    instructions.textContent = labels.instructions;
    referenceTitle.textContent = labels.reference;
    add.textContent = labels.add;
    submit.textContent = submitting ? labels.sending : labels.submit;
    if (loadingSeasons) {
      loadStatus.textContent = labels.seasonLoading;
    } else if (!seasons.length) {
      const retry = element('button', { type: 'button', className: 'btn-secondary', text: labels.retry });
      retry.addEventListener('click', () => activate());
      loadStatus.replaceChildren(element('span', { text: labels.seasonError }), retry);
    } else {
      loadStatus.replaceChildren();
    }
    loadStatus.hidden = Boolean(seasons.length);
  }

  function selectScope(nextSeason, nextCategory) {
    const changed = season !== nextSeason || category !== nextCategory;
    season = nextSeason;
    category = nextCategory;
    if (changed) setStatus();
    renderControls();
    renderEditor();
    if (changed) loadReference();
  }

  async function activate(detail) {
    if (detail) prefill = detail;
    if (!seasons.length) {
      if (loadingSeasons) return;
      loadingSeasons = true;
      renderControls();
      renderEditor();
      try {
        seasons = [...await loadSeasonOptions()];
      } catch {
        // The retry control remains available after a failed request.
      } finally {
        loadingSeasons = false;
      }
    }
    if (!seasons.length) {
      renderControls();
      return;
    }
    if (submitting) return;
    if (season && !prefill) {
      if (referenceState !== 'loading') loadReference();
      return;
    }
    const preferred = prefill?.season || document.getElementById('season-select')?.value;
    const nextSeason = seasons.find(({ id }) => id === preferred)?.id || season || seasons[0].id;
    selectScope(nextSeason, prefill ? 'character' : category);
    if (positiveInteger(prefill?.level)) addLevel(prefill.level);
    prefill = null;
  }

  seasonSelect.addEventListener('change', () => selectScope(seasonSelect.value, category));
  categoryButtons.forEach((button) => button.addEventListener('click', () => selectScope(season, button.dataset.category)));
  add.addEventListener('click', () => addLevel());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!season || submitting) return;
    const current = draft();
    const { fields, minLevel = 1 } = UPGRADE_REPORT_TYPES[category];
    const invalidInput = Array.from(editor.querySelectorAll('input')).find((input) => !input.validity.valid);
    if (invalidInput) {
      invalidInput.setAttribute('aria-invalid', 'true');
      invalidInput.focus();
      setStatus('invalid', 'error');
      return;
    }
    const columns = ['level', ...fields];
    const rows = current.rows.map((row) => {
      const costs = Object.fromEntries(columns.filter((key) => row[key] !== undefined && row[key] !== '')
        .map((key) => [key, Number(row[key])]));
      if (Object.hasOwn(costs, 'cost_sand')) costs.cost_sand *= RELIC_SAND_UNITS[row.sandUnit || 'white'];
      return costs;
    }).filter((row) => Object.keys(row).length);
    if (!rows.length || rows.some((row) => !Number.isSafeInteger(row.level) || row.level < minLevel
      || !fields.some((key) => Object.hasOwn(row, key))
      || fields.some((key) => Object.hasOwn(row, key) && !positiveInteger(row[key])))) {
      setStatus('invalid', 'error');
      return;
    }
    if (new Set(rows.map((row) => row.level)).size !== rows.length) {
      setStatus('duplicate', 'error');
      return;
    }

    submitting = true;
    formFields.disabled = true;
    renderControls();
    renderReference();
    setStatus('sending');
    try {
      const signature = JSON.stringify(rows);
      if (current.attempt?.signature !== signature) current.attempt = { signature, id: crypto.randomUUID() };
      const { id } = current.attempt;
      const result = await fetch('/api/sxstx/upgrade-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, season, category, rows }),
        signal: AbortSignal.timeout(15000),
      });
      if (result.status === 429) {
        setStatus('limited', 'error');
        return;
      }
      if (!result.ok) throw new Error('Submission failed');
      const receipt = await result.json();
      if (receipt.id !== id || receipt.count !== rows.length) throw new Error('Invalid submission receipt');
      current.rows = [{}];
      current.attempt = null;
      setStatus('received', 'success', receipt.count);
      void loadReference({ refreshReports: true });
      window.dispatchEvent(new CustomEvent(UPGRADE_REPORTS_UPDATED_EVENT, { detail: { season } }));
    } catch {
      setStatus('failed', 'error');
    } finally {
      submitting = false;
      formFields.disabled = false;
      renderControls();
      renderEditor();
      renderReference();
      if (prefill) activate();
    }
  });

  window.addEventListener('languagechange', () => {
    renderControls();
    renderEditor();
    renderReference();
    renderStatus();
  });
  return activate;
}
