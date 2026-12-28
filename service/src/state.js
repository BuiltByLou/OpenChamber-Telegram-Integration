import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

export const emptyState = () => ({ offset: 0, chats: {} });

const isValid = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (!Number.isSafeInteger(value.offset) || value.offset < 0) return false;
  if (!value.chats || typeof value.chats !== 'object' || Array.isArray(value.chats)) return false;
  return Object.entries(value.chats).every(([chatId, sessionId]) => /^-?\d+$/.test(chatId) && typeof sessionId === 'string' && sessionId.length > 0);
};

export function createStateStore(filePath) {
  let writing = Promise.resolve();
  let sequence = 0;

  const load = async () => {
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8'));
      return isValid(parsed) ? { offset: parsed.offset, chats: { ...parsed.chats } } : emptyState();
    } catch {
      return emptyState();
    }
  };

  const write = async (state) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${++sequence}`;
    try {
      await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await rename(tmp, filePath);
    } catch (error) {
      await rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  };

  const save = (state) => {
    const run = writing.then(() => write({ offset: state.offset, chats: { ...state.chats } }));
    writing = run.catch(() => {});
    return run;
  };

  return { load, save };
}
