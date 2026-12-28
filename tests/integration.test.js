import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TELEGRAM_TOKEN = '123:integration-token';
const SERVICE_TOKEN = 'svc-integration-token';
const ALLOWED_USER = 42;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, { timeoutMs = 6000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

const readJson = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (error) { reject(error); }
  });
  req.on('error', reject);
});

const respond = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const listen = (server) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

const freePort = async () => {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
};

function createFakeTelegram() {
  const updates = [];
  const calls = { getMe: 0, sendMessage: [], sendChatAction: [], answerCallbackQuery: [], editMessageText: [] };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const prefix = `/bot${TELEGRAM_TOKEN}/`;
    if (!url.pathname.startsWith(prefix)) {
      respond(res, 404, { ok: false, error_code: 404, description: 'not found' });
      return;
    }
    const method = url.pathname.slice(prefix.length);
    const body = req.method === 'POST' ? await readJson(req) : {};
    if (method === 'getMe') {
      calls.getMe += 1;
      respond(res, 200, { ok: true, result: { id: 1, is_bot: true, username: 'test_bot' } });
      return;
    }
    if (method === 'getUpdates') {
      const offset = Number(body.offset) || 0;
      respond(res, 200, { ok: true, result: updates.filter((update) => update.update_id >= offset) });
      return;
    }
    if (method === 'sendMessage') {
      calls.sendMessage.push({ chatId: String(body.chat_id), text: body.text, replyMarkup: body.reply_markup });
      respond(res, 200, { ok: true, result: { message_id: 1000 + calls.sendMessage.length } });
      return;
    }
    if (method === 'sendChatAction') {
      calls.sendChatAction.push({ chatId: String(body.chat_id), action: body.action });
      respond(res, 200, { ok: true, result: true });
      return;
    }
    if (method === 'answerCallbackQuery') {
      calls.answerCallbackQuery.push(body);
      respond(res, 200, { ok: true, result: true });
      return;
    }
    if (method === 'editMessageText') {
      calls.editMessageText.push(body);
      respond(res, 200, { ok: true, result: true });
      return;
    }
    respond(res, 404, { ok: false, error_code: 404, description: 'unknown method' });
  });
  return { server, calls, push: (update) => updates.push(update) };
}

function createFakeHost(settings) {
  const calls = [];
  let sessions = 0;
  const server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${SERVICE_TOKEN}`) {
      respond(res, 401, { error: { code: 'UNAUTHORIZED', message: 'unauthorized' } });
      return;
    }
    if (req.method !== 'POST' || req.url !== '/service/call') {
      respond(res, 404, { error: { code: 'NOT_FOUND', message: 'not found' } });
      return;
    }
    const { method, input } = await readJson(req);
    calls.push({ method, input });
    if (method === 'settings.read') {
      respond(res, 200, { result: { settings } });
      return;
    }
    if (method === 'status.set') {
      respond(res, 200, { result: { saved: true } });
      return;
    }
    if (method === 'sessions.start') {
      sessions += 1;
      respond(res, 200, { result: { sessionId: `ses_int_${sessions}`, directory: '/tmp/chat' } });
      return;
    }
    if (method === 'sessions.send') {
      respond(res, 200, { result: { sent: true } });
      return;
    }
    if (method === 'sessions.stop') {
      respond(res, 200, { result: { stopped: true } });
      return;
    }
    if (method === 'sessions.status') {
      respond(res, 200, { result: { status: 'idle' } });
      return;
    }
    if (method === 'sessions.answerPermission' || method === 'sessions.answerForm') {
      respond(res, 200, { result: { answered: true } });
      return;
    }
    respond(res, 404, { error: { code: 'UNKNOWN', message: `unknown method ${method}` } });
  });
  return { server, calls };
}

test('built service bridges Telegram messages and session events end to end', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'oc-telegram-int-'));
  const telegram = createFakeTelegram();
  const host = createFakeHost({ token: TELEGRAM_TOKEN, 'allowed-users': String(ALLOWED_USER), agent: 'dev' });
  const telegramPort = await listen(telegram.server);
  const hostPort = await listen(host.server);
  const servicePort = await freePort();
  const baseUrl = `http://127.0.0.1:${servicePort}`;

  const child = spawn(process.execPath, [path.join(root, 'service', 'main.js')], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      OPENCHAMBER_SERVICE_PORT: String(servicePort),
      OPENCHAMBER_SERVICE_TOKEN: SERVICE_TOKEN,
      OPENCHAMBER_HOST_CALLBACK_URL: `http://127.0.0.1:${hostPort}`,
      OPENCHAMBER_SERVICE_DATA_DIR: dataDir,
      TELEGRAM_API_BASE: `http://127.0.0.1:${telegramPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  try {
    await waitFor(async () => {
      const res = await fetch(`${baseUrl}/health`, { headers: { Authorization: `Bearer ${SERVICE_TOKEN}` } });
      return res.ok;
    }, { label: 'service health' });

    const addedResponse = await fetch(`${baseUrl}/bots`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SERVICE_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Integration bot', token: TELEGRAM_TOKEN, allowedUsers: String(ALLOWED_USER), agent: 'dev' }),
    });
    assert.equal(addedResponse.status, 200);
    const addedBody = await addedResponse.json();
    assert.equal(addedBody.bots.length, 1);
    assert.equal(addedBody.bots[0].hasToken, true);
    assert.equal(addedBody.bots[0].status, 'running');
    assert.equal(JSON.stringify(addedBody).includes(TELEGRAM_TOKEN), false);
    const botId = addedBody.bots[0].id;
    assert.equal(JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8')).bots[0].token, TELEGRAM_TOKEN);

    await waitFor(() => telegram.calls.getMe >= 1, { label: 'Telegram getMe' });
    await waitFor(() => host.calls.some((call) => call.method === 'status.set' && call.input.needsConfiguration === null), { label: 'configuration note cleared' });

    telegram.push({
      update_id: 1,
      message: { message_id: 1, from: { id: ALLOWED_USER }, chat: { id: 100, type: 'private' }, text: 'https://tiktok.com/recipe/1' },
    });
    await waitFor(() => host.calls.some((call) => call.method === 'sessions.start'), { label: 'sessions.start' });
    const start = host.calls.find((call) => call.method === 'sessions.start');
    assert.deepEqual(start.input, { prompt: 'https://tiktok.com/recipe/1', projectId: 'openchamber:chats', agent: 'dev' });
    await waitFor(() => telegram.calls.sendChatAction.length >= 1, { label: 'Telegram typing indicator' });
    assert.deepEqual(telegram.calls.sendChatAction[0], { chatId: '100', action: 'typing' });

    const event = {
      v: 1,
      requestId: 'req_1',
      event: {
        id: 'evt_1',
        type: 'turn-finished',
        at: Date.now(),
        session: { id: 'ses_int_1', parentId: null },
        project: { directory: '/tmp/chat' },
        linked: [],
      },
      content: { type: 'turn-finished', sessionTitle: null, reply: 'Receita guardada', replyTruncated: false },
    };
    const delivered = await fetch(`${baseUrl}/session-events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SERVICE_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify(event),
    });
    assert.equal(delivered.status, 200);
    assert.deepEqual(await delivered.json(), { ok: true });
    await waitFor(() => telegram.calls.sendMessage.some((message) => message.text === 'Receita guardada'), { label: 'Telegram reply' });
    assert.equal(telegram.calls.sendMessage.find((message) => message.text === 'Receita guardada').chatId, '100');

    telegram.push({
      update_id: 2,
      message: { message_id: 2, from: { id: ALLOWED_USER }, chat: { id: 100, type: 'private' }, text: '/new' },
    });
    await waitFor(() => telegram.calls.sendMessage.some((message) => /Nova conversa/.test(message.text)), { label: '/new reply' });

    telegram.push({
      update_id: 3,
      message: { message_id: 3, from: { id: ALLOWED_USER }, chat: { id: 100, type: 'private' }, text: 'outra mensagem' },
    });
    await waitFor(() => host.calls.filter((call) => call.method === 'sessions.start').length === 2, { label: 'second sessions.start' });

    const state = await waitFor(async () => {
      const parsed = JSON.parse(await readFile(path.join(dataDir, 'bots', botId, 'state.json'), 'utf8'));
      return parsed.chats['100'] === 'ses_int_2' && parsed.offset >= 4 ? parsed : null;
    }, { label: 'state mapping for the second session and saved offset' });
    assert.ok(state.offset >= 4);

    telegram.push({
      update_id: 4,
      message: { message_id: 4, from: { id: 99 }, chat: { id: 100, type: 'private' }, text: 'não autorizado' },
    });
    await sleep(350);
    assert.equal(host.calls.filter((call) => call.method === 'sessions.start').length, 2);
    assert.equal(host.calls.some((call) => call.method === 'sessions.send'), false);
  } catch (error) {
    if (stderr) console.error(stderr);
    throw error;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      sleep(2000).then(() => child.kill('SIGKILL')),
    ]);
    await Promise.all([
      new Promise((resolve) => telegram.server.close(resolve)),
      new Promise((resolve) => host.server.close(resolve)),
    ]);
    await rm(dataDir, { recursive: true, force: true });
  }
});
