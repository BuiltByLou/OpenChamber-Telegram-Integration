import { normalizeAllowedUsers } from '../../shared/bot-validation.js';

const parseBoolean = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'on', 'yes'].includes(normalized)) return true;
  if (['false', '0', 'off', 'no'].includes(normalized)) return false;
  return fallback;
};

export function parseBotSettings(raw = {}) {
  const agent = typeof raw.agent === 'string' && raw.agent.trim() ? raw.agent.trim() : null;
  const typingIndicator = parseBoolean(raw['typing-indicator'], true);
  const users = normalizeAllowedUsers(raw['allowed-users']);
  return {
    agent,
    typingIndicator,
    allowedUsers: new Set(users.ids),
    invalidAllowedUsers: users.invalid,
  };
}

export function parseSettings(raw = {}) {
  const token = typeof raw.token === 'string' ? raw.token.trim() : '';
  const bot = parseBotSettings(raw);
  let problem = null;
  if (!token) {
    problem = 'Falta o Token do bot do Telegram nas opções da extensão.';
  } else if (bot.allowedUsers.size === 0) {
    problem = 'Falta o Allowed User (ID numérico do Telegram) nas opções da extensão.';
  }
  return { token: token || null, ...bot, problem };
}
