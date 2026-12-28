import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  ConfigError,
  applyBotUpdate,
  createBot,
  createConfigStore,
  emptyConfig,
  publicConfig,
} from '../service/src/bots.js';

const tempDir = () => mkdtemp(path.join(os.tmpdir(), 'oc-telegram-bots-'));

test('createBot normalizes fields and generates an id', () => {
  const bot = createBot({ name: '  Recipes ', token: ' 123:abc ', allowedUsers: '42, 42', agent: 'dev' }, { id: 'bot_test' });
  assert.deepEqual(bot, {
    id: 'bot_test',
    name: 'Recipes',
    token: '123:abc',
    allowedUsers: '42',
    agent: 'dev',
  });
  const generated = createBot({ name: 'Other', token: '2:def', allowedUsers: '7' });
  assert.match(generated.id, /^bot_[0-9a-f-]{36}$/);
  assert.equal(generated.agent, null);
});

test('createBot rejects invalid input and duplicate ids', () => {
  assert.throws(() => createBot({ name: '', token: '1:a', allowedUsers: '42' }), ConfigError);
  assert.throws(() => createBot({ name: 'Bot', token: '', allowedUsers: '42' }), ConfigError);
  assert.throws(() => createBot({ name: 'Bot', token: '1:a', allowedUsers: 'user' }), ConfigError);
  assert.throws(
    () => createBot({ name: 'Bot', token: '1:a', allowedUsers: '42' }, { id: 'bot_1', existingIds: ['bot_1'] }),
    ConfigError,
  );
});

test('applyBotUpdate keeps the existing token when the patch token is blank', () => {
  const bot = { id: 'bot_1', name: 'Old', token: '123:old', allowedUsers: '42', agent: 'dev' };
  const updated = applyBotUpdate(bot, { name: 'New', token: '   ', allowedUsers: '42, 77', agent: '' });
  assert.deepEqual(updated, {
    id: 'bot_1',
    name: 'New',
    token: '123:old',
    allowedUsers: '42, 77',
    agent: null,
  });
});

test('applyBotUpdate replaces the token when one is supplied', () => {
  const bot = { id: 'bot_1', name: 'Bot', token: '123:old', allowedUsers: '42', agent: 'dev' };
  const updated = applyBotUpdate(bot, { token: ' 456:new ' });
  assert.equal(updated.token, '456:new');
  assert.equal(updated.name, 'Bot');
  assert.equal(updated.agent, 'dev');
});

test('publicConfig hides tokens and includes runtime status', () => {
  const config = {
    version: 1,
    typingIndicator: false,
    bots: [
      { id: 'bot_1', name: 'One', token: '123:secret', allowedUsers: '42', agent: 'dev' },
      { id: 'bot_2', name: 'Two', token: '456:secret', allowedUsers: '77', agent: null },
    ],
  };
  const publicState = publicConfig(config, new Map([['bot_1', 'running'], ['bot_2', 'invalid-token']]));
  assert.deepEqual(publicState, {
    typingIndicator: false,
    bots: [
      { id: 'bot_1', name: 'One', allowedUsers: '42', agent: 'dev', hasToken: true, status: 'running' },
      { id: 'bot_2', name: 'Two', allowedUsers: '77', agent: '', hasToken: true, status: 'invalid-token' },
    ],
  });
  assert.equal(JSON.stringify(publicState).includes('secret'), false);
});

test('config store round-trips bots, defaults on missing/corrupt files and writes mode 0600', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'nested', 'config.json');
  const store = createConfigStore(file);
  assert.deepEqual(await store.load(), emptyConfig());

  const config = {
    version: 1,
    typingIndicator: false,
    bots: [{ id: 'bot_1', name: 'One', token: '123:secret', allowedUsers: '42', agent: 'dev' }],
  };
  await store.save(config);
  assert.deepEqual(await createConfigStore(file).load(), config);
  assert.equal((await stat(file)).mode & 0o777, 0o600);

  await writeFile(file, '{bad json');
  assert.deepEqual(await store.load(), emptyConfig());
});

test('config store drops malformed bots and keeps valid ones', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'config.json');
  await writeFile(file, JSON.stringify({
    typingIndicator: false,
    bots: [
      { id: 'bot_ok', name: 'Ok', token: '1:a', allowedUsers: '42', agent: 'dev' },
      { id: '', name: 'No id', token: '1:b', allowedUsers: '42' },
      { id: 'bot_no_token', name: 'No token', allowedUsers: '42' },
      'nope',
    ],
  }));
  const loaded = await createConfigStore(file).load();
  assert.equal(loaded.typingIndicator, false);
  assert.deepEqual(loaded.bots, [{ id: 'bot_ok', name: 'Ok', token: '1:a', allowedUsers: '42', agent: 'dev' }]);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).bots.length, 4);
});
