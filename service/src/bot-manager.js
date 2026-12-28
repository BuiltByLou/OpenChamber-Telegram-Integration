import { rm } from 'node:fs/promises';
import path from 'node:path';

import { listAvailableAgents } from './agents.js';
import {
  ConfigError,
  MAX_BOTS,
  applyBotUpdate,
  createBot,
  createConfigStore,
  emptyConfig,
  publicConfig,
} from './bots.js';
import { createBridge } from './bridge.js';
import { runPoller } from './poller.js';
import { createStateStore } from './state.js';
import { createTelegram } from './telegram.js';

const bridgeSettings = (bot, typingIndicator) => ({
  'allowed-users': bot.allowedUsers,
  agent: bot.agent ?? '',
  'typing-indicator': typingIndicator ? 'true' : 'false',
});

export function createBotManager({
  host,
  dataDir,
  logger = console,
  baseUrl = 'https://api.telegram.org',
  fetchImpl = fetch,
  typingIntervalMs = 4000,
  telegramFactory,
  runPollerImpl = runPoller,
  listAgents = listAvailableAgents,
  onNoteChange,
}) {
  const configStore = createConfigStore(path.join(dataDir, 'config.json'));
  const botsDir = path.join(dataDir, 'bots');
  const makeTelegram = telegramFactory ?? ((token) => createTelegram({ token, baseUrl, fetchImpl }));

  let config = emptyConfig();
  let started = false;
  let note;
  const runtimes = new Map();
  const statuses = new Map();

  const getPublicConfig = () => publicConfig(config, statuses);

  const computeNote = () => {
    if (config.bots.length === 0) return 'Add a Telegram bot in the extension panel.';
    const rejected = config.bots.filter((bot) => statuses.get(bot.id) === 'invalid-token').map((bot) => `"${bot.name}"`);
    if (rejected.length > 0) return `Telegram rejected the token for ${rejected.join(', ')}. Update it in the extension panel.`;
    const failed = config.bots.filter((bot) => statuses.get(bot.id) === 'error').map((bot) => `"${bot.name}"`);
    if (failed.length > 0) return `The bot ${failed.join(', ')} stopped unexpectedly. Check the OpenChamber logs.`;
    return null;
  };

  const syncNote = (force = false) => {
    const next = computeNote();
    if (!force && next === note) return;
    note = next;
    try {
      const result = onNoteChange?.(next);
      if (result && typeof result.catch === 'function') {
        result.catch((error) => logger.warn(`[telegram] não consegui actualizar a nota: ${error instanceof Error ? error.message : String(error)}`));
      }
    } catch (error) {
      logger.warn(`[telegram] não consegui actualizar a nota: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const startRuntime = async (bot) => {
    const stateStore = createStateStore(path.join(botsDir, bot.id, 'state.json'));
    const telegram = makeTelegram(bot.token);
    const bridge = createBridge({ host, telegram, store: stateStore, logger, typingIntervalMs });
    await bridge.init();
    bridge.applySettings(bridgeSettings(bot, config.typingIndicator));

    const runtime = { id: bot.id, bot, bridge, telegram, controller: new AbortController(), task: null, status: 'running' };
    runtimes.set(bot.id, runtime);
    statuses.set(bot.id, 'running');

    runtime.task = Promise.resolve()
      .then(() => runPollerImpl({
        telegram,
        bridge,
        signal: runtime.controller.signal,
        logger,
        onUnauthorized: () => {
          if (runtime.status !== 'running') return;
          runtime.status = 'invalid-token';
          statuses.set(bot.id, 'invalid-token');
          bridge.dispose();
          syncNote();
        },
      }))
      .catch((error) => {
        if (runtime.status !== 'running') return;
        runtime.status = 'error';
        statuses.set(bot.id, 'error');
        logger.error(`[telegram] bot "${bot.name}" parou: ${error instanceof Error ? error.message : String(error)}`);
        syncNote();
      })
      .finally(() => {
        if (runtime.status !== 'running') return;
        runtime.status = 'error';
        statuses.set(bot.id, 'error');
        logger.error(`[telegram] bot "${bot.name}" terminou inesperadamente.`);
        syncNote();
      });

    return runtime;
  };

  const stopRuntime = async (id) => {
    const runtime = runtimes.get(id);
    if (!runtime) return;
    runtimes.delete(id);
    runtime.status = 'stopped';
    statuses.set(id, 'stopped');
    runtime.controller.abort();
    runtime.bridge.dispose();
    try {
      await runtime.task;
    } catch {
      void 0;
    }
  };

  const start = async () => {
    if (started) return;
    started = true;
    config = await configStore.load();
    for (const bot of config.bots) {
      statuses.set(bot.id, 'starting');
      try {
        await startRuntime(bot);
      } catch (error) {
        statuses.set(bot.id, 'error');
        logger.error(`[telegram] não consegui iniciar o bot "${bot.name}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    syncNote(true);
  };

  const addBot = async (input) => {
    if (config.bots.length >= MAX_BOTS) throw new ConfigError(`At most ${MAX_BOTS} bots are supported.`);
    const bot = createBot(input, { existingIds: config.bots.map((entry) => entry.id) });
    const next = { ...config, bots: [...config.bots, bot] };
    await configStore.save(next);
    config = next;
    statuses.set(bot.id, 'starting');
    try {
      await startRuntime(bot);
    } catch (error) {
      statuses.set(bot.id, 'error');
      logger.error(`[telegram] não consegui iniciar o bot "${bot.name}": ${error instanceof Error ? error.message : String(error)}`);
    }
    syncNote();
    return getPublicConfig();
  };

  const updateBot = async (id, patch = {}) => {
    const index = config.bots.findIndex((bot) => bot.id === id);
    if (index < 0) throw new ConfigError('Bot not found.', 404);
    const existing = config.bots[index];
    const updated = applyBotUpdate(existing, patch);
    const next = { ...config, bots: config.bots.map((bot, position) => (position === index ? updated : bot)) };
    await configStore.save(next);
    config = next;

    const hasNewToken = typeof patch?.token === 'string' && patch.token.trim().length > 0;
    if (hasNewToken) {
      await stopRuntime(id);
      statuses.set(id, 'starting');
      try {
        await startRuntime(updated);
      } catch (error) {
        statuses.set(id, 'error');
        logger.error(`[telegram] não consegui reiniciar o bot "${updated.name}": ${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      const runtime = runtimes.get(id);
      if (runtime) {
        runtime.bot = updated;
        runtime.bridge.applySettings(bridgeSettings(updated, config.typingIndicator));
      }
    }
    syncNote();
    return getPublicConfig();
  };

  const removeBot = async (id) => {
    const existing = config.bots.find((bot) => bot.id === id);
    if (!existing) throw new ConfigError('Bot not found.', 404);
    const next = { ...config, bots: config.bots.filter((bot) => bot.id !== id) };
    await configStore.save(next);
    config = next;
    await stopRuntime(id);
    statuses.delete(id);
    await rm(path.join(botsDir, id), { recursive: true, force: true }).catch((error) => {
      logger.warn(`[telegram] não consegui apagar o estado do bot "${existing.name}": ${error instanceof Error ? error.message : String(error)}`);
    });
    syncNote();
    return getPublicConfig();
  };

  const setTypingIndicator = async (value) => {
    if (typeof value !== 'boolean') throw new ConfigError('typingIndicator must be true or false.');
    const next = { ...config, typingIndicator: value };
    await configStore.save(next);
    config = next;
    for (const runtime of runtimes.values()) {
      runtime.bridge.applySettings(bridgeSettings(runtime.bot, config.typingIndicator));
    }
    return getPublicConfig();
  };

  const handleSessionEvent = async (request) => {
    for (const runtime of [...runtimes.values()]) {
      try {
        const result = await runtime.bridge.handleSessionEvent(request);
        if (result && result.ok === false) return result;
      } catch (error) {
        logger.error(`[telegram] falha ao entregar evento ao bot "${runtime.bot.name}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { ok: true };
  };

  const stopAll = async () => {
    for (const id of [...runtimes.keys()]) await stopRuntime(id);
  };

  return {
    start,
    getPublicConfig,
    getNote: () => note,
    addBot,
    updateBot,
    removeBot,
    setTypingIndicator,
    handleSessionEvent,
    getAvailableAgents: () => listAgents(),
    stopAll,
  };
}
