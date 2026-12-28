const splitEntries = (value) => String(value ?? '').split(/[\s,;]+/).filter(Boolean);

export function parseSettings(raw = {}) {
  const token = typeof raw.token === 'string' ? raw.token.trim() : '';
  const agent = typeof raw.agent === 'string' && raw.agent.trim() ? raw.agent.trim() : null;
  const allowedUsers = new Set();
  const invalidAllowedUsers = [];

  for (const entry of splitEntries(raw['allowed-users'])) {
    const id = entry.replace(/^(?:telegram|tg):/i, '');
    if (/^\d+$/.test(id)) allowedUsers.add(id);
    else invalidAllowedUsers.push(entry);
  }

  let problem = null;
  if (!token) {
    problem = 'Falta o Token do bot do Telegram nas opções da extensão.';
  } else if (allowedUsers.size === 0) {
    problem = 'Falta o Allowed User (ID numérico do Telegram) nas opções da extensão.';
  }

  return {
    token: token || null,
    agent,
    allowedUsers,
    invalidAllowedUsers,
    problem,
  };
}
