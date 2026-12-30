import { parseBotSettings } from './config.js';
import { splitMessage } from './format.js';
import { emptyState } from './state.js';
import { createTypingIndicator } from './typing.js';

export const CHATS_PROJECT_ID = 'openchamber:chats';

const HELP_TEXT = [
  'Comandos:',
  '/new — começa uma conversa nova',
  '/stop — para o turno atual',
  '/status — mostra a conversa e o estado',
  '/help — mostra esta ajuda',
  '',
  'Envia uma mensagem ou link para falar com o agente.',
].join('\n');

const truncate = (text, limit = 4096) => (text.length <= limit ? text : `${text.slice(0, limit - 1)}…`);
const short = (text, limit = 80) => (text.length <= limit ? text : `${text.slice(0, limit - 1)}…`);

// OpenChamber maps a missing OpenCode session to SESSION_FAILED with HTTP 404
// and a "Session not found: ses_…" message, while direct callers may see
// NOT_FOUND or NO_SESSION. Treat all of them as "the conversation is gone".
const isMissingSessionError = (error) => {
  const code = error?.code;
  const message = typeof error?.message === 'string' ? error.message : '';
  if (code === 'NOT_FOUND' || code === 'NO_SESSION') return true;
  if (code === 'SESSION_FAILED' && (error?.status === 404 || /session not found/i.test(message))) return true;
  return /session not found/i.test(message);
};

const isStaleRequestError = (error) => error?.status === 404 || error?.code === 'NOT_FOUND' || error?.code === 'NO_SESSION' || isMissingSessionError(error);

export function createBridge({ host, telegram, store, logger = console, typingIntervalMs = 4000 }) {
  let state = emptyState();
  let config = parseBotSettings({});
  let pendingSequence = 0;
  const typing = createTypingIndicator({
    telegram,
    isEnabled: () => config.typingIndicator,
    logger,
    intervalMs: typingIntervalMs,
  });

  const pendingPermissions = new Map();
  const pendingChoices = new Map();
  const pendingText = new Map();

  const init = async () => {
    state = await store.load();
  };

  const getState = () => state;
  const getConfig = () => config;

  const setOffset = async (offset) => {
    if (!Number.isSafeInteger(offset) || offset < 0) return;
    if (offset <= state.offset) return;
    state.offset = offset;
    await persist();
  };

  const applySettings = (raw) => {
    config = parseBotSettings(raw);
    if (!config.typingIndicator) typing.stopAll();
    return config;
  };

  const persist = async () => {
    try {
      await store.save(state);
    } catch (error) {
      logger.error(`[telegram] não consegui guardar o estado: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const isAllowed = (userId) => config.allowedUsers.has(String(userId));

  const send = async (chatId, text, replyMarkup) => {
    typing.stop(chatId);
    try {
      return await telegram.sendMessage(chatId, truncate(text), replyMarkup);
    } catch (error) {
      logger.error(`[telegram] falha ao enviar mensagem: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };

  const answerCallback = async (callbackQueryId, text) => {
    try {
      await telegram.answerCallbackQuery(callbackQueryId, text);
    } catch (error) {
      logger.warn(`[telegram] falha ao responder ao callback: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const editMessage = async (chatId, messageId, text, replyMarkup) => {
    try {
      await telegram.editMessageText(chatId, messageId, truncate(text), replyMarkup);
    } catch (error) {
      logger.warn(`[telegram] falha ao editar mensagem: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const clearPendingForChat = (chatId) => {
    typing.stop(chatId);
    pendingText.delete(chatId);
    for (const [id, pending] of pendingChoices) if (pending.chatId === chatId) pendingChoices.delete(id);
    for (const [id, pending] of pendingPermissions) if (pending.chatId === chatId) pendingPermissions.delete(id);
  };

  const chatForSession = (sessionId) => {
    for (const [chatId, mapped] of Object.entries(state.chats)) if (mapped === sessionId) return chatId;
    return null;
  };

  const startSession = async (chatId, prompt) => {
    typing.start(chatId);
    try {
      const started = await host.sessions.start({
        prompt,
        projectId: CHATS_PROJECT_ID,
        ...(config.agent ? { agent: config.agent } : {}),
      });
      state.chats[chatId] = started.sessionId;
      await persist();
    } catch (error) {
      await send(chatId, `Não consegui iniciar a conversa: ${short(error instanceof Error ? error.message : String(error), 300)}`);
    }
  };

  const sendToSession = async (chatId, sessionId, prompt) => {
    typing.start(chatId);
    try {
      await host.sessions.send(sessionId, prompt);
    } catch (error) {
      if (isMissingSessionError(error)) {
        delete state.chats[chatId];
        await persist();
        await startSession(chatId, prompt);
        return;
      }
      await send(chatId, `Não consegui enviar a mensagem: ${short(error instanceof Error ? error.message : String(error), 300)}`);
    }
  };

  const answerPendingText = async (chatId, pending, text) => {
    let value = text;
    if (pending.type === 'number' || pending.type === 'integer') {
      value = Number(text);
      if (!Number.isFinite(value) || (pending.type === 'integer' && !Number.isInteger(value))) {
        await send(chatId, pending.type === 'integer' ? 'Preciso de um número inteiro.' : 'Preciso de um número.');
        return;
      }
    }
    try {
      await host.sessions.answerForm(pending.sessionId, pending.formId, { [pending.key]: value });
      pendingText.delete(chatId);
      await send(chatId, '✅ Resposta enviada.');
      typing.start(chatId);
    } catch (error) {
      pendingText.delete(chatId);
      if (isStaleRequestError(error)) {
        await sendToSession(chatId, pending.sessionId, text);
        return;
      }
      await send(chatId, `Não consegui enviar a resposta: ${short(error instanceof Error ? error.message : String(error), 300)}`);
    }
  };

  const handleCommand = async (chatId, command) => {
    if (command === '/new') {
      delete state.chats[chatId];
      clearPendingForChat(chatId);
      await persist();
      await send(chatId, '🆕 Nova conversa. Envia a próxima mensagem para começar.');
      return;
    }

    if (command === '/stop') {
      const sessionId = state.chats[chatId];
      if (!sessionId) {
        await send(chatId, 'Não há conversa ativa. Usa /new para começar uma.');
        return;
      }
      try {
        const result = await host.sessions.stop(sessionId);
        clearPendingForChat(chatId);
        await send(chatId, result?.stopped ? '⏹️ Turno parado.' : 'Não há nada a correr nessa conversa.');
      } catch (error) {
        await send(chatId, `Não consegui parar o turno: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }

    if (command === '/status') {
      const sessionId = state.chats[chatId];
      if (!sessionId) {
        await send(chatId, 'Sem conversa ativa. Usa /new para começar uma.');
        return;
      }
      try {
        const result = await host.sessions.status(sessionId);
        await send(chatId, `Agente: ${config.agent ?? 'padrão'}\nEstado: ${result?.status ?? 'desconhecido'}\nSessão: ${sessionId}`);
      } catch (error) {
        await send(chatId, `Não consegui ler o estado: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }

    if (command === '/help' || command === '/start') {
      await send(chatId, HELP_TEXT);
      return;
    }

    await send(chatId, `Comando desconhecido. Usa /help para ver os comandos.`);
  };

  const handleMessage = async (message) => {
    if (message?.chat?.type !== 'private') return;
    if (typeof message.text !== 'string') return;
    if (!isAllowed(message.from?.id)) return;

    const chatId = String(message.chat.id);
    const text = message.text.trim();
    if (!text) return;

    if (text.startsWith('/')) {
      const command = text.split(/\s+/, 1)[0].split('@')[0].toLowerCase();
      await handleCommand(chatId, command);
      return;
    }

    const pending = pendingText.get(chatId);
    if (pending) {
      await answerPendingText(chatId, pending, text);
      return;
    }

    const sessionId = state.chats[chatId];
    if (!sessionId) {
      await startSession(chatId, text);
      return;
    }
    await sendToSession(chatId, sessionId, text);
  };

  const handleCallback = async (callbackQuery) => {
    if (callbackQuery?.message?.chat?.type !== 'private') return;
    if (!isAllowed(callbackQuery.from?.id)) return;

    const chatId = String(callbackQuery.message.chat.id);
    const messageId = callbackQuery.message.message_id;
    const original = typeof callbackQuery.message.text === 'string' ? callbackQuery.message.text : '';
    const data = typeof callbackQuery.data === 'string' ? callbackQuery.data : '';

    if (data.startsWith('p:')) {
      const [, id, action] = data.split(':');
      const pending = pendingPermissions.get(id);
      if (!pending || pending.chatId !== chatId || (action !== 'allow' && action !== 'deny')) {
        await answerCallback(callbackQuery.id, 'Esta permissão já expirou.');
        return;
      }
      try {
        await host.sessions.answerPermission(pending.sessionId, pending.requestId, { decision: action });
        pendingPermissions.delete(id);
        await answerCallback(callbackQuery.id, action === 'allow' ? 'Permitido' : 'Negado');
        await editMessage(chatId, messageId, `${original}\n\n${action === 'allow' ? '✅ Permitido' : '❌ Negado'}`, { inline_keyboard: [] });
        typing.start(chatId);
      } catch (error) {
        pendingPermissions.delete(id);
        await answerCallback(callbackQuery.id, 'Não consegui responder.');
        await send(chatId, `Não consegui responder à permissão: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }

    if (data.startsWith('q:')) {
      const [, id, index] = data.split(':');
      const pending = pendingChoices.get(id);
      const option = pending?.options[Number(index)];
      if (!pending || pending.chatId !== chatId || !option) {
        await answerCallback(callbackQuery.id, 'Esta pergunta já expirou.');
        return;
      }
      try {
        await host.sessions.answerForm(pending.sessionId, pending.formId, { [pending.key]: option.value });
        pendingChoices.delete(id);
        await answerCallback(callbackQuery.id, 'Respondido');
        await editMessage(chatId, messageId, `${original}\n\n✅ ${option.label}`, { inline_keyboard: [] });
        typing.start(chatId);
      } catch (error) {
        pendingChoices.delete(id);
        await answerCallback(callbackQuery.id, 'Não consegui responder.');
        await send(chatId, `Não consegui enviar a resposta: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }

    await answerCallback(callbackQuery.id);
  };

  const handleUpdate = async (update) => {
    if (!update || typeof update !== 'object') return;
    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return;
    }
    if (update.message) await handleMessage(update.message);
  };

  const handlePermissionAsked = async (chatId, event, content, sessionId) => {
    const requestId = event.permission?.requestId;
    if (!requestId || content?.type !== 'permission-asked') return;

    const id = String(++pendingSequence);
    pendingPermissions.set(id, { chatId, sessionId, requestId });
    const resources = Array.isArray(content.resources) ? content.resources.slice(0, 10).join(', ') : '';
    const lines = [
      '🔐 O agente pede permissão',
      `Ação: ${content.action}`,
      ...(resources ? [`Recursos: ${resources}`] : []),
      ...(content.message ? ['', content.message] : []),
    ];
    await send(chatId, lines.join('\n'), {
      inline_keyboard: [[
        { text: '✅ Permitir', callback_data: `p:${id}:allow` },
        { text: '❌ Negar', callback_data: `p:${id}:deny` },
      ]],
    });
  };

  const handleQuestionAsked = async (chatId, content, sessionId) => {
    if (content?.type !== 'question-asked') return;
    const ask = content.ask;
    if (!ask) return;

    if (ask.kind === 'page') {
      await send(chatId, `❓ ${ask.title ?? 'O agente tem uma pergunta'}\n\nAbre o OpenChamber para responder.`);
      return;
    }

    const fields = Array.isArray(ask.fields) ? ask.fields : [];
    if (fields.length !== 1) {
      await send(chatId, `❓ ${ask.title ?? 'Pergunta'}\n\nEste formulário tem ${fields.length} campos — responde no OpenChamber.`);
      return;
    }

    const field = fields[0];
    const heading = [`❓ ${ask.title ?? 'Pergunta'}`, '', field.title, ...(field.description ? [field.description] : [])].join('\n');

    if (Array.isArray(field.options) && field.options.length > 0) {
      const id = String(++pendingSequence);
      pendingChoices.set(id, {
        chatId,
        sessionId,
        formId: ask.id,
        key: field.key,
        options: field.options.map((option) => ({ label: String(option.label), value: option.value })),
      });
      const keyboard = field.options.map((option, index) => [{
        text: short(String(option.label), 64),
        callback_data: `q:${id}:${index}`,
      }]);
      await send(chatId, heading, { inline_keyboard: keyboard });
      return;
    }

    if (field.type === 'boolean') {
      const id = String(++pendingSequence);
      pendingChoices.set(id, {
        chatId,
        sessionId,
        formId: ask.id,
        key: field.key,
        options: [{ label: 'Sim', value: true }, { label: 'Não', value: false }],
      });
      await send(chatId, heading, {
        inline_keyboard: [[
          { text: 'Sim', callback_data: `q:${id}:0` },
          { text: 'Não', callback_data: `q:${id}:1` },
        ]],
      });
      return;
    }

    if (field.type === 'string' || field.type === 'number' || field.type === 'integer') {
      pendingText.set(chatId, { sessionId, formId: ask.id, key: field.key, type: field.type });
      await send(chatId, `${heading}\n\nResponde a esta mensagem com o valor.`);
      return;
    }

    await send(chatId, `${heading}\n\nEste tipo de pergunta só pode ser respondido no OpenChamber.`);
  };

  const handleSessionEvent = async (request) => {
    const event = request?.event;
    if (!event?.session?.id || event.session.parentId) return { ok: true };

    const chatId = chatForSession(event.session.id);
    if (!chatId) return { ok: true };

    const content = request.content;
    try {
      if (event.type === 'turn-finished') {
        clearPendingForChat(chatId);
        const reply = content?.type === 'turn-finished' ? content.reply : '';
        const text = typeof reply === 'string' && reply.length > 0 ? reply : '(O agente terminou sem resposta.)';
        for (const chunk of splitMessage(text)) await send(chatId, chunk);
      } else if (event.type === 'turn-failed') {
        clearPendingForChat(chatId);
        const details = content?.type === 'turn-failed' ? content.error : null;
        const reason = details?.message || details?.type || 'erro desconhecido';
        await send(chatId, `❌ O turno falhou: ${short(reason, 1000)}`);
      } else if (event.type === 'permission-asked') {
        await handlePermissionAsked(chatId, event, content, event.session.id);
      } else if (event.type === 'question-asked') {
        await handleQuestionAsked(chatId, content, event.session.id);
      }
    } catch (error) {
      logger.error(`[telegram] falha ao tratar evento ${event.type}: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { ok: true };
  };

  return {
    init,
    applySettings,
    getState,
    getConfig,
    setOffset,
    handleUpdate,
    handleSessionEvent,
    dispose: () => typing.stopAll(),
  };
}
