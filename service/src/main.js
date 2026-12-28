import os from 'node:os';
import path from 'node:path';

import {
  createServiceHost,
  OPENCHAMBER_SERVICE_DATA_DIR,
  readSessionEventRequest,
} from '@openchamber/sdk';

import { createBridge } from './bridge.js';
import { runPoller } from './poller.js';
import { createServiceServer } from './server.js';
import { createStateStore } from './state.js';
import { createTelegram } from './telegram.js';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';
if (!port || !serviceToken) {
  console.error('[telegram] OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
  process.exit(1);
}

const dataDir = process.env[OPENCHAMBER_SERVICE_DATA_DIR] || path.join(os.tmpdir(), 'openchamber-telegram');
const telegramApiBase = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
const refreshMs = 5_000;

const host = createServiceHost({ env: process.env });
const store = createStateStore(path.join(dataDir, 'state.json'));

let currentTelegram = null;
const telegram = {
  sendMessage: (...args) => {
    if (!currentTelegram) throw new Error('Telegram token is not configured.');
    return currentTelegram.sendMessage(...args);
  },
  sendChatAction: (...args) => {
    if (!currentTelegram) throw new Error('Telegram token is not configured.');
    return currentTelegram.sendChatAction(...args);
  },
  answerCallbackQuery: (...args) => {
    if (!currentTelegram) throw new Error('Telegram token is not configured.');
    return currentTelegram.answerCallbackQuery(...args);
  },
  editMessageText: (...args) => {
    if (!currentTelegram) throw new Error('Telegram token is not configured.');
    return currentTelegram.editMessageText(...args);
  },
};

const bridge = createBridge({ host, telegram, store, logger: console });

let stopping = false;
let configuredToken = null;
let invalidToken = null;
let configurationNote = null;
let pollerController = null;
let pollerTask = null;

const setNote = async (message) => {
  if (configurationNote === message) return;
  configurationNote = message;
  try {
    await host.needsConfiguration(message);
  } catch (error) {
    console.error(`[telegram] não consegui actualizar a nota de configuração: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const stopPoller = () => {
  if (pollerController) {
    pollerController.abort();
    pollerController = null;
  }
  pollerTask = null;
};

const startPoller = (token) => {
  stopPoller();
  const controller = new AbortController();
  pollerController = controller;
  const instance = currentTelegram;

  pollerTask = runPoller({
    telegram: instance,
    bridge,
    signal: controller.signal,
    logger: console,
    onUnauthorized: () => {
      invalidToken = token;
      bridge.dispose();
      void setNote('Token do Telegram inválido. Corrige o campo Token nas opções da extensão.');
    },
  }).catch((error) => {
    console.error(`[telegram] polling terminou: ${error instanceof Error ? error.message : String(error)}`);
  }).finally(() => {
    if (pollerController === controller) {
      pollerController = null;
      pollerTask = null;
    }
  });
};

const refreshSettings = async () => {
  let raw;
  try {
    raw = await host.readSettings();
  } catch (error) {
    console.error(`[telegram] não consegui ler as opções: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  const parsed = bridge.applySettings(raw);

  if (parsed.token !== configuredToken) {
    stopPoller();
    bridge.dispose();
    configuredToken = parsed.token;
    invalidToken = null;
    currentTelegram = null;
    if (parsed.token) currentTelegram = createTelegram({ token: parsed.token, baseUrl: telegramApiBase });
  }

  if (parsed.problem) {
    stopPoller();
    bridge.dispose();
    await setNote(parsed.problem);
    return;
  }

  if (invalidToken === parsed.token) return;

  await setNote(null);
  if (!pollerTask && currentTelegram) startPoller(parsed.token);
};

let server = null;

const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  stopPoller();
  bridge.dispose();
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  process.exit(0);
};

server = createServiceServer({
  bridge,
  token: serviceToken,
  parseSessionEvent: readSessionEventRequest,
  logger: console,
});

try {
  await bridge.init();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
} catch (error) {
  console.error(`[telegram] não consegui iniciar o serviço: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await refreshSettings().catch((error) => {
  console.error(`[telegram] não consegui carregar as opções: ${error instanceof Error ? error.message : String(error)}`);
});

const refreshLoop = async () => {
  while (!stopping) {
    await new Promise((resolve) => setTimeout(resolve, refreshMs));
    if (stopping) return;
    await refreshSettings();
  }
};
void refreshLoop();
