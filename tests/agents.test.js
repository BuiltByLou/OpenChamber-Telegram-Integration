import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { listAvailableAgents, parseJsonc } from '../service/src/agents.js';

const tempDir = () => mkdtemp(path.join(os.tmpdir(), 'oc-telegram-agents-'));

test('parseJsonc accepts comments and trailing commas', () => {
  const parsed = parseJsonc(`{
    // a comment
    "default_agent": "writer",
    /* block
       comment */
    "agents": {
      "writer": { "description": "Writes things", },
      "pattern": "a // not a comment, /* neither */",
    },
  }`);
  assert.deepEqual(parsed, {
    default_agent: 'writer',
    agents: { writer: { description: 'Writes things' }, pattern: 'a // not a comment, /* neither */' },
  });
});

test('a missing config dir still exposes the visible built-in primary agents', async () => {
  const dir = await tempDir();
  const result = await listAvailableAgents({ configDir: path.join(dir, 'missing') });
  assert.equal(result.defaultAgent, null);
  assert.deepEqual(result.agents.map((agent) => agent.id), ['build', 'plan']);
  assert.deepEqual(result.agents.map((agent) => agent.name), ['Build', 'Plan']);
});

test('config agents are filtered to visible primary-capable agents and default_agent is reported', async () => {
  const dir = await tempDir();
  await writeFile(path.join(dir, 'opencode.jsonc'), `{
    // OpenCode config
    "default_agent": "writer",
    "agents": {
      "writer": {
        "description": "Writes recipes",
        "mode": "primary",
      },
      "helper": { "mode": "all", "description": "Can do both" },
      "reviewer": { "mode": "subagent" },
      "secret": { "hidden": true },
      "legacy": { "disabled": true },
      "plan": { "disabled": true },
    },
  }`);
  const result = await listAvailableAgents({ configDir: dir });
  assert.equal(result.defaultAgent, 'writer');
  assert.deepEqual(result.agents, [
    { id: 'build', name: 'Build', description: 'The default coding agent.' },
    { id: 'writer', name: 'writer', description: 'Writes recipes' },
    { id: 'helper', name: 'helper', description: 'Can do both' },
  ]);
});

test('markdown agents are discovered from the agents folder and frontmatter rules apply', async () => {
  const dir = await tempDir();
  await mkdir(path.join(dir, 'agents', 'team'), { recursive: true });
  await writeFile(path.join(dir, 'opencode.json'), JSON.stringify({ default_agent: 'Dev' }));
  await writeFile(path.join(dir, 'agents', 'Dev.md'), `---
description: "Development agent
  for this workspace"
mode: primary
---

You are the developer.`);
  await writeFile(path.join(dir, 'agents', 'reviewer.md'), `---
description: Reviews changes
mode: subagent
---
Review.`);
  await writeFile(path.join(dir, 'agents', 'hidden.md'), `---
hidden: true
---
Hidden.`);
  await writeFile(path.join(dir, 'agents', 'team', 'checker.md'), `---
description: Checks output
---
Check.`);
  await writeFile(path.join(dir, 'agents', 'named.md'), `---
name: custom-id
description: Named explicitly
---
Body.`);

  const result = await listAvailableAgents({ configDir: dir });
  assert.equal(result.defaultAgent, 'Dev');
  assert.deepEqual(result.agents, [
    { id: 'build', name: 'Build', description: 'The default coding agent.' },
    { id: 'plan', name: 'Plan', description: 'Read-only planning agent.' },
    { id: 'Dev', name: 'Dev', description: 'Development agent for this workspace' },
    { id: 'custom-id', name: 'custom-id', description: 'Named explicitly' },
    { id: 'team/checker', name: 'team/checker', description: 'Checks output' },
  ]);
});
