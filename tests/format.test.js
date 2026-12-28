import test from 'node:test';
import assert from 'node:assert/strict';

import { splitMessage, TELEGRAM_MESSAGE_LIMIT } from '../service/src/format.js';

test('short text is one message', () => {
  assert.deepEqual(splitMessage('olá', 10), ['olá']);
});

test('long text is split into chunks within the limit without losing characters', () => {
  const text = 'linha 1\nlinha 2\nlinha 3\nlinha 4';
  const chunks = splitMessage(text, 12);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join(''), text);
  for (const chunk of chunks) assert.ok(chunk.length <= 12);
});

test('a line longer than the limit is hard cut', () => {
  const chunks = splitMessage('a'.repeat(25), 10);
  assert.deepEqual(chunks, ['a'.repeat(10), 'a'.repeat(10), 'a'.repeat(5)]);
});

test('default limit is the Telegram message limit', () => {
  assert.equal(TELEGRAM_MESSAGE_LIMIT, 4096);
});
