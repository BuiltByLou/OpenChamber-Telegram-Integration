import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parseManifestJson } from '@openchamber/sdk/schemas';

const root = path.resolve(process.argv[2] ?? '.');
const parsed = parseManifestJson(await readFile(path.join(root, 'package.json'), 'utf8'));
if (!parsed.ok) {
  console.error(`package.json: ${parsed.code}: ${parsed.message}`);
  process.exit(1);
}

const problems = [];
const contributes = parsed.manifest.contributes;
const exists = (file) => readFile(file, 'utf8').then((text) => text, () => null);

const service = contributes.service;
if (service) {
  const code = await exists(path.join(root, service.entry));
  if (code === null) {
    problems.push(`${service.entry} is missing. Run npm run build.`);
  } else {
    if (/from\s+["']@openchamber\/sdk/.test(code)) {
      problems.push(`${service.entry} still imports @openchamber/sdk. Run npm run build.`);
    }
    if (!code.includes('OPENCHAMBER_SERVICE_PORT')) {
      problems.push(`${service.entry} never reads OPENCHAMBER_SERVICE_PORT, so the host cannot reach it.`);
    }
  }
}

const panel = contributes.panel;
if (panel?.entry) {
  const html = await exists(path.join(root, panel.entry));
  if (html === null) {
    problems.push(`${panel.entry} is missing.`);
  } else {
    for (const match of html.matchAll(/<script[^>]*\ssrc=["']([^"']+)["']/g)) {
      const source = match[1];
      if (!source || /^[a-z]+:/i.test(source)) continue;
      if (source.endsWith('.ts')) {
        problems.push(`${panel.entry} loads ${source}. Load the bundled .js file.`);
        continue;
      }
      const file = path.join(root, path.dirname(panel.entry), source);
      if (await exists(file) === null) problems.push(`${panel.entry} loads ${source}, which is missing. Run npm run build.`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log('Package is ready to add in Settings → Extensions.');
