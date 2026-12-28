import test from 'node:test';
import assert from 'node:assert/strict';

import { AGENT_HINT_MAX, buildAgentOptions } from '../panel/src/agent-options.js';

test('agent options keep short names visible and shorten long descriptions', () => {
  const longDev = 'Dedicated development agent: superpowers for planning and the inner loop, Karpathy guidelines for code, gstack for review/QA/ship, Replica for clones.';
  const longEma = 'Extrai receitas de links de TikTok, Instagram e YouTube Shorts: lê a descrição, recorre à transcrição/legendas quando necessário e devolve ingredientes e preparação.';
  const options = buildAgentOptions({
    defaultAgent: 'dev',
    agents: [
      { id: 'build', name: 'Build', description: 'The default coding agent.' },
      { id: 'Dev', name: 'Dev', description: longDev },
      { id: 'Ema', name: 'Ema', description: longEma },
    ],
  }, 'Ema');

  assert.deepEqual(options.map((option) => option.label), ['Default agent (dev)', 'Build', 'Dev', 'Ema']);
  assert.equal(options[0].hint, 'Use the OpenCode default agent');
  assert.equal(options[1].hint, 'The default coding agent.');
  for (const id of ['Dev', 'Ema']) {
    const option = options.find((entry) => entry.id === id);
    assert.ok(option.hint.length <= AGENT_HINT_MAX, `${id} hint is ${option.hint.length} chars`);
    assert.ok(option.hint.endsWith('…'), `${id} hint should be shortened`);
  }
});

test('agent options omit an empty description and keep an unlisted saved agent as current', () => {
  const options = buildAgentOptions({
    defaultAgent: null,
    agents: [{ id: 'build', name: 'Build', description: '' }],
  }, 'legacy');
  assert.deepEqual(options, [
    { id: '', label: 'Default agent', hint: 'Use the OpenCode default agent' },
    { id: 'build', label: 'Build' },
    { id: 'legacy', label: 'legacy (current)', hint: 'Not found in the current OpenCode configuration' },
  ]);
});

test('an agent already in the list is not added twice', () => {
  const options = buildAgentOptions({ defaultAgent: 'dev', agents: [{ id: 'Dev', name: 'Dev', description: 'Dev agent' }] }, 'Dev');
  assert.deepEqual(options.map((option) => option.id), ['', 'Dev']);
});
