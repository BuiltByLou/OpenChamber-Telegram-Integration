import test from 'node:test';
import assert from 'node:assert/strict';

import { createTelegram, TelegramError } from '../service/src/telegram.js';

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('getUpdates posts offset, timeout and allowed updates to the bot endpoint', async () => {
  const calls = [];
  const telegram = createTelegram({
    token: '123:secret',
    baseUrl: 'http://tg.test',
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return jsonResponse({ ok: true, result: [{ update_id: 5 }] });
    },
  });
  const updates = await telegram.getUpdates({ offset: 5, timeout: 25 });
  assert.deepEqual(updates, [{ update_id: 5 }]);
  assert.equal(calls[0].url, 'http://tg.test/bot123:secret/getUpdates');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(calls[0].body, { offset: 5, timeout: 25, allowed_updates: ['message', 'callback_query'] });
});

test('sendMessage sends chat id, text and optional inline keyboard', async () => {
  const calls = [];
  const telegram = createTelegram({
    token: '123:secret',
    baseUrl: 'http://tg.test/',
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return jsonResponse({ ok: true, result: { message_id: 9 } });
    },
  });
  await telegram.sendMessage('42', 'olá', { inline_keyboard: [[{ text: 'Sim', callback_data: 'p:1:allow' }]] });
  assert.equal(calls[0].url, 'http://tg.test/bot123:secret/sendMessage');
  assert.deepEqual(calls[0].body, {
    chat_id: '42',
    text: 'olá',
    reply_markup: { inline_keyboard: [[{ text: 'Sim', callback_data: 'p:1:allow' }]] },
  });
});

test('Telegram API errors expose code, description and retry_after without the token', async () => {
  const telegram = createTelegram({
    token: '123:secret',
    baseUrl: 'http://tg.test',
    fetchImpl: async () => jsonResponse({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 7 } }, 429),
  });
  await assert.rejects(
    () => telegram.getUpdates({ offset: 0, timeout: 25 }),
    (error) => {
      assert.ok(error instanceof TelegramError);
      assert.equal(error.code, 429);
      assert.equal(error.retryAfter, 7);
      assert.equal(error.message.includes('123:secret'), false);
      return true;
    },
  );
});

test('network failures become TelegramError without the token in the message', async () => {
  const telegram = createTelegram({
    token: '123:secret',
    baseUrl: 'http://tg.test',
    fetchImpl: async () => { throw new Error('connect failed for http://tg.test/bot123:secret/getUpdates'); },
  });
  await assert.rejects(
    () => telegram.getMe(),
    (error) => {
      assert.ok(error instanceof TelegramError);
      assert.equal(error.code, 0);
      assert.equal(error.message.includes('123:secret'), false);
      return true;
    },
  );
});

test('sendChatAction posts the chat id and action', async () => {
  const calls = [];
  const telegram = createTelegram({
    token: '123:secret',
    baseUrl: 'http://tg.test',
    fetchImpl: async (url, init) => {
      calls.push({ method: url.split('/').pop(), body: JSON.parse(init.body) });
      return jsonResponse({ ok: true, result: true });
    },
  });
  await telegram.sendChatAction('42', 'typing');
  assert.deepEqual(calls, [
    { method: 'sendChatAction', body: { chat_id: '42', action: 'typing' } },
  ]);
});

test('answerCallbackQuery and editMessageText call the right methods', async () => {
  const calls = [];
  const telegram = createTelegram({
    token: '123:secret',
    baseUrl: 'http://tg.test',
    fetchImpl: async (url, init) => {
      calls.push({ method: url.split('/').pop(), body: JSON.parse(init.body) });
      return jsonResponse({ ok: true, result: true });
    },
  });
  await telegram.answerCallbackQuery('cb1', 'feito');
  await telegram.editMessageText('42', 9, 'novo texto', { inline_keyboard: [] });
  assert.deepEqual(calls, [
    { method: 'answerCallbackQuery', body: { callback_query_id: 'cb1', text: 'feito' } },
    { method: 'editMessageText', body: { chat_id: '42', message_id: 9, text: 'novo texto', reply_markup: { inline_keyboard: [] } } },
  ]);
});
