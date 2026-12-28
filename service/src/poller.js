const abortableSleep = (ms, signal) => new Promise((resolve) => {
  if (signal.aborted) {
    resolve();
    return;
  }
  const timer = setTimeout(() => {
    signal.removeEventListener('abort', onAbort);
    resolve();
  }, ms);
  const onAbort = () => {
    clearTimeout(timer);
    resolve();
  };
  signal.addEventListener('abort', onAbort, { once: true });
});

export async function runPoller({
  telegram,
  bridge,
  signal,
  logger = console,
  onUnauthorized,
  pollTimeout = 25,
  idleDelayMs = 100,
  baseBackoffMs = 500,
  maxBackoffMs = 15_000,
  sleep = abortableSleep,
}) {
  let backoff = baseBackoffMs;

  const handleFailure = async (error, label) => {
    if (signal.aborted || error?.name === 'AbortError') return 'stop';
    if (error?.code === 401) {
      try {
        onUnauthorized?.();
      } catch (callbackError) {
        logger.error(`[telegram] ${callbackError instanceof Error ? callbackError.message : String(callbackError)}`);
      }
      return 'stop';
    }
    const description = error?.description ?? error?.message ?? 'erro desconhecido';
    logger.warn(`[telegram] ${label}: ${description}`);
    const delay = error?.retryAfter ? error.retryAfter * 1000 : backoff;
    backoff = Math.min(backoff * 2, maxBackoffMs);
    await sleep(delay, signal);
    return 'continue';
  };

  while (!signal.aborted) {
    try {
      await telegram.getMe(signal);
      break;
    } catch (error) {
      if (await handleFailure(error, 'getMe falhou') === 'stop') return;
    }
  }

  while (!signal.aborted) {
    let updates;
    try {
      updates = await telegram.getUpdates({ offset: bridge.getState().offset, timeout: pollTimeout, signal });
      backoff = baseBackoffMs;
    } catch (error) {
      if (await handleFailure(error, 'polling falhou') === 'stop') return;
      continue;
    }

    if (!Array.isArray(updates) || updates.length === 0) {
      await sleep(idleDelayMs, signal);
      continue;
    }

    for (const update of updates) {
      if (signal.aborted) return;
      await bridge.handleUpdate(update);
      if (Number.isFinite(update?.update_id)) {
        await bridge.setOffset(update.update_id + 1);
      }
    }
  }
}
