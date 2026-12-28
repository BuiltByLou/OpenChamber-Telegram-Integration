import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeAllowedUsers, validateBotInput } from '../shared/bot-validation.js';

test('allowed users are normalized to unique numeric IDs and invalid entries are reported', () => {
  const users = normalizeAllowedUsers(' 42, 77\n42 telegram:99 tg:100 nope @user ');
  assert.deepEqual(users.ids, ['42', '77', '99', '100']);
  assert.deepEqual(users.invalid, ['nope', '@user']);
  assert.equal(users.value, '42, 77, 99, 100');
});

test('validateBotInput requires name, token on create, numeric allowed users and normalizes fields', () => {
  assert.deepEqual(validateBotInput({ name: '  Recipes  ', token: ' 123:abc ', allowedUsers: '42, 42', agent: ' dev ' }), {
    ok: true,
    value: { name: 'Recipes', token: '123:abc', allowedUsers: '42', agent: 'dev' },
  });
  assert.deepEqual(validateBotInput({ name: 'Recipes', token: '123:abc', allowedUsers: '42', agent: '  ' }), {
    ok: true,
    value: { name: 'Recipes', token: '123:abc', allowedUsers: '42', agent: null },
  });
});

test('validateBotInput reports each invalid field', () => {
  assert.equal(validateBotInput({ name: '', token: 'x', allowedUsers: '42' }).field, 'name');
  assert.equal(validateBotInput({ name: 'Bot', token: '', allowedUsers: '42' }).field, 'token');
  assert.equal(validateBotInput({ name: 'Bot', token: 'x', allowedUsers: 'nope' }).field, 'allowedUsers');
  assert.equal(validateBotInput({ name: 'Bot', token: 'x', allowedUsers: '' }).field, 'allowedUsers');
  assert.equal(validateBotInput({ name: 'x'.repeat(65), token: 'x', allowedUsers: '42' }).field, 'name');
  assert.equal(validateBotInput({ name: 'Bot', token: 'x', allowedUsers: '42', agent: 'a'.repeat(129) }).field, 'agent');
});

test('validateBotInput can allow a blank token when updating an existing bot', () => {
  const result = validateBotInput({ name: 'Bot', token: '', allowedUsers: '42' }, { requireToken: false });
  assert.equal(result.ok, true);
  assert.equal(result.value.token, '');
});
