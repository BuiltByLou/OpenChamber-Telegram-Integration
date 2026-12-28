import test from 'node:test';
import assert from 'node:assert/strict';

import { createServiceServer } from '../service/src/server.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

test('the local service server requires the bearer token and routes health and session events', async () => {
  const received = [];
  const server = createServiceServer({
    token: 'svc-token',
    bridge: { handleSessionEvent: async (request) => { received.push(request); return { ok: true }; } },
    parseSessionEvent: (body) => (body === 'valid' ? { v: 1, event: { type: 'turn-finished' } } : null),
    logger: { info() {}, warn() {}, error() {} },
  });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;

  try {
    const unauthorized = await fetch(`${base}/health`);
    assert.equal(unauthorized.status, 401);

    const health = await fetch(`${base}/health`, { headers: { Authorization: 'Bearer svc-token' } });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });

    const invalid = await fetch(`${base}/session-events`, {
      method: 'POST',
      headers: { Authorization: 'Bearer svc-token', 'content-type': 'application/json' },
      body: 'junk',
    });
    assert.equal(invalid.status, 400);

    const valid = await fetch(`${base}/session-events`, {
      method: 'POST',
      headers: { Authorization: 'Bearer svc-token', 'content-type': 'application/json' },
      body: 'valid',
    });
    assert.equal(valid.status, 200);
    assert.deepEqual(await valid.json(), { ok: true });
    assert.equal(received.length, 1);

    const missing = await fetch(`${base}/nope`, { headers: { Authorization: 'Bearer svc-token' } });
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
