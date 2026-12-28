export function normalizeAllowedUsers(value) {
  const ids = [];
  const invalid = [];
  for (const entry of String(value ?? '').split(/[\s,;]+/).filter(Boolean)) {
    const id = entry.replace(/^(?:telegram|tg):/i, '');
    if (/^\d+$/.test(id)) {
      if (!ids.includes(id)) ids.push(id);
    } else {
      invalid.push(entry);
    }
  }
  return { ids, invalid, value: ids.join(', ') };
}

export function validateBotInput(input, { requireToken = true } = {}) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (!name) return { ok: false, field: 'name', error: 'Name is required.' };
  if (name.length > 64) return { ok: false, field: 'name', error: 'Name must be at most 64 characters.' };

  const token = typeof input?.token === 'string' ? input.token.trim() : '';
  if (requireToken && !token) return { ok: false, field: 'token', error: 'Bot token is required.' };
  if (token.length > 256) return { ok: false, field: 'token', error: 'Bot token is too long.' };

  const users = normalizeAllowedUsers(input?.allowedUsers);
  if (users.invalid.length > 0) {
    return {
      ok: false,
      field: 'allowedUsers',
      error: `Allowed users must be numeric Telegram IDs. Invalid: ${users.invalid.join(', ')}`,
    };
  }
  if (users.ids.length === 0) {
    return { ok: false, field: 'allowedUsers', error: 'Add at least one numeric Telegram user ID.' };
  }

  const agent = typeof input?.agent === 'string' ? input.agent.trim() : '';
  if (agent.length > 128) return { ok: false, field: 'agent', error: 'Agent ID must be at most 128 characters.' };

  return {
    ok: true,
    value: {
      name,
      token,
      allowedUsers: users.value,
      agent: agent || null,
    },
  };
}
