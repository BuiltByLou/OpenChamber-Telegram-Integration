import test from 'node:test';
import assert from 'node:assert/strict';

import { runPoller } from '../service/src/poller.js';

const silentLogger = { info() {}, warn() {}, error() {} };

test('poller handles updates in order and advances the offset after each one', async () => {
  const controller = new AbortController();
  const handled = [];
  const offsets = [];
  let calls = 0;
  const telegram = {
    async getMe() { return { id: 1 }; },
    async getUpdates({ offset }) {
      calls += 1;
      assert.equal(offset, offsets.at(-1) ?? 0);
      if (calls === 1) return [{ update_id: 10, message: { text: 'a' } }, { update_id: 11, message: { text: 'b' } }];
      controller.abort();
      return [];
    },
  };
  const bridge = {
    getState: () => ({ offset: offsets.at(-1) ?? 0 }),
    handleUpdate: async (update) => { handled.push(update.update_id); },
    setOffset: async (offset) => { offsets.push(offset); },
  };

  await runPoller({ telegram, bridge, signal: controller.signal, logger: silentLogger, idleDelayMs: 1 });

  assert.deepEqual(handled, [10, 11]);
  assert.deepEqual(offsets, [11, 12]);
});

test('poller reports an invalid token and stops', async () => {
  const controller = new AbortController();
  let unauthorized = 0;
  const telegram = {
    async getMe() { throw Object.assign(new Error('Unauthorized'), { code: 401 }); },
    async getUpdates() { throw new Error('should not poll'); },
  };
  const bridge = { getState: () => ({ offset: 0 }), handleUpdate: async () => {}, setOffset: async () => {} };

  await runPoller({
    telegram,
    bridge,
    signal: controller.signal,
    logger: silentLogger,
    onUnauthorized: () => { unauthorized += 1; },
  });

  assert.equal(unauthorized, 1);
  assert.equal(controller.signal.aborted, false);
});
