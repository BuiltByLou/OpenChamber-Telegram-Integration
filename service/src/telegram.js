export class TelegramError extends Error {
  constructor(message, { code = 0, description = message, retryAfter = null } = {}) {
    super(message);
    this.name = 'TelegramError';
    this.code = code;
    this.description = description;
    this.retryAfter = retryAfter;
  }
}

export function createTelegram({ token, baseUrl = 'https://api.telegram.org', fetchImpl = fetch }) {
  const root = baseUrl.replace(/\/+$/, '');

  const call = async (method, params, signal) => {
    let response;
    try {
      response = await fetchImpl(`${root}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new TelegramError('Falha de rede ao contactar a Telegram Bot API.', { code: 0, description: 'network' });
    }

    const body = await response.json().catch(() => null);
    if (!response.ok || body?.ok !== true) {
      const code = Number(body?.error_code ?? response.status) || 0;
      const description = typeof body?.description === 'string' ? body.description : `Telegram respondeu HTTP ${response.status}.`;
      throw new TelegramError(`Telegram API (${method}): ${description}`, {
        code,
        description,
        retryAfter: Number(body?.parameters?.retry_after) || null,
      });
    }
    return body.result;
  };

  return {
    getMe: (signal) => call('getMe', {}, signal),
    getUpdates: ({ offset, timeout, signal }) => call('getUpdates', {
      offset,
      timeout,
      allowed_updates: ['message', 'callback_query'],
    }, signal),
    sendMessage: (chatId, text, replyMarkup) => call('sendMessage', {
      chat_id: chatId,
      text,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
    sendChatAction: (chatId, action = 'typing') => call('sendChatAction', {
      chat_id: chatId,
      action,
    }),
    answerCallbackQuery: (callbackQueryId, text) => call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    }),
    editMessageText: (chatId, messageId, text, replyMarkup) => call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  };
}
