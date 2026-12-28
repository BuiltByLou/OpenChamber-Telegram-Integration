import { connectHost } from '@openchamber/sdk';
import {
  applyHostReady,
  mountBadge,
  mountBanner,
  mountButton,
  mountSelect,
  mountSwitch,
  mountTextField,
} from '@openchamber/sdk/ui';

import { validateBotInput } from '../../shared/bot-validation.js';

const host = connectHost();
const root = document.querySelector('#root');
if (!root) throw new Error('Missing #root');

const STATUS = {
  running: { label: 'Running', tone: 'success' },
  'invalid-token': { label: 'Token rejected', tone: 'error' },
  error: { label: 'Error', tone: 'error' },
  starting: { label: 'Starting', tone: 'info' },
  stopped: { label: 'Stopped', tone: 'neutral' },
};

const emptyDraft = () => ({ name: '', token: '', allowedUsers: '', agent: '' });
const draftFromBot = (bot) => ({ name: bot.name, token: '', allowedUsers: bot.allowedUsers, agent: bot.agent ?? '' });
const normalizeAgents = (value) => ({
  defaultAgent: typeof value?.defaultAgent === 'string' ? value.defaultAgent : null,
  agents: Array.isArray(value?.agents) ? value.agents.filter((agent) => agent && typeof agent.id === 'string') : [],
});

const agentOptions = (current = '') => {
  const available = agents.agents ?? [];
  const options = [{
    id: '',
    label: agents.defaultAgent ? `Default agent (${agents.defaultAgent})` : 'Default agent',
    hint: 'Use the OpenCode default agent',
  }];
  for (const agent of available) {
    options.push({
      id: agent.id,
      label: agent.name || agent.id,
      ...(agent.description ? { hint: agent.description } : {}),
    });
  }
  if (current && !available.some((agent) => agent.id === current)) {
    options.push({ id: current, label: `${current} (current)`, hint: 'Not found in the current OpenCode configuration' });
  }
  return options;
};

let mounted = false;
let config = null;
let drafts = new Map();
let expandedBots = new Set();
let agents = { defaultAgent: null, agents: [] };
let adding = false;
let addDraft = emptyDraft();
let loading = true;
let els = null;
let typingSwitch = null;
let addButton = null;
let badgeHandles = new Map();
let refreshing = false;

const api = async (method, path, body) => {
  let result;
  try {
    result = await host.serviceRequest({
      method,
      path,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    throw new Error(`Could not reach the extension service: ${error instanceof Error ? error.message : String(error)}`);
  }
  let parsed = null;
  if (result.body) {
    try {
      parsed = JSON.parse(result.body);
    } catch {
      parsed = null;
    }
  }
  if (result.status >= 400) throw new Error(parsed?.error || `Request failed (HTTP ${result.status}).`);
  return parsed;
};

const showNotice = (tone, title, body, action) => {
  if (!els) return;
  els.noticeRoot.replaceChildren();
  els.noticeRoot.hidden = false;
  mountBanner(els.noticeRoot, {
    tone,
    title,
    ...(body ? { body } : {}),
    ...(action ? { action } : {}),
  });
};

const clearNotice = () => {
  if (!els) return;
  els.noticeRoot.replaceChildren();
  els.noticeRoot.hidden = true;
};

const setFieldError = (handles, field, error) => {
  for (const [key, handle] of Object.entries(handles)) handle.update({ error: key === field ? error : undefined });
};

const clearFieldErrors = (handles) => {
  for (const handle of Object.values(handles)) handle.update({ error: undefined });
};

const build = () => {
  root.replaceChildren();
  const shell = document.createElement('div');
  shell.className = 'tg-shell';
  root.append(shell);

  const header = document.createElement('header');
  header.className = 'tg-header';
  const title = document.createElement('h1');
  title.textContent = 'Telegram';
  const intro = document.createElement('p');
  intro.textContent = 'Connect Telegram bots to OpenCode agents through OpenChamber Chats. Each bot keeps its own Telegram polling, allowed users, agent and conversations.';
  header.append(title, intro);
  shell.append(header);

  const noticeRoot = document.createElement('div');
  noticeRoot.className = 'tg-notice';
  noticeRoot.hidden = true;
  shell.append(noticeRoot);

  const globalSection = document.createElement('section');
  globalSection.className = 'tg-section';
  const globalCard = document.createElement('div');
  globalCard.className = 'tg-card';
  const typingRoot = document.createElement('div');
  globalCard.append(typingRoot);
  globalSection.append(globalCard);
  typingSwitch = mountSwitch(typingRoot, {
    label: 'Typing indicator',
    description: 'Show “typing…” in Telegram while the agent is working on a reply.',
    checked: true,
    disabled: true,
    onChange: (checked) => { void setTyping(checked); },
  });
  shell.append(globalSection);

  const botsSection = document.createElement('section');
  botsSection.className = 'tg-section';
  const sectionHead = document.createElement('div');
  sectionHead.className = 'tg-section-head';
  const botsHeading = document.createElement('h2');
  botsHeading.textContent = 'Bots';
  const addRoot = document.createElement('div');
  addButton = mountButton(addRoot, {
    label: 'Add bot',
    size: 'sm',
    disabled: true,
    onClick: () => { void openAddForm(); },
  });
  sectionHead.append(botsHeading, addRoot);
  const addFormRoot = document.createElement('div');
  const botsRoot = document.createElement('div');
  botsRoot.className = 'tg-bots';
  botsSection.append(sectionHead, addFormRoot, botsRoot);
  shell.append(botsSection);

  const footer = document.createElement('footer');
  footer.className = 'tg-footer';
  footer.textContent = 'Bot tokens are stored in the extension’s private data folder on the OpenChamber server (mode 0600), not in OpenChamber’s secret vault. Only the local Telegram service reads them. Each bot has its own polling loop, chat mappings and OpenChamber Chats.';
  shell.append(footer);

  els = { noticeRoot, addFormRoot, botsRoot, botsHeading };
};

const updateAddButton = () => {
  addButton.update({ disabled: loading || !config || adding });
};

const openAddForm = async () => {
  try {
    agents = normalizeAgents(await api('GET', '/agents'));
  } catch {
    void 0;
  }
  adding = true;
  addDraft = emptyDraft();
  renderAddForm();
  updateAddButton();
};

const renderAddForm = () => {
  if (!els) return;
  els.addFormRoot.replaceChildren();
  if (!adding) return;

  const card = document.createElement('section');
  card.className = 'tg-card tg-card-add';
  const head = document.createElement('div');
  head.className = 'tg-card-head';
  const heading = document.createElement('h3');
  heading.textContent = 'New bot';
  head.append(heading);
  card.append(head);

  const fields = document.createElement('div');
  fields.className = 'tg-fields';
  card.append(fields);

  const agentSelect = mountSelect(fields, {
    label: 'Agent',
    value: addDraft.agent || '',
    options: agentOptions(addDraft.agent),
    onChange: (value) => {
      addDraft.agent = value;
      agentSelect.update({ value });
    },
  });
  const handles = {
    name: mountTextField(fields, {
      label: 'Name',
      value: addDraft.name,
      placeholder: 'Recipes',
      helper: 'A label to tell your bots apart.',
      onChange: (value) => { addDraft.name = value; },
    }),
    token: mountTextField(fields, {
      label: 'Bot token',
      value: addDraft.token,
      placeholder: '123456:ABC...',
      password: true,
      helper: 'Token from @BotFather.',
      onChange: (value) => { addDraft.token = value; },
    }),
    allowedUsers: mountTextField(fields, {
      label: 'Allowed users',
      value: addDraft.allowedUsers,
      placeholder: '123456789, 987654321',
      helper: 'Numeric Telegram user IDs, separated by commas.',
      onChange: (value) => { addDraft.allowedUsers = value; },
    }),
    agent: agentSelect,
  };

  const actions = document.createElement('div');
  actions.className = 'tg-actions';
  const createButton = mountButton(actions, {
    label: 'Add bot',
    size: 'sm',
    onClick: () => { void submitAdd(handles, createButton); },
  });
  mountButton(actions, {
    label: 'Cancel',
    variant: 'ghost',
    size: 'sm',
    onClick: () => {
      adding = false;
      addDraft = emptyDraft();
      renderAddForm();
      updateAddButton();
    },
  });
  card.append(actions);
  els.addFormRoot.append(card);
};

const submitAdd = async (handles, createButton) => {
  const validation = validateBotInput(addDraft, { requireToken: true });
  if (!validation.ok) {
    setFieldError(handles, validation.field, validation.error);
    showNotice('error', 'Check the bot details', validation.error);
    return;
  }
  clearFieldErrors(handles);
  clearNotice();
  createButton.update({ loading: true, disabled: true });
  try {
    const existingIds = new Set((config?.bots ?? []).map((bot) => bot.id));
    const next = await api('POST', '/bots', addDraft);
    const created = next.bots.find((bot) => !existingIds.has(bot.id));
    if (created) expandedBots.add(created.id);
    adding = false;
    addDraft = emptyDraft();
    applyConfig(next);
    showNotice('success', 'Bot added', 'The new bot starts polling Telegram now.');
  } catch (error) {
    createButton.update({ loading: false, disabled: false });
    showNotice('error', 'Could not add the bot', error.message);
  }
};

const renderBotCard = (bot) => {
  const draft = drafts.get(bot.id) ?? draftFromBot(bot);
  drafts.set(bot.id, draft);

  const card = document.createElement('section');
  card.className = 'tg-card tg-bot-card';
  card.dataset.botId = bot.id;

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'tg-card-head tg-card-toggle';
  head.setAttribute('aria-expanded', String(expandedBots.has(bot.id)));

  const heading = document.createElement('h3');
  heading.textContent = bot.name || draft.name || 'Bot';
  const titleWrap = document.createElement('span');
  titleWrap.className = 'tg-card-title';
  titleWrap.append(heading);

  const status = STATUS[bot.status] ?? { label: bot.status || 'Unknown', tone: 'neutral' };
  const statusRoot = document.createElement('span');
  const badge = mountBadge(statusRoot, { label: status.label, tone: status.tone });
  badgeHandles.set(bot.id, badge);
  const chevron = document.createElement('span');
  chevron.className = 'tg-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  const meta = document.createElement('span');
  meta.className = 'tg-card-meta';
  meta.append(statusRoot, chevron);
  head.append(titleWrap, meta);
  card.append(head);

  const body = document.createElement('div');
  body.className = 'tg-card-body';
  body.hidden = !expandedBots.has(bot.id);

  const setExpanded = (value) => {
    if (value) expandedBots.add(bot.id);
    else expandedBots.delete(bot.id);
    head.setAttribute('aria-expanded', String(value));
    body.hidden = !value;
  };
  head.addEventListener('click', () => setExpanded(!expandedBots.has(bot.id)));

  const fields = document.createElement('div');
  fields.className = 'tg-fields';

  const handles = {
    name: mountTextField(fields, {
      label: 'Name',
      value: draft.name,
      helper: 'A label to tell your bots apart.',
      onChange: (value) => {
        draft.name = value;
        heading.textContent = value.trim() || 'Bot';
      },
    }),
    token: mountTextField(fields, {
      label: 'Bot token',
      value: draft.token,
      placeholder: bot.hasToken ? 'Configured — leave blank to keep' : '123456:ABC...',
      password: true,
      helper: bot.hasToken ? 'A token is saved. Leave blank to keep it.' : 'Token from @BotFather.',
      onChange: (value) => { draft.token = value; },
    }),
    allowedUsers: mountTextField(fields, {
      label: 'Allowed users',
      value: draft.allowedUsers,
      placeholder: '123456789, 987654321',
      helper: 'Numeric Telegram user IDs, separated by commas.',
      onChange: (value) => { draft.allowedUsers = value; },
    }),
    agent: mountSelect(fields, {
      label: 'Agent',
      value: draft.agent || '',
      options: agentOptions(draft.agent),
      onChange: (value) => {
        draft.agent = value;
        handles.agent.update({ value });
      },
    }),
  };

  const actions = document.createElement('div');
  actions.className = 'tg-actions';
  const saveRoot = document.createElement('span');
  const removeRoot = document.createElement('span');
  const cancelRoot = document.createElement('span');
  cancelRoot.hidden = true;
  actions.append(saveRoot, removeRoot, cancelRoot);
  body.append(fields, actions);
  card.append(body);

  let confirming = false;
  let confirmTimer = null;

  const setConfirming = (value) => {
    confirming = value;
    if (confirmTimer) clearTimeout(confirmTimer);
    confirmTimer = null;
    removeButton.update({ label: value ? 'Confirm remove' : 'Remove', variant: value ? 'destructive' : 'ghost' });
    cancelRoot.hidden = !value;
    if (value) confirmTimer = setTimeout(() => setConfirming(false), 5000);
  };

  const saveButton = mountButton(saveRoot, {
    label: 'Save',
    variant: 'secondary',
    size: 'sm',
    onClick: () => { void submitSave(bot, handles, saveButton); },
  });

  const removeButton = mountButton(removeRoot, {
    label: 'Remove',
    variant: 'ghost',
    size: 'sm',
    onClick: () => {
      if (!confirming) {
        setConfirming(true);
        return;
      }
      if (confirmTimer) clearTimeout(confirmTimer);
      confirmTimer = null;
      void submitRemove(bot, handles, saveButton, removeButton, setConfirming);
    },
  });

  mountButton(cancelRoot, {
    label: 'Cancel',
    variant: 'ghost',
    size: 'sm',
    onClick: () => setConfirming(false),
  });

  return card;
};

const submitSave = async (bot, handles, saveButton) => {
  const draft = drafts.get(bot.id);
  const validation = validateBotInput(draft, { requireToken: !bot.hasToken });
  if (!validation.ok) {
    setFieldError(handles, validation.field, validation.error);
    showNotice('error', 'Check the bot details', validation.error);
    return;
  }
  clearFieldErrors(handles);
  clearNotice();
  saveButton.update({ loading: true, disabled: true });
  try {
    const next = await api('PUT', `/bots/${encodeURIComponent(bot.id)}`, { ...draft });
    const restarted = draft.token.trim().length > 0;
    applyConfig(next, { resetIds: [bot.id] });
    showNotice(
      'success',
      `Saved "${draft.name.trim()}"`,
      restarted ? 'The bot restarted polling with the new token.' : 'Changes apply immediately; the next messages use the new settings.',
    );
  } catch (error) {
    saveButton.update({ loading: false, disabled: false });
    showNotice('error', 'Could not save the bot', error.message);
  }
};

const submitRemove = async (bot, handles, saveButton, removeButton, setConfirming) => {
  clearFieldErrors(handles);
  clearNotice();
  saveButton.update({ disabled: true });
  removeButton.update({ loading: true, disabled: true });
  try {
    const next = await api('DELETE', `/bots/${encodeURIComponent(bot.id)}`);
    expandedBots.delete(bot.id);
    applyConfig(next);
    showNotice('success', `Removed "${bot.name}"`, 'Its Telegram polling stopped and its saved chat mapping was deleted.');
  } catch (error) {
    setConfirming(false);
    saveButton.update({ disabled: false });
    removeButton.update({ loading: false, disabled: false });
    showNotice('error', 'Could not remove the bot', error.message);
  }
};

const renderAll = () => {
  if (!els) return;
  if (!config) {
    typingSwitch.update({ checked: true, disabled: true });
    updateAddButton();
    els.botsHeading.textContent = 'Bots';
    els.botsRoot.replaceChildren();
    const placeholder = document.createElement('div');
    placeholder.className = 'tg-empty';
    placeholder.textContent = loading ? 'Loading…' : 'Settings are unavailable. Use Retry above.';
    els.botsRoot.append(placeholder);
    renderAddForm();
    return;
  }

  typingSwitch.update({ checked: Boolean(config.typingIndicator), disabled: false });
  updateAddButton();
  els.botsHeading.textContent = `Bots${config.bots.length > 0 ? ` (${config.bots.length})` : ''}`;
  badgeHandles = new Map();
  els.botsRoot.replaceChildren();
  if (config.bots.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tg-empty';
    empty.textContent = 'No bots yet. Choose Add bot to connect one.';
    els.botsRoot.append(empty);
  } else {
    for (const bot of config.bots) els.botsRoot.append(renderBotCard(bot));
  }
  renderAddForm();
};

const applyConfig = (next, { resetIds = [] } = {}) => {
  config = next;
  loading = false;
  const nextDrafts = new Map();
  for (const bot of config.bots) {
    if (resetIds.includes(bot.id) || !drafts.has(bot.id)) nextDrafts.set(bot.id, draftFromBot(bot));
    else nextDrafts.set(bot.id, drafts.get(bot.id));
  }
  drafts = nextDrafts;
  renderAll();
};

const refreshStatuses = async () => {
  if (refreshing || loading || !config || adding || document.hidden) return;
  refreshing = true;
  try {
    const next = await api('GET', '/config');
    if (!config) return;
    const currentIds = config.bots.map((bot) => bot.id);
    const nextIds = next.bots.map((bot) => bot.id);
    const sameBots = currentIds.length === nextIds.length && currentIds.every((id, index) => id === nextIds[index]);
    if (!sameBots) {
      if (!adding) applyConfig(next);
      return;
    }
    const typingChanged = Boolean(next.typingIndicator) !== Boolean(config.typingIndicator);
    config = {
      ...config,
      typingIndicator: Boolean(next.typingIndicator),
      bots: config.bots.map((bot) => {
        const fresh = next.bots.find((entry) => entry.id === bot.id);
        return fresh ? { ...bot, hasToken: fresh.hasToken, status: fresh.status } : bot;
      }),
    };
    if (typingChanged) typingSwitch.update({ checked: Boolean(config.typingIndicator), disabled: false });
    for (const bot of config.bots) {
      const badge = badgeHandles.get(bot.id);
      if (!badge) continue;
      const status = STATUS[bot.status] ?? { label: bot.status || 'Unknown', tone: 'neutral' };
      badge.update({ label: status.label, tone: status.tone });
    }
  } catch {
    void 0;
  } finally {
    refreshing = false;
  }
};

const loadConfig = async () => {
  loading = true;
  renderAll();
  try {
    const next = await api('GET', '/config');
    try {
      agents = normalizeAgents(await api('GET', '/agents'));
    } catch {
      agents = { defaultAgent: null, agents: [] };
    }
    drafts = new Map();
    expandedBots = new Set();
    adding = false;
    addDraft = emptyDraft();
    clearNotice();
    applyConfig(next);
  } catch (error) {
    loading = false;
    renderAll();
    showNotice('error', 'Could not load Telegram settings', error.message, {
      label: 'Retry',
      onClick: () => {
        clearNotice();
        void loadConfig();
      },
    });
  }
};

const setTyping = async (checked) => {
  if (!config) return;
  typingSwitch.update({ checked, disabled: true });
  try {
    const next = await api('PATCH', '/config', { typingIndicator: checked });
    config = next;
    typingSwitch.update({ checked: Boolean(next.typingIndicator), disabled: false });
    showNotice(
      'success',
      checked ? 'Typing indicator on' : 'Typing indicator off',
      'Applies to every bot immediately.',
    );
  } catch (error) {
    typingSwitch.update({ checked: Boolean(config.typingIndicator), disabled: false });
    showNotice('error', 'Could not change the typing indicator', error.message);
  }
};

host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  if (mounted) return;
  mounted = true;
  build();
  void loadConfig();
  window.setInterval(() => { void refreshStatuses(); }, 5000);
});
