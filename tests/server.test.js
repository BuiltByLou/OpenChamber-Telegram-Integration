import test from 'node:test';
import assert from 'node:assert/strict';

import { createServiceServer } from '../service/src/server.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

function fakeManager() {
  const calls = [];
  let config = { typingIndicator: true, bots: [{ id: 'bot_1', name: 'One', allowedUsers: '42', agent: 'dev', hasToken: true, status: 'running' }] };
  const manager = {
    getPublicConfig: () => config,
    async getAvailableAgents() { calls.push({ method: 'getAvailableAgents' }); return { defaultAgent: 'dev', agents: [{ id: 'dev', name: 'Dev', description: '' }] }; },
    async handleSessionEvent(request) { calls.push({ method: 'event', request }); return { ok: true }; },
    async addBot(input) { calls.push({ method: 'addBot', input }); return config; },
    async updateBot(id, patch) {
      calls.push({ method: 'updateBot', id, patch });
      if (patch.name === 'bad') throw Object.assign(new Error('Name is required.'), { status: 400 });
      return config;
    },
    async removeBot(id) {
      calls.push({ method: 'removeBot', id });
      if (id === 'missing') throw Object.assign(new Error('Bot not found.'), { status: 404 });
      return config;
    },
    async setTypingIndicator(value) {
      calls.push({ method: 'setTypingIndicator', value });
      config = { ...config, typingIndicator: value };
      return config;
    },
  };
  return { manager, calls };
}

test('the local service server requires the bearer token and routes health and session events', async () => {
  const { manager, calls } = fakeManager();
  const server = createServiceServer({
    token: 'svc-token',
    manager,
    parseSessionEvent: (body) => (body === 'valid' ? { v: 1, event: { type: 'turn-finished' } } : null),
    logger: { info() {}, warn() {}, error() {} },
  });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const auth = { Authorization: 'Bearer svc-token' };

  try {
    const unauthorized = await fetch(`${base}/health`);
    assert.equal(unauthorized.status, 401);

    const health = await fetch(`${base}/health`, { headers: auth });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });

    const invalid = await fetch(`${base}/session-events`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: 'junk',
    });
    assert.equal(invalid.status, 400);

    const valid = await fetch(`${base}/session-events`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: 'valid',
    });
    assert.equal(valid.status, 200);
    assert.deepEqual(await valid.json(), { ok: true });
    assert.equal(calls.filter((call) => call.method === 'event').length, 1);

    const missing = await fetch(`${base}/nope`, { headers: auth });
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the service server exposes config and bot management routes', async () => {
  const { manager, calls } = fakeManager();
  const server = createServiceServer({
    token: 'svc-token',
    manager,
    parseSessionEvent: () => null,
    logger: { info() {}, warn() {}, error() {} },
  });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const auth = { Authorization: 'Bearer svc-token', 'content-type': 'application/json' };

  try {
    const config = await fetch(`${base}/config`, { headers: auth });
    assert.equal(config.status, 200);
    assert.equal((await config.json()).bots.length, 1);

    const agents = await fetch(`${base}/agents`, { headers: auth });
    assert.equal(agents.status, 200);
    assert.deepEqual(await agents.json(), { defaultAgent: 'dev', agents: [{ id: 'dev', name: 'Dev', description: '' }] });
    assert.equal(calls.some((call) => call.method === 'getAvailableAgents'), true);

    const typing = await fetch(`${base}/config`, { method: 'PATCH', headers: auth, body: JSON.stringify({ typingIndicator: false }) });
    assert.equal(typing.status, 200);
    assert.equal((await typing.json()).typingIndicator, false);

    const added = await fetch(`${base}/bots`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ name: 'Two', token: '2:b', allowedUsers: '77', agent: 'plan' }),
    });
    assert.equal(added.status, 200);
    assert.deepEqual(calls.find((call) => call.method === 'addBot').input, { name: 'Two', token: '2:b', allowedUsers: '77', agent: 'plan' });

    const updated = await fetch(`${base}/bots/bot_1`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ name: 'Renamed', allowedUsers: '42', agent: 'dev' }),
    });
    assert.equal(updated.status, 200);
    assert.equal(calls.find((call) => call.method === 'updateBot').id, 'bot_1');

    const invalid = await fetch(`${base}/bots/bot_1`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ name: 'bad' }),
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'Name is required.' });

    const malformed = await fetch(`${base}/bots`, { method: 'POST', headers: auth, body: '{bad' });
    assert.equal(malformed.status, 400);
    assert.equal(typeof (await malformed.json()).error, 'string');

    const removed = await fetch(`${base}/bots/bot_1`, { method: 'DELETE', headers: auth });
    assert.equal(removed.status, 200);
    assert.equal(calls.find((call) => call.method === 'removeBot').id, 'bot_1');

    const missing = await fetch(`${base}/bots/missing`, { method: 'DELETE', headers: auth });
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
