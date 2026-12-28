import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createBotManager } from '../service/src/bot-manager.js';
import { ConfigError } from '../service/src/bots.js';

const silentLogger = { info() {}, warn() {}, error() {} };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeHost() {
  let counter = 0;
  const calls = [];
  return {
    calls,
    host: {
      sessions: {
        async start(input) {
          calls.push({ method: 'start', input });
          return { sessionId: `ses_${++counter}`, directory: '/tmp/chat' };
        },
        async send(sessionId, prompt) {
          calls.push({ method: 'send', sessionId, prompt });
          return { sent: true };
        },
        async stop(sessionId) {
          calls.push({ method: 'stop', sessionId });
          return { stopped: true };
        },
        async status(sessionId) {
          calls.push({ method: 'status', sessionId });
          return { status: 'idle' };
        },
        async answerPermission(sessionId, requestId, answer) {
          calls.push({ method: 'answerPermission', sessionId, requestId, answer });
          return { answered: true };
        },
        async answerForm(sessionId, formId, values) {
          calls.push({ method: 'answerForm', sessionId, formId, values });
          return { answered: true };
        },
      },
    },
  };
}

async function setupManager() {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'oc-telegram-manager-'));
  const notes = [];
  const telegrams = [];
  const pollers = [];
  const { host, calls: hostCalls } = fakeHost();

  const manager = createBotManager({
    host,
    dataDir,
    logger: silentLogger,
    typingIntervalMs: 20,
    telegramFactory: (token) => {
      const tg = {
        token,
        calls: [],
        async sendMessage(chatId, text, replyMarkup) {
          tg.calls.push({ method: 'sendMessage', chatId, text, replyMarkup });
          return { message_id: tg.calls.length };
        },
        async sendChatAction(chatId, action) {
          tg.calls.push({ method: 'sendChatAction', chatId, action });
          return true;
        },
        async answerCallbackQuery() { return true; },
        async editMessageText() { return true; },
      };
      telegrams.push(tg);
      return tg;
    },
    runPollerImpl: ({ telegram, bridge, signal, onUnauthorized }) => new Promise((resolve) => {
      const poller = { telegram, bridge, signal, onUnauthorized, stopped: false };
      pollers.push(poller);
      signal.addEventListener('abort', () => {
        poller.stopped = true;
        resolve();
      }, { once: true });
    }),
    onNoteChange: (note) => { notes.push(note); },
  });

  await manager.start();
  return { manager, dataDir, notes, telegrams, pollers, hostCalls };
}

const addBot = (manager, overrides = {}) => manager.addBot({
  name: 'Recipes',
  token: '111:first',
  allowedUsers: '42',
  agent: 'dev',
  ...overrides,
});

const message = ({ text = 'olá', from = 42, chat = 100 } = {}) => ({
  update_id: 1,
  message: { message_id: 1, from: { id: from }, chat: { id: chat, type: 'private' }, text },
});

const turnFinished = (sessionId, reply) => ({
  v: 1,
  requestId: 'req_1',
  event: {
    id: 'evt_1', type: 'turn-finished', at: Date.now(),
    session: { id: sessionId, parentId: null },
    project: { directory: null }, linked: [],
  },
  content: { type: 'turn-finished', sessionTitle: null, reply, replyTruncated: false },
});

test('empty config starts with a configuration note', async () => {
  const { manager, notes } = await setupManager();
  assert.deepEqual(manager.getPublicConfig(), { typingIndicator: true, bots: [] });
  assert.match(notes.at(-1), /Add a Telegram bot/);
  await manager.stopAll();
});

test('adding bots starts one poller per bot, saves config and hides tokens', async () => {
  const { manager, pollers, telegrams, notes, dataDir } = await setupManager();
  const first = await addBot(manager);
  assert.equal(first.bots.length, 1);
  assert.deepEqual(first.bots[0], {
    id: first.bots[0].id,
    name: 'Recipes',
    allowedUsers: '42',
    agent: 'dev',
    hasToken: true,
    status: 'running',
  });
  assert.equal('token' in first.bots[0], false);
  assert.equal(pollers.length, 1);
  assert.equal(telegrams.length, 1);
  assert.equal(telegrams[0].token, '111:first');
  assert.equal(notes.at(-1), null);

  const second = await addBot(manager, { name: 'Other', token: '222:second', allowedUsers: '77', agent: '' });
  assert.equal(second.bots.length, 2);
  assert.equal(pollers.length, 2);
  assert.equal(telegrams[1].token, '222:second');
  const stored = JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8'));
  assert.equal(stored.bots.length, 2);
  assert.equal(stored.bots[1].token, '222:second');
  await manager.stopAll();
});

test('two bots with the same allowed Telegram user keep separate sessions and route replies by bot', async () => {
  const { manager, pollers, telegrams, hostCalls, dataDir } = await setupManager();
  await addBot(manager, { name: 'A', token: '111:a', agent: 'dev' });
  const both = await addBot(manager, { name: 'B', token: '222:b', agent: 'plan' });
  assert.equal(both.bots.length, 2);

  await pollers[0].bridge.handleUpdate(message({ text: 'para o bot A' }));
  await pollers[1].bridge.handleUpdate(message({ text: 'para o bot B' }));
  const starts = hostCalls.filter((call) => call.method === 'start');
  assert.deepEqual(starts.map((call) => call.input), [
    { prompt: 'para o bot A', projectId: 'openchamber:chats', agent: 'dev' },
    { prompt: 'para o bot B', projectId: 'openchamber:chats', agent: 'plan' },
  ]);
  const [botA, botB] = both.bots;

  await manager.handleSessionEvent(turnFinished('ses_1', 'Resposta A'));
  await manager.handleSessionEvent(turnFinished('ses_2', 'Resposta B'));
  assert.equal(telegrams[0].calls.some((call) => call.method === 'sendMessage' && call.text === 'Resposta A'), true);
  assert.equal(telegrams[0].calls.some((call) => call.method === 'sendMessage' && call.text === 'Resposta B'), false);
  assert.equal(telegrams[1].calls.some((call) => call.method === 'sendMessage' && call.text === 'Resposta B'), true);
  assert.equal(telegrams[1].calls.some((call) => call.method === 'sendMessage' && call.text === 'Resposta A'), false);

  const stateA = JSON.parse(await readFile(path.join(dataDir, 'bots', botA.id, 'state.json'), 'utf8'));
  const stateB = JSON.parse(await readFile(path.join(dataDir, 'bots', botB.id, 'state.json'), 'utf8'));
  assert.deepEqual(stateA.chats, { 100: 'ses_1' });
  assert.deepEqual(stateB.chats, { 100: 'ses_2' });
  await manager.stopAll();
});

test('updating name, allowed users and agent applies live without restarting the poller', async () => {
  const { manager, pollers } = await setupManager();
  const added = await addBot(manager);
  const id = added.bots[0].id;
  const poller = pollers[0];

  const updated = await manager.updateBot(id, { name: 'Renamed', allowedUsers: '99, 100', agent: 'plan' });
  assert.equal(pollers.length, 1);
  assert.equal(pollers[0], poller);
  assert.equal(updated.bots[0].name, 'Renamed');
  assert.equal(updated.bots[0].allowedUsers, '99, 100');
  assert.equal(updated.bots[0].agent, 'plan');
  assert.equal(poller.bridge.getConfig().agent, 'plan');
  assert.deepEqual([...poller.bridge.getConfig().allowedUsers], ['99', '100']);
  await manager.stopAll();
});

test('updating the token restarts the poller with the new token and keeps chat mappings', async () => {
  const { manager, pollers, telegrams, hostCalls } = await setupManager();
  const added = await addBot(manager);
  const id = added.bots[0].id;
  await pollers[0].bridge.handleUpdate(message({ text: 'primeira' }));
  assert.equal(hostCalls.filter((call) => call.method === 'start').length, 1);

  const updated = await manager.updateBot(id, { token: '999:newtoken' });
  assert.equal(updated.bots[0].hasToken, true);
  assert.equal(pollers.length, 2);
  assert.equal(pollers[0].stopped, true);
  assert.equal(telegrams.length, 2);
  assert.equal(telegrams[1].token, '999:newtoken');

  await manager.handleSessionEvent(turnFinished('ses_1', 'Ainda ligado'));
  assert.equal(telegrams[1].calls.some((call) => call.method === 'sendMessage' && call.text === 'Ainda ligado'), true);
  await manager.stopAll();
});

test('typing indicator toggle applies to every bot', async () => {
  const { manager, pollers, telegrams } = await setupManager();
  await addBot(manager, { name: 'A', token: '111:a' });
  await addBot(manager, { name: 'B', token: '222:b' });
  await pollers[0].bridge.handleUpdate(message({ text: 'primeira' }));
  assert.ok(telegrams[0].calls.some((call) => call.method === 'sendChatAction'));

  const off = await manager.setTypingIndicator(false);
  assert.equal(off.typingIndicator, false);
  assert.equal(pollers[0].bridge.getConfig().typingIndicator, false);
  assert.equal(pollers[1].bridge.getConfig().typingIndicator, false);
  const count = telegrams[0].calls.filter((call) => call.method === 'sendChatAction').length;
  await sleep(55);
  assert.equal(telegrams[0].calls.filter((call) => call.method === 'sendChatAction').length, count);

  const on = await manager.setTypingIndicator(true);
  assert.equal(on.typingIndicator, true);
  assert.equal(pollers[0].bridge.getConfig().typingIndicator, true);
  assert.equal(pollers[1].bridge.getConfig().typingIndicator, true);
  await pollers[0].bridge.handleUpdate(message({ text: '/new' }));
  await pollers[0].bridge.handleUpdate(message({ text: 'outra' }));
  await manager.stopAll();
});

test('an unauthorized bot is marked invalid and named in the note while other bots keep running', async () => {
  const { manager, pollers, notes } = await setupManager();
  await addBot(manager, { name: 'Alpha', token: '111:a' });
  await addBot(manager, { name: 'Beta', token: '222:b' });

  pollers[0].onUnauthorized();
  const state = manager.getPublicConfig();
  assert.equal(state.bots[0].status, 'invalid-token');
  assert.equal(state.bots[1].status, 'running');
  assert.equal(pollers[1].stopped, false);
  assert.match(notes.at(-1), /Alpha/);
  await manager.stopAll();
});

test('removing a bot stops its poller, deletes its state and updates the note', async () => {
  const { manager, pollers, notes, dataDir } = await setupManager();
  const added = await addBot(manager);
  const id = added.bots[0].id;
  await pollers[0].bridge.handleUpdate(message({ text: 'primeira' }));
  await access(path.join(dataDir, 'bots', id, 'state.json'));

  const state = await manager.removeBot(id);
  assert.deepEqual(state.bots, []);
  assert.equal(pollers[0].stopped, true);
  assert.match(notes.at(-1), /Add a Telegram bot/);
  await assert.rejects(() => access(path.join(dataDir, 'bots', id)));
  await manager.stopAll();
});

test('invalid input and unknown bot ids are rejected without saving', async () => {
  const { manager } = await setupManager();
  await assert.rejects(() => addBot(manager, { name: '' }), ConfigError);
  await assert.rejects(() => addBot(manager, { token: '' }), ConfigError);
  await assert.rejects(() => addBot(manager, { allowedUsers: 'abc' }), ConfigError);
  assert.deepEqual(manager.getPublicConfig().bots, []);
  await assert.rejects(() => manager.removeBot('missing'), ConfigError);
  assert.deepEqual(manager.getPublicConfig().bots, []);
  await manager.stopAll();
});
