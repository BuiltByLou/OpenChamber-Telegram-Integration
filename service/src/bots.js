import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { validateBotInput } from '../../shared/bot-validation.js';

export const MAX_BOTS = 20;

export class ConfigError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ConfigError';
    this.status = status;
  }
}

export const emptyConfig = () => ({ version: 1, typingIndicator: true, bots: [] });

const newBotId = () => `bot_${randomUUID()}`;
const isText = (value) => typeof value === 'string' && value.length > 0;

const normalizeBot = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!isText(value.id) || !isText(value.name) || !isText(value.token)) return null;
  if (typeof value.allowedUsers !== 'string') return null;
  const agent = typeof value.agent === 'string' && value.agent.trim() ? value.agent.trim() : null;
  return {
    id: value.id,
    name: value.name.trim(),
    token: value.token.trim(),
    allowedUsers: value.allowedUsers,
    agent,
  };
};

export const normalizeConfig = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyConfig();
  const typingIndicator = typeof raw.typingIndicator === 'boolean' ? raw.typingIndicator : true;
  const seen = new Set();
  const bots = [];
  if (Array.isArray(raw.bots)) {
    for (const entry of raw.bots) {
      const bot = normalizeBot(entry);
      if (!bot || seen.has(bot.id)) continue;
      seen.add(bot.id);
      bots.push(bot);
    }
  }
  return { version: 1, typingIndicator, bots };
};

export function createConfigStore(filePath) {
  let writing = Promise.resolve();
  let sequence = 0;

  const load = async () => {
    try {
      return normalizeConfig(JSON.parse(await readFile(filePath, 'utf8')));
    } catch {
      return emptyConfig();
    }
  };

  const write = async (config) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${++sequence}`;
    try {
      await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await rename(tmp, filePath);
    } catch (error) {
      await rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  };

  const save = (config) => {
    const run = writing.then(() => write(normalizeConfig(config)));
    writing = run.catch(() => {});
    return run;
  };

  return { load, save };
}

export function createBot(input, { id = newBotId(), existingIds = [] } = {}) {
  if (existingIds.includes(id)) throw new ConfigError('Bot ID already exists.');
  const check = validateBotInput(input, { requireToken: true });
  if (!check.ok) throw new ConfigError(check.error);
  return { id, ...check.value };
}

export function applyBotUpdate(bot, patch = {}) {
  const merged = {
    name: patch.name !== undefined ? patch.name : bot.name,
    token: typeof patch.token === 'string' && patch.token.trim() ? patch.token : bot.token,
    allowedUsers: patch.allowedUsers !== undefined ? patch.allowedUsers : bot.allowedUsers,
    agent: patch.agent !== undefined ? patch.agent : (bot.agent ?? ''),
  };
  const check = validateBotInput(merged, { requireToken: true });
  if (!check.ok) throw new ConfigError(check.error);
  return { ...bot, ...check.value };
}

export function publicConfig(config, statuses = new Map()) {
  const statusOf = (id) => (typeof statuses.get === 'function' ? statuses.get(id) : statuses[id]) ?? 'stopped';
  return {
    typingIndicator: config.typingIndicator,
    bots: config.bots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      allowedUsers: bot.allowedUsers,
      agent: bot.agent ?? '',
      hasToken: Boolean(bot.token),
      status: statusOf(bot.id),
    })),
  };
}
