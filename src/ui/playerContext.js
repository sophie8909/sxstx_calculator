import {
  deriveServerContext, findServerById, normalizePlayerNumber, parsePlayerNumber, resolvePlayerContext,
} from '../core/serverWorlds.js';
import { t } from '../i18n-inline.js';

export function createPlayerContext({
  document, window, globalStore, state, fetchServerRows, readCalculatorData, writeCalculatorData,
  initTargetTimeControls, updateTargetTimeFormDefaults,
}) {
  let events;
  let request = 0;

  function dispose() {
    request++;
    events?.abort();
  }

  async function initGlobalContext(containers, saved = {}) {
    const serverSelect = document.getElementById('server-select');
    const playerInput = document.getElementById('player-code-input');
    const playerError = document.getElementById('player-code-error');
    if (!serverSelect || !playerInput) return;

    const currentRequest = ++request;
    const servers = await fetchServerRows();
    if (request !== currentRequest) return;
    events?.abort();
    events = new AbortController();
    const { signal } = events;
    const current = globalStore.getState();
    const savedPlayerNumber = normalizePlayerNumber(saved['player-code-input'] ?? saved.playerNumber ?? current.playerNumber);
    const savedServerValue = String(saved['server-select'] ?? saved.serverId ?? saved.serverName ?? current.serverId ?? '').trim();
    const savedServer = findServerById(servers, savedServerValue)
      || servers.find((server) => server.server_name === savedServerValue)
      || null;
    let syncGeneration = 0;

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.disabled = true;
    placeholder.textContent = t('server_select_placeholder');
    serverSelect.replaceChildren(placeholder);
    servers.forEach((server) => {
      const option = document.createElement('option');
      option.value = String(server.server_id);
      option.dataset.serverId = String(server.server_id);
      option.dataset.serverName = server.server_name;
      option.textContent = `[${server.server_id}] ${server.server_name || t('server_unknown_name')}`;
      serverSelect.appendChild(option);
    });

    const ensureServerOption = (serverId, serverName) => {
      if (!serverId) return null;
      let option = [...serverSelect.options].find((candidate) => candidate.value === serverId);
      if (!option) {
        option = document.createElement('option');
        option.value = serverId;
        option.dataset.serverId = serverId;
        option.dataset.serverName = serverName || t('server_unknown_name');
        option.textContent = `[${serverId}] ${option.dataset.serverName}`;
        serverSelect.appendChild(option);
      }
      return option;
    };

    const persistLegacyCompatibility = (context) => {
      const data = readCalculatorData();
      data['player-code-input'] = context.playerNumber;
      data['server-select'] = context.serverId;
      writeCalculatorData(data);
    };

    const notifyContext = (context, source, previous) => {
      const changed = ['playerNumber', 'playerSuffix', 'serverId', 'serverName', 'realmCode', 'realm', 'world']
        .some((key) => previous[key] !== context[key]);
      Object.assign(state, {
        playerNumber: context.playerNumber,
        playerSuffix: context.playerSuffix,
        serverName: context.serverName,
        realmCode: context.realmCode,
        worldNumber: context.worldNumber,
      });
      if (!changed) return false;
      globalStore.update({ ...context, parsedServer: context.server });
      window.dispatchEvent(new CustomEvent('sxstx:global-context-change', { detail: { ...context, source } }));
      return true;
    };

    const syncContext = async (source, inputValue, requestedServerId = '') => {
      const generation = ++syncGeneration;
      const previous = globalStore.getState();
      const normalizedInput = normalizePlayerNumber(inputValue);
      const next = resolvePlayerContext({
        source,
        playerNumber: normalizedInput,
        serverId: requestedServerId,
        serverRows: servers,
        unknownName: t('server_unknown_name'),
      });
      playerInput.value = source === 'server-select' && next.playerNumber !== normalizedInput
        ? next.playerNumber
        : inputValue;
      if (next.serverId) {
        ensureServerOption(next.serverId, next.serverName);
        serverSelect.value = next.serverId;
      } else {
        serverSelect.value = '';
      }

      if (playerError) {
        playerError.textContent = normalizedInput && !/^\d{12}$/.test(normalizedInput)
          ? t('player_code_invalid')
          : '';
      }

      const didChange = notifyContext(next, source, previous);
      if (didChange) persistLegacyCompatibility(next);
      if (generation !== syncGeneration || !didChange) return;

      if (source !== 'initial-load' && next.serverId !== previous.serverId) {
        await initTargetTimeControls(containers, () => !signal.aborted);
        if (!signal.aborted) updateTargetTimeFormDefaults();
      }
    };

    if (savedPlayerNumber) playerInput.value = savedPlayerNumber;
    serverSelect.addEventListener('change', () => {
      void syncContext('server-select', playerInput.value, serverSelect.value);
    }, { signal });
    playerInput.addEventListener('input', () => {
      void syncContext('player-input', playerInput.value);
    }, { signal });

    const savedPlayer = parsePlayerNumber(savedPlayerNumber, servers);
    const initialServerId = savedPlayer.ok
      ? savedPlayer.serverId
      : deriveServerContext(savedServer?.server_id || savedServerValue, servers).serverId || '';
    await syncContext('initial-load', savedPlayer.ok ? savedPlayerNumber : playerInput.value, initialServerId);
    if (signal.aborted) return;
    await initTargetTimeControls(containers, () => !signal.aborted);
    window.addEventListener('languagechange', () => {
      placeholder.textContent = t('server_select_placeholder');
      Array.from(serverSelect.options).forEach((option) => {
        if (!option.value) return;
        option.textContent = `[${option.value}] ${option.dataset.serverName || t('server_unknown_name')}`;
      });
    }, { signal });
  }

  return { initGlobalContext, dispose };
}
