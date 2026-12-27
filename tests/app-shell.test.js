import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('application shell defines five canonical features and responsive navigation', async () => {
  const [shell, layout, components] = await Promise.all([
    read('src/app/shell.js'), read('src/styles/layout.css'), read('src/shared/components.js'),
  ]);
  for (const tool of ['primordial', 'equipment', 'gift', 'world-rally', 'contribution']) {
    assert.match(shell, new RegExp(`['"]${tool}['"]`));
  }
  assert.match(shell, /desktop-feature-nav/);
  assert.match(shell, /mobile-navigation/);
  assert.match(layout, /--sidebar-width/);
  assert.match(layout, /@media \(max-width: 639px\)/);
  assert.match(components, /ariaSelected/);
  assert.match(components, /ArrowLeft/);
});

test('global context renders season, player, server, and status in order without a realm column', async () => {
  const [shell, layout, fantasy, store] = await Promise.all([
    read('src/app/shell.js'), read('src/styles/layout.css'), read('src/styles/fantasy.css'), read('src/app/store.js'),
  ]);
  const grid = shell.match(/<div class="context-grid" id="context-fields">([\s\S]*?)<\/div>`;/)?.[1] || '';
  const orderedIds = [...grid.matchAll(/id="(context-[^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(orderedIds, ['context-season', 'context-player', 'context-server', 'context-status']);
  assert.doesNotMatch(shell, /context-realm-value|context-world-value|context-summary|copy\.realm|copy\.world/);
  assert.match(layout, /grid-template-columns: minmax\(150px, \.8fr\) minmax\(210px, 1fr\) minmax\(280px, 1\.4fr\) minmax\(190px, \.9fr\)/);
  assert.match(fantasy, /grid-template-columns: minmax\(150px,.8fr\) minmax\(210px,1fr\) minmax\(280px,1.4fr\) minmax\(190px,.9fr\)/);
  assert.doesNotMatch(fantasy, /\.context-grid > \*:last-child \{ grid-column: 1 \/ -1/);
  assert.match(store, /'realmCode', 'realm', 'world'/);
  assert.match(store, /worldNumber: null/);
});

test('Primordial workspace exposes exactly three independent layouts and transfer actions', async () => {
  const shell = await read('src/app/shell.js');
  assert.match(shell, /id: 'primordial-workspace'/);
  assert.match(shell, /panel\.prepend\(byId\('target-time-card'\), tabs\.tabList, \.\.\.tabs\.panels\)/);
  const resourceAppend = shell.match(/const resourcePanel = tabs\.panels\[2\];[\s\S]*?resourcePanel\.append\(([\s\S]*?)\);/)?.[1] || '';
  assert.doesNotMatch(resourceAppend, /target-time-card/);
  assert.equal((shell.match(/\{ id: 'target', label: copy\.primordialTabs/g) || []).length, 1);
  assert.equal((shell.match(/\{ id: 'experience', label: copy\.primordialTabs/g) || []).length, 1);
  assert.equal((shell.match(/\{ id: 'resources', label: copy\.primordialTabs/g) || []).length, 1);
  assert.match(shell, /applyCharacter/);
  assert.match(shell, /applyAll/);
  assert.match(shell, /character-exp-target/);
  assert.match(shell, /target-character/);
});

test('source markup has one global player number and no obsolete quick-navigation component', async () => {
  const html = await read('index.html');
  assert.equal((html.match(/id="player-code-input"/g) || []).length, 1);
  assert.doesNotMatch(html, /id="section-side-nav"/);
  assert.doesNotMatch(html, /id="app-loading-overlay"/);
});

test('shared controls and design tokens are centralized', async () => {
  const [tokens, fantasy, components] = await Promise.all([
    read('src/styles/tokens.css'), read('src/styles/fantasy.css'), read('src/styles/components.css'),
  ]);
  assert.match(tokens, /--primary: #167f7a/);
  assert.match(tokens, /--content-max: 1500px/);
  assert.match(fantasy, /min-height: var\(--control-height\)/);
  assert.match(components, /\.btn-primary/);
  assert.match(components, /\.global-data-status/);
});


test('contribution workspace keeps server reporting and supports a direct upgrade-report link', async () => {
  const shell = await read('src/app/shell.js');
  const contributionBlock = shell.match(/function prepareContributionTabs[\s\S]*?\r?\n}\r?\n\r?\nfunction updateLabels/)?.[0] || '';
  assert.match(contributionBlock, /id: 'target-time'/);
  assert.match(contributionBlock, /id: 'upgrades'/);
  assert.match(contributionBlock, /mountUpgradeReports\(tabs.panels\[1\]\)/);
  assert.match(contributionBlock, /URLSearchParams\(location.search\).get\('section'\) === 'upgrades'/);
  assert.match(shell, /contributionTabs: \['伺服器與時間', '升級需求'\]/);
  assert.match(shell, /contributionTabs: \['服务器与时间', '升级需求'\]/);
  assert.match(shell, /contributionTabs: \['Server & time', 'Upgrade costs'\]/);
});
