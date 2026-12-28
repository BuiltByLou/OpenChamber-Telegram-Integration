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
const service = parsed.manifest.contributes.service;
if (service) {
  let code = '';
  try {
    code = await readFile(path.join(root, service.entry), 'utf8');
  } catch {
    problems.push(`${service.entry} is missing. Run npm run build.`);
  }
  if (code && /from\s+["']@openchamber\/sdk/.test(code)) {
    problems.push(`${service.entry} still imports @openchamber/sdk. Run npm run build.`);
  }
  if (code && !code.includes('OPENCHAMBER_SERVICE_PORT')) {
    problems.push(`${service.entry} never reads OPENCHAMBER_SERVICE_PORT, so the host cannot reach it.`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log('Package is ready to add in Settings → Extensions.');
