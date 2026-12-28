export function createTypingIndicator({ telegram, isEnabled, logger = console, intervalMs = 4000 }) {
  const timers = new Map();

  const stop = (chatId) => {
    const timer = timers.get(chatId);
    if (timer) clearTimeout(timer);
    timers.delete(chatId);
  };

  const stopAll = () => {
    for (const chatId of [...timers.keys()]) stop(chatId);
  };

  const tick = async (chatId) => {
    if (!timers.has(chatId)) return;
    if (!isEnabled()) {
      stop(chatId);
      return;
    }
    try {
      await telegram.sendChatAction(chatId, 'typing');
    } catch (error) {
      logger.warn(`[telegram] falha ao mostrar o indicador de escrita: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!timers.has(chatId)) return;
    if (!isEnabled()) {
      stop(chatId);
      return;
    }
    const timer = setTimeout(() => { void tick(chatId); }, intervalMs);
    timer.unref?.();
    timers.set(chatId, timer);
  };

  const start = (chatId) => {
    if (!isEnabled() || timers.has(chatId)) return;
    timers.set(chatId, null);
    void tick(chatId);
  };

  return {
    start,
    stop,
    stopAll,
    isActive: (chatId) => timers.has(chatId),
  };
}
