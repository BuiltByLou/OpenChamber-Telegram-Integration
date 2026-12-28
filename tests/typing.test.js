import test from 'node:test';
import assert from 'node:assert/strict';

import { createTypingIndicator } from '../service/src/typing.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const silentLogger = { info() {}, warn() {}, error() {} };

test('typing indicator does nothing when disabled', () => {
  const calls = [];
  const typing = createTypingIndicator({
    telegram: { sendChatAction: async (...args) => calls.push(args) },
    isEnabled: () => false,
    logger: silentLogger,
    intervalMs: 5,
  });
  typing.start('100');
  assert.equal(typing.isActive('100'), false);
  assert.deepEqual(calls, []);
});

test('typing indicator sends typing immediately, repeats, and stops when asked', async () => {
  const calls = [];
  const typing = createTypingIndicator({
    telegram: { sendChatAction: async (...args) => calls.push({ args, at: Date.now() }) },
    isEnabled: () => true,
    logger: silentLogger,
    intervalMs: 10,
  });
  typing.start('100');
  assert.equal(typing.isActive('100'), true);
  assert.deepEqual(calls[0].args, ['100', 'typing']);
  await sleep(35);
  assert.ok(calls.length >= 2, `expected repeated typing calls, got ${calls.length}`);
  typing.stop('100');
  const count = calls.length;
  await sleep(35);
  assert.equal(calls.length, count);
  assert.equal(typing.isActive('100'), false);
});

test('starting the same chat twice does not duplicate the loop', async () => {
  const calls = [];
  const typing = createTypingIndicator({
    telegram: { sendChatAction: async (...args) => calls.push(args) },
    isEnabled: () => true,
    logger: silentLogger,
    intervalMs: 15,
  });
  typing.start('100');
  typing.start('100');
  await sleep(5);
  assert.equal(calls.length, 1);
  typing.stopAll();
});

test('disabling while active stops the loop on the next tick', async () => {
  let enabled = true;
  const calls = [];
  const typing = createTypingIndicator({
    telegram: { sendChatAction: async (...args) => calls.push(args) },
    isEnabled: () => enabled,
    logger: silentLogger,
    intervalMs: 10,
  });
  typing.start('100');
  await sleep(15);
  enabled = false;
  const before = calls.length;
  await sleep(30);
  assert.ok(calls.length <= before + 1);
  await sleep(25);
  const after = calls.length;
  await sleep(25);
  assert.equal(calls.length, after);
  assert.equal(typing.isActive('100'), false);
});

test('a sendChatAction failure does not break the indicator or throw', async () => {
  let calls = 0;
  const typing = createTypingIndicator({
    telegram: { sendChatAction: async () => { calls += 1; throw new Error('telegram down'); } },
    isEnabled: () => true,
    logger: silentLogger,
    intervalMs: 10,
  });
  typing.start('100');
  await sleep(25);
  assert.ok(calls >= 1);
  typing.stop('100');
});
