import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function defaultOpenCodeConfigDir({ env = process.env, homedir = os.homedir() } = {}) {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR;
  if (env.XDG_CONFIG_HOME) return path.join(env.XDG_CONFIG_HOME, 'opencode');
  return path.join(homedir, '.config', 'opencode');
}

export function parseJsonc(text) {
  let withoutComments = '';
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (lineComment) {
      if (char === '\n') {
        lineComment = false;
        withoutComments += char;
      }
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        index += 1;
      } else if (char === '\n') {
        withoutComments += char;
      }
      continue;
    }
    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }
    if (char === '/' && next === '/') {
      lineComment = true;
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      index += 1;
      continue;
    }
    withoutComments += char;
  }

  let result = '';
  inString = false;
  escaped = false;
  for (let index = 0; index < withoutComments.length; index += 1) {
    const char = withoutComments[index];
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ',') {
      let lookahead = index + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead += 1;
      if (withoutComments[lookahead] === '}' || withoutComments[lookahead] === ']') continue;
    }
    result += char;
  }
  return JSON.parse(result);
}

const BUILTIN_AGENTS = [
  { id: 'build', name: 'Build', description: 'The default coding agent.', mode: 'primary' },
  { id: 'plan', name: 'Plan', description: 'Read-only planning agent.', mode: 'primary' },
];

const applyDefinition = (agents, id, definition = {}) => {
  const existing = agents.get(id);
  const next = existing ?? {
    id,
    name: id,
    description: '',
    mode: 'primary',
    hidden: false,
    disabled: false,
  };
  if (typeof definition.description === 'string' && definition.description.trim()) next.description = definition.description.trim();
  if (definition.mode === 'primary' || definition.mode === 'subagent' || definition.mode === 'all') next.mode = definition.mode;
  if (typeof definition.hidden === 'boolean') next.hidden = definition.hidden;
  if (typeof definition.disabled === 'boolean') next.disabled = definition.disabled;
  agents.set(id, next);
};

const boolValue = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return undefined;
};

const frontmatterValue = (block, key) => {
  const lines = block.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line));
  if (start < 0) return undefined;
  const collected = [lines[start].replace(new RegExp(`^${key}\\s*:\\s*`), '')];
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^\s+\S/.test(lines[index])) collected.push(lines[index].trim());
    else break;
  }
  let value = collected.join(' ').trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  return value;
};

const readAgentFile = async (filePath, relativePath) => {
  let text;
  try {
    text = await readFile(filePath, 'utf8');
  } catch {
    return null;
  }
  const match = /^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const block = match ? match[1] : '';
  const declaredName = frontmatterValue(block, 'name');
  const id = declaredName || relativePath.replace(/\.md$/i, '').split(path.sep).join('/');
  return {
    id,
    description: frontmatterValue(block, 'description'),
    mode: frontmatterValue(block, 'mode'),
    hidden: boolValue(frontmatterValue(block, 'hidden')),
    disabled: boolValue(frontmatterValue(block, 'disabled')),
  };
};

const walkAgentFiles = async (dir, relative = '') => {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const nextRelative = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) {
      files.push(...await walkAgentFiles(path.join(dir, entry.name), nextRelative));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      files.push({ filePath: path.join(dir, entry.name), relativePath: nextRelative });
    }
  }
  return files;
};

export async function listAvailableAgents({ configDir = defaultOpenCodeConfigDir() } = {}) {
  const agents = new Map();
  for (const agent of BUILTIN_AGENTS) agents.set(agent.id, { ...agent, hidden: false, disabled: false });

  let defaultAgent = null;
  for (const fileName of ['opencode.json', 'opencode.jsonc']) {
    let parsed;
    try {
      parsed = parseJsonc(await readFile(path.join(configDir, fileName), 'utf8'));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    if (typeof parsed.default_agent === 'string' && parsed.default_agent.trim()) defaultAgent = parsed.default_agent.trim();
    if (!parsed.agents || typeof parsed.agents !== 'object' || Array.isArray(parsed.agents)) continue;
    for (const [id, definition] of Object.entries(parsed.agents)) {
      if (!id || !definition || typeof definition !== 'object' || Array.isArray(definition)) continue;
      applyDefinition(agents, id, definition);
    }
  }

  const files = await walkAgentFiles(path.join(configDir, 'agents'));
  for (const { filePath, relativePath } of files) {
    const definition = await readAgentFile(filePath, relativePath);
    if (definition) applyDefinition(agents, definition.id, definition);
  }

  const visible = [...agents.values()]
    .filter((agent) => !agent.hidden && !agent.disabled && (agent.mode === 'primary' || agent.mode === 'all'))
    .map(({ id, name, description }) => ({ id, name, description }));

  return { defaultAgent, agents: visible };
}
