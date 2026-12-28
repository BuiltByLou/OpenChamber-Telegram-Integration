import os from 'node:os';
import path from 'node:path';

import {
  createServiceHost,
  OPENCHAMBER_SERVICE_DATA_DIR,
  readSessionEventRequest,
} from '@openchamber/sdk';

import { createBotManager } from './bot-manager.js';
import { createServiceServer } from './server.js';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';
if (!port || !serviceToken) {
  console.error('[telegram] OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
  process.exit(1);
}

const dataDir = process.env[OPENCHAMBER_SERVICE_DATA_DIR] || path.join(os.tmpdir(), 'openchamber-telegram');
const telegramApiBase = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';

const host = createServiceHost({ env: process.env });
const manager = createBotManager({
  host,
  dataDir,
  logger: console,
  baseUrl: telegramApiBase,
  onNoteChange: async (note) => {
    await host.needsConfiguration(note);
  },
});

let stopping = false;
let server = null;

const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  try {
    await manager.stopAll();
  } catch (error) {
    console.error(`[telegram] falha ao parar os bots: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  process.exit(0);
};

server = createServiceServer({
  manager,
  token: serviceToken,
  parseSessionEvent: readSessionEventRequest,
  logger: console,
});

try {
  await manager.start();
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
