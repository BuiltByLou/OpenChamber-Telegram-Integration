import test from 'node:test';
import assert from 'node:assert/strict';

import { createBridge } from '../service/src/bridge.js';

const settings = { token: '123:abc', 'allowed-users': '42', agent: 'dev' };
const silentLogger = { info() {}, warn() {}, error() {} };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function memoryStore(initial = { offset: 0, chats: {} }) {
  let state = structuredClone(initial);
  const saved = [];
  return {
    saved,
    async load() { return structuredClone(state); },
    async save(next) { state = structuredClone(next); saved.push(structuredClone(next)); },
  };
}

function fakeTelegram() {
  const calls = [];
  let messageId = 100;
  return {
    calls,
    async sendMessage(chatId, text, replyMarkup) {
      const id = messageId++;
      calls.push({ method: 'sendMessage', chatId, text, replyMarkup, id });
      return { message_id: id };
    },
    async sendChatAction(chatId, action) {
      calls.push({ method: 'sendChatAction', chatId, action });
      return true;
    },
    async answerCallbackQuery(callbackQueryId, text) {
      calls.push({ method: 'answerCallbackQuery', callbackQueryId, text });
      return true;
    },
    async editMessageText(chatId, messageId, text, replyMarkup) {
      calls.push({ method: 'editMessageText', chatId, messageId, text, replyMarkup });
      return true;
    },
  };
}

function fakeHost(overrides = {}) {
  const calls = [];
  let counter = 0;
  return {
    calls,
    host: {
      sessions: {
        async start(input) {
          calls.push({ method: 'start', input });
          if (overrides.start) return overrides.start(input);
          return { sessionId: `ses_${++counter}`, directory: '/tmp/chat' };
        },
        async send(sessionId, prompt) {
          calls.push({ method: 'send', sessionId, prompt });
          if (overrides.send) return overrides.send(sessionId, prompt);
          return { sent: true };
        },
        async stop(sessionId) {
          calls.push({ method: 'stop', sessionId });
          if (overrides.stop) return overrides.stop(sessionId);
          return { stopped: true };
        },
        async status(sessionId) {
          calls.push({ method: 'status', sessionId });
          if (overrides.status) return overrides.status(sessionId);
          return { status: 'idle' };
        },
        async answerPermission(sessionId, requestId, answer) {
          calls.push({ method: 'answerPermission', sessionId, requestId, answer });
          return { answered: true };
        },
        async answerForm(sessionId, formId, values) {
          calls.push({ method: 'answerForm', sessionId, formId, values });
          if (overrides.answerForm) return overrides.answerForm(sessionId, formId, values);
          return { answered: true };
        },
      },
    },
  };
}

async function setup({ settings: settingsOverride = {}, host: hostOverrides = {}, store = memoryStore(), telegram = fakeTelegram(), typingIntervalMs = 4000 } = {}) {
  const fake = fakeHost(hostOverrides);
  const bridge = createBridge({ host: fake.host, telegram, store, logger: silentLogger, typingIntervalMs });
  await bridge.init();
  bridge.applySettings({ ...settings, ...settingsOverride });
  return { bridge, hostCalls: fake.calls, host: fake.host, telegram, store };
}

function message({ updateId = 1, from = 42, chat = 100, text = 'olá', chatType = 'private' } = {}) {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      from: { id: from },
      chat: { id: chat, type: chatType },
      text,
    },
  };
}

function callback({ updateId = 1, from = 42, chat = 100, data, messageId = 500, text = 'mensagem' } = {}) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb_${updateId}`,
      from: { id: from },
      message: { message_id: messageId, chat: { id: chat, type: 'private' }, text },
      data,
    },
  };
}

function sessionEvent({ type, sessionId = 'ses_1', parentId = null, content, permission, question }) {
  return {
    v: 1,
    requestId: 'req_1',
    event: {
      id: 'evt_1',
      type,
      at: Date.now(),
      session: { id: sessionId, parentId },
      project: { directory: '/tmp/chat' },
      linked: [],
      ...(permission ? { permission } : {}),
      ...(question ? { question } : {}),
    },
    ...(content ? { content } : {}),
  };
}

test('unauthorized users, group chats and non-text messages are ignored', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ from: 99 }));
  await bridge.handleUpdate(message({ chatType: 'group' }));
  await bridge.handleUpdate({ update_id: 3, message: { message_id: 3, from: { id: 42 }, chat: { id: 100, type: 'private' }, photo: [] } });
  assert.equal(hostCalls.length, 0);
  assert.equal(telegram.calls.length, 0);
});

test('first message starts a chat session with the selected agent and saves the mapping', async () => {
  const { bridge, hostCalls, store } = await setup();
  await bridge.handleUpdate(message({ text: 'https://tiktok.com/123' }));
  assert.deepEqual(hostCalls, [{
    method: 'start',
    input: { prompt: 'https://tiktok.com/123', projectId: 'openchamber:chats', agent: 'dev' },
  }]);
  assert.deepEqual(bridge.getState().chats, { '100': 'ses_1' });
  assert.deepEqual(store.saved.at(-1).chats, { '100': 'ses_1' });
});

test('an empty agent setting omits agent so OpenCode uses its default', async () => {
  const { bridge, hostCalls } = await setup({ settings: { agent: '' } });
  await bridge.handleUpdate(message({ text: 'olá' }));
  assert.equal('agent' in hostCalls[0].input, false);
});

test('later messages are sent to the same session', async () => {
  const { bridge, hostCalls } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleUpdate(message({ updateId: 2, text: 'segunda' }));
  assert.deepEqual(hostCalls[1], { method: 'send', sessionId: 'ses_1', prompt: 'segunda' });
});

test('a stale session mapping is replaced when send reports NOT_FOUND', async () => {
  let failSend = true;
  const { bridge, hostCalls } = await setup({
    host: {
      send: async () => {
        if (failSend) {
          failSend = false;
          throw Object.assign(new Error('not found'), { code: 'NOT_FOUND' });
        }
        return { sent: true };
      },
    },
  });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleUpdate(message({ updateId: 2, text: 'segunda' }));
  assert.equal(hostCalls.filter((call) => call.method === 'start').length, 2);
  assert.deepEqual(bridge.getState().chats, { '100': 'ses_2' });
});

test('a deleted session reported as SESSION_FAILED 404 starts a new conversation instead of showing an error', async () => {
  let failSend = true;
  const { bridge, hostCalls, telegram } = await setup({
    host: {
      send: async () => {
        if (failSend) {
          failSend = false;
          throw Object.assign(new Error('Session not found: ses_deleted'), { code: 'SESSION_FAILED', status: 404 });
        }
        return { sent: true };
      },
    },
  });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleUpdate(message({ updateId: 2, text: 'https://tiktok.com/recipe/2' }));
  const starts = hostCalls.filter((call) => call.method === 'start');
  assert.equal(starts.length, 2);
  assert.equal(starts[1].input.prompt, 'https://tiktok.com/recipe/2');
  assert.deepEqual(bridge.getState().chats, { '100': 'ses_2' });
  assert.equal(telegram.calls.some((call) => call.method === 'sendMessage' && /Não consegui enviar/.test(call.text)), false);
});

test('a stale pending text question reported as SESSION_FAILED 404 falls back to sending the message', async () => {
  const { bridge, hostCalls, telegram } = await setup({
    host: {
      answerForm: async () => {
        throw Object.assign(new Error('This request is no longer waiting for an answer'), { code: 'SESSION_FAILED', status: 404 });
      },
    },
  });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'question-asked',
    question: { kind: 'form', id: 'form_gone' },
    content: {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'form_gone',
        title: 'Nome do prato?',
        fields: [{ key: 'dish', type: 'string', title: 'Prato', description: null, required: true }],
      },
    },
  }));
  await bridge.handleUpdate(message({ updateId: 2, text: 'Bacalhau' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'send', sessionId: 'ses_1', prompt: 'Bacalhau' });
  assert.equal(telegram.calls.some((call) => call.method === 'sendMessage' && /Não consegui enviar a resposta/.test(call.text)), false);
});

test('/new clears the chat mapping and the next message starts another session', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleUpdate(message({ updateId: 2, text: '/new' }));
  assert.match(telegram.calls.at(-1).text, /Nova conversa/i);
  assert.deepEqual(bridge.getState().chats, {});
  await bridge.handleUpdate(message({ updateId: 3, text: 'outra' }));
  assert.equal(hostCalls.filter((call) => call.method === 'start').length, 2);
  assert.equal(bridge.getState().chats['100'], 'ses_2');
});

test('/stop stops the mapped session', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleUpdate(message({ updateId: 2, text: '/stop' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'stop', sessionId: 'ses_1' });
  assert.match(telegram.calls.at(-1).text, /parado/i);
});

test('/stop without a conversation replies instead of calling the host', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ text: '/stop' }));
  assert.equal(hostCalls.length, 0);
  assert.match(telegram.calls.at(-1).text, /Não há conversa ativa/i);
});

test('/status reports the agent and session status', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleUpdate(message({ updateId: 2, text: '/status' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'status', sessionId: 'ses_1' });
  assert.match(telegram.calls.at(-1).text, /dev/);
  assert.match(telegram.calls.at(-1).text, /idle/);
  assert.match(telegram.calls.at(-1).text, /ses_1/);
});

test('/help lists the commands and unknown commands do not reach the agent', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: '/help' }));
  for (const command of ['/new', '/stop', '/status']) assert.match(telegram.calls.at(-1).text, new RegExp(command));
  await bridge.handleUpdate(message({ updateId: 2, text: '/desconhecido' }));
  assert.match(telegram.calls.at(-1).text, /Comando desconhecido/i);
  assert.equal(hostCalls.length, 0);
});

test('turn-finished sends the reply to the mapped chat and splits long replies', async () => {
  const { bridge, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    content: { type: 'turn-finished', sessionTitle: null, reply: 'Receita pronta', replyTruncated: false },
  }));
  assert.equal(telegram.calls.at(-1).text, 'Receita pronta');
  assert.equal(telegram.calls.at(-1).chatId, '100');

  const long = 'x'.repeat(5000);
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    content: { type: 'turn-finished', sessionTitle: null, reply: long, replyTruncated: false },
  }));
  const sent = telegram.calls.filter((call) => call.method === 'sendMessage').slice(-2);
  assert.equal(sent.map((call) => call.text).join(''), long);
  assert.ok(sent.every((call) => call.text.length <= 4096));
});

test('events for sessions that are not mapped to a Telegram chat are ignored', async () => {
  const { bridge, telegram } = await setup();
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    sessionId: 'ses_other',
    content: { type: 'turn-finished', sessionTitle: null, reply: 'olá', replyTruncated: false },
  }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    sessionId: 'ses_1',
    parentId: 'ses_parent',
    content: { type: 'turn-finished', sessionTitle: null, reply: 'olá', replyTruncated: false },
  }));
  assert.equal(telegram.calls.length, 0);
});

test('turn-failed sends the failure message', async () => {
  const { bridge, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-failed',
    content: { type: 'turn-failed', sessionTitle: null, error: { type: 'provider', message: 'sem crédito' } },
  }));
  assert.match(telegram.calls.at(-1).text, /sem crédito/);
});

test('permission-asked sends buttons and a callback answers the permission', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'permission-asked',
    permission: { requestId: 'perm_1' },
    content: { type: 'permission-asked', sessionTitle: null, action: 'shell', resources: ['yt-dlp'], message: 'Correr?' },
  }));
  const prompt = telegram.calls.find((call) => call.method === 'sendMessage' && call.replyMarkup);
  assert.match(prompt.text, /shell/);
  assert.match(prompt.text, /yt-dlp/);
  const buttons = prompt.replyMarkup.inline_keyboard.flat();
  const allow = buttons.find((button) => button.text.includes('Permitir'));
  const deny = buttons.find((button) => button.text.includes('Negar'));
  assert.ok(allow && deny);

  await bridge.handleUpdate(callback({ updateId: 2, data: allow.callback_data, messageId: prompt.id, text: prompt.text }));
  assert.deepEqual(hostCalls.at(-1), {
    method: 'answerPermission',
    sessionId: 'ses_1',
    requestId: 'perm_1',
    answer: { decision: 'allow' },
  });
  assert.equal(telegram.calls.some((call) => call.method === 'answerCallbackQuery'), true);
  assert.equal(telegram.calls.some((call) => call.method === 'editMessageText'), true);
});

test('unauthorized permission callbacks are ignored', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'permission-asked',
    permission: { requestId: 'perm_1' },
    content: { type: 'permission-asked', sessionTitle: null, action: 'shell', resources: ['yt-dlp'], message: null },
  }));
  const prompt = telegram.calls.find((call) => call.replyMarkup);
  const allow = prompt.replyMarkup.inline_keyboard.flat()[0];
  const before = hostCalls.length;
  await bridge.handleUpdate(callback({ updateId: 2, from: 99, data: allow.callback_data }));
  assert.equal(hostCalls.length, before);
});

test('a single-field choice question sends option buttons and answers the form', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'question-asked',
    question: { kind: 'form', id: 'form_1' },
    content: {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'form_1',
        title: 'Idioma?',
        fields: [{
          key: 'lang', type: 'string', title: 'Idioma', description: null, required: true,
          options: [{ value: 'pt', label: 'Português' }, { value: 'en', label: 'English' }],
        }],
      },
    },
  }));
  const prompt = telegram.calls.find((call) => call.method === 'sendMessage' && call.replyMarkup);
  const buttons = prompt.replyMarkup.inline_keyboard.flat();
  const pt = buttons.find((button) => button.text === 'Português');
  assert.ok(pt);
  await bridge.handleUpdate(callback({ updateId: 2, data: pt.callback_data, messageId: prompt.id, text: prompt.text }));
  assert.deepEqual(hostCalls.at(-1), {
    method: 'answerForm',
    sessionId: 'ses_1',
    formId: 'form_1',
    values: { lang: 'pt' },
  });
});

test('a single-field text question is answered by the next message instead of being sent as a prompt', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'question-asked',
    question: { kind: 'form', id: 'form_2' },
    content: {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'form_2',
        title: 'Nome do prato?',
        fields: [{ key: 'dish', type: 'string', title: 'Prato', description: null, required: true }],
      },
    },
  }));
  assert.match(telegram.calls.at(-1).text, /Nome do prato/);
  await bridge.handleUpdate(message({ updateId: 2, text: 'Bacalhau' }));
  assert.deepEqual(hostCalls.at(-1), {
    method: 'answerForm',
    sessionId: 'ses_1',
    formId: 'form_2',
    values: { dish: 'Bacalhau' },
  });
  assert.equal(hostCalls.some((call) => call.method === 'send'), false);
});

test('a stale pending text question falls back to sending the message as a normal prompt', async () => {
  const { bridge, hostCalls } = await setup({
    host: {
      answerForm: async () => {
        throw Object.assign(new Error('form not found'), { code: 'NOT_FOUND' });
      },
    },
  });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'question-asked',
    question: { kind: 'form', id: 'form_old' },
    content: {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'form_old',
        title: 'Nome do prato?',
        fields: [{ key: 'dish', type: 'string', title: 'Prato', description: null, required: true }],
      },
    },
  }));
  await bridge.handleUpdate(message({ updateId: 2, text: 'mensagem normal' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'send', sessionId: 'ses_1', prompt: 'mensagem normal' });
  await bridge.handleUpdate(message({ updateId: 3, text: 'outra mensagem' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'send', sessionId: 'ses_1', prompt: 'outra mensagem' });
});

test('turn-finished clears a pending question that was answered elsewhere', async () => {
  const { bridge, hostCalls } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'question-asked',
    question: { kind: 'form', id: 'form_later' },
    content: {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'form_later',
        title: 'Pergunta?',
        fields: [{ key: 'answer', type: 'string', title: 'Resposta', description: null, required: true }],
      },
    },
  }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    content: { type: 'turn-finished', sessionTitle: null, reply: 'Receita pronta', replyTruncated: false },
  }));
  await bridge.handleUpdate(message({ updateId: 2, text: 'mensagem seguinte' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'send', sessionId: 'ses_1', prompt: 'mensagem seguinte' });
});

test('a multi-field form tells the user to answer in OpenChamber and does not swallow the next message', async () => {
  const { bridge, hostCalls, telegram } = await setup();
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'question-asked',
    question: { kind: 'form', id: 'form_3' },
    content: {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'form_3',
        title: 'Detalhes',
        fields: [
          { key: 'a', type: 'string', title: 'A', description: null, required: true },
          { key: 'b', type: 'string', title: 'B', description: null, required: false },
        ],
      },
    },
  }));
  assert.match(telegram.calls.at(-1).text, /OpenChamber/);
  await bridge.handleUpdate(message({ updateId: 2, text: 'mensagem normal' }));
  assert.deepEqual(hostCalls.at(-1), { method: 'send', sessionId: 'ses_1', prompt: 'mensagem normal' });
});

test('typing indicator is sent after a message, repeats, and stops when the turn finishes', async () => {
  const { bridge, telegram } = await setup({ typingIntervalMs: 10 });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  const typingCalls = () => telegram.calls.filter((call) => call.method === 'sendChatAction' && call.chatId === '100' && call.action === 'typing');
  assert.equal(typingCalls().length, 1);
  await sleep(35);
  assert.ok(typingCalls().length >= 2, `expected repeated typing actions, got ${typingCalls().length}`);

  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    content: { type: 'turn-finished', sessionTitle: null, reply: 'Receita pronta', replyTruncated: false },
  }));
  const afterReply = typingCalls().length;
  await sleep(35);
  assert.equal(typingCalls().length, afterReply);
});

test('typing indicator option off sends no chat action', async () => {
  const { bridge, telegram } = await setup({ settings: { 'typing-indicator': 'false' }, typingIntervalMs: 10 });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await sleep(30);
  assert.equal(telegram.calls.some((call) => call.method === 'sendChatAction'), false);
});

test('typing indicator resumes after a permission button is pressed', async () => {
  const { bridge, telegram } = await setup({ typingIntervalMs: 4000 });
  await bridge.handleUpdate(message({ updateId: 1, text: 'primeira' }));
  await bridge.handleSessionEvent(sessionEvent({
    type: 'permission-asked',
    permission: { requestId: 'perm_typing' },
    content: { type: 'permission-asked', sessionTitle: null, action: 'shell', resources: ['yt-dlp'], message: null },
  }));
  const prompt = telegram.calls.find((call) => call.method === 'sendMessage' && call.replyMarkup);
  const allow = prompt.replyMarkup.inline_keyboard.flat()[0];
  const before = telegram.calls.filter((call) => call.method === 'sendChatAction').length;
  await bridge.handleUpdate(callback({ updateId: 2, data: allow.callback_data, messageId: prompt.id, text: prompt.text }));
  assert.equal(telegram.calls.filter((call) => call.method === 'sendChatAction').length, before + 1);
  await bridge.handleSessionEvent(sessionEvent({
    type: 'turn-finished',
    content: { type: 'turn-finished', sessionTitle: null, reply: 'feito', replyTruncated: false },
  }));
});

test('applying new settings updates the allowed users without restarting', async () => {
  const { bridge, hostCalls } = await setup();
  bridge.applySettings({ ...settings, 'allowed-users': '99' });
  await bridge.handleUpdate(message({ updateId: 1, from: 42, text: 'olá' }));
  assert.equal(hostCalls.length, 0);
  await bridge.handleUpdate(message({ updateId: 2, from: 99, text: 'olá' }));
  assert.equal(hostCalls.length, 1);
});
