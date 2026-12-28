import test from 'node:test';
import assert from 'node:assert/strict';

import { parseSettings } from '../service/src/config.js';

test('parses token, allowed users and agent', () => {
  const parsed = parseSettings({
    token: '  123:abc  ',
    'allowed-users': '42, 77\n42 telegram:99 tg:100',
    agent: '  dev  ',
  });
  assert.equal(parsed.token, '123:abc');
  assert.equal(parsed.agent, 'dev');
  assert.deepEqual([...parsed.allowedUsers], ['42', '77', '99', '100']);
  assert.deepEqual(parsed.invalidAllowedUsers, []);
  assert.equal(parsed.problem, null);
});

test('empty agent means the default OpenCode agent', () => {
  const parsed = parseSettings({ token: '123:abc', 'allowed-users': '42', agent: '   ' });
  assert.equal(parsed.agent, null);
});

test('typing indicator defaults to on and understands boolean strings', () => {
  assert.equal(parseSettings({ token: '123:abc', 'allowed-users': '42' }).typingIndicator, true);
  assert.equal(parseSettings({ token: '123:abc', 'allowed-users': '42', 'typing-indicator': 'true' }).typingIndicator, true);
  assert.equal(parseSettings({ token: '123:abc', 'allowed-users': '42', 'typing-indicator': 'false' }).typingIndicator, false);
  assert.equal(parseSettings({ token: '123:abc', 'allowed-users': '42', 'typing-indicator': false }).typingIndicator, false);
  assert.equal(parseSettings({ token: '123:abc', 'allowed-users': '42', 'typing-indicator': 'surprise' }).typingIndicator, true);
});

test('missing token reports a configuration problem naming Token', () => {
  const parsed = parseSettings({ 'allowed-users': '42', agent: 'dev' });
  assert.equal(parsed.token, null);
  assert.match(parsed.problem, /Token/);
});

test('missing allowed users reports a configuration problem naming Allowed User', () => {
  const parsed = parseSettings({ token: '123:abc', 'allowed-users': 'nope' });
  assert.equal(parsed.allowedUsers.size, 0);
  assert.deepEqual(parsed.invalidAllowedUsers, ['nope']);
  assert.match(parsed.problem, /Allowed User/);
});
