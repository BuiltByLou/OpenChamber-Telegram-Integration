import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createStateStore, emptyState } from '../service/src/state.js';

const tempDir = () => mkdtemp(path.join(os.tmpdir(), 'oc-telegram-state-'));

test('missing state file loads empty state', async () => {
  const dir = await tempDir();
  const store = createStateStore(path.join(dir, 'state.json'));
  assert.deepEqual(await store.load(), emptyState());
});

test('save writes state that a later load reads back', async () => {
  const dir = await tempDir();
  const store = createStateStore(path.join(dir, 'state.json'));
  const state = { offset: 12, chats: { 42: 'ses_1', 77: 'ses_2' } };
  await store.save(state);
  assert.deepEqual(await createStateStore(path.join(dir, 'state.json')).load(), state);
  assert.deepEqual(await readdir(dir), ['state.json']);
});

test('corrupt state file loads empty state', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'state.json');
  await writeFile(file, '{not json');
  const store = createStateStore(file);
  assert.deepEqual(await store.load(), emptyState());
});

test('invalid state shape loads empty state', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'state.json');
  await writeFile(file, JSON.stringify({ offset: 'x', chats: [] }));
  const store = createStateStore(file);
  assert.deepEqual(await store.load(), emptyState());
});

test('save creates the data directory if needed', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'nested', 'state.json');
  const store = createStateStore(file);
  await store.save({ offset: 1, chats: {} });
  assert.equal(JSON.parse(await readFile(file, 'utf8')).offset, 1);
});
