// service/src/main.js
import os2 from "node:os";
import path5 from "node:path";

// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = /* @__PURE__ */ new WeakMap();
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== void 0)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1e3));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_WIRE_VERSION = 1;
var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
var isGuestSessionEventType = (value) => EVENT_TYPES.has(value);
var readSessionEventRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, event, content } = wire;
  if (v !== SESSION_EVENTS_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (Object(event) !== event || event === void 0)
    return null;
  const { id, type, at, session, project, linked, permission, question } = event;
  if (String(id) !== id || id.length === 0)
    return null;
  if (String(type) !== type || !isGuestSessionEventType(type))
    return null;
  if (!Number.isFinite(at))
    return null;
  if (Object(session) !== session || session === void 0)
    return null;
  const sessionId = session.id;
  if (String(sessionId) !== sessionId || sessionId.length === 0)
    return null;
  const parentId = session.parentId;
  if (parentId !== null && (String(parentId) !== parentId || parentId.length === 0))
    return null;
  if (Object(project) !== project || project === void 0)
    return null;
  const directory = project.directory;
  if (directory !== null && (String(directory) !== directory || directory.length === 0))
    return null;
  if (!Array.isArray(linked))
    return null;
  const request = {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId,
    event: { id, type, at: Number(at), session: { id: sessionId, parentId }, project: { directory }, linked }
  };
  if (permission !== void 0) {
    if (Object(permission) !== permission)
      return null;
    const permissionRequestId = permission.requestId;
    if (String(permissionRequestId) !== permissionRequestId || permissionRequestId.length === 0)
      return null;
    request.event.permission = { requestId: permissionRequestId };
  }
  if (question !== void 0) {
    if (Object(question) !== question)
      return null;
    const { kind, id: questionId } = question;
    if (kind !== "form" && kind !== "page")
      return null;
    if (String(questionId) !== questionId || questionId.length === 0)
      return null;
    request.event.question = { kind, id: questionId };
  }
  if (content !== void 0) {
    if (Object(content) !== content || content.type !== type)
      return null;
    request.content = content;
  }
  return request;
};

// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 3e4;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
var MENTIONS_IDLE_MS = 10 * 6e4;
var ServiceHostError = class extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
};
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== void 0)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === void 0 ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    readLocale: () => call("locale.read", {}).then(({ locale }) => locale),
    opencodePlugin: {
      getOptions: () => call("opencodePlugin.getOptions", {}),
      setOptions: (options, update) => {
        const input = { options };
        if (update?.unset !== void 0)
          input.unset = update.unset;
        if (update?.replace !== void 0)
          input.replace = update.replace;
        return call("opencodePlugin.setOptions", input);
      }
    },
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark }),
    notify: (input) => call("notifications.send", input),
    providerAccounts: {
      list: () => call("providerAccounts.list", {}).then(({ providers }) => providers),
      activate: (input) => call("providerAccounts.activate", input)
    }
  };
};

// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "TOO_MANY_NOTIFICATIONS",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);

// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
var OPENCHAMBER_SERVICE_DATA_DIR = "OPENCHAMBER_SERVICE_DATA_DIR";
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

// service/src/bot-manager.js
import { rm as rm3 } from "node:fs/promises";
import path4 from "node:path";

// service/src/agents.js
import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
function defaultOpenCodeConfigDir({ env = process.env, homedir = os.homedir() } = {}) {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR;
  if (env.XDG_CONFIG_HOME) return path.join(env.XDG_CONFIG_HOME, "opencode");
  return path.join(homedir, ".config", "opencode");
}
function parseJsonc(text) {
  let withoutComments = "";
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (lineComment) {
      if (char === "\n") {
        lineComment = false;
        withoutComments += char;
      }
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false;
        index += 1;
      } else if (char === "\n") {
        withoutComments += char;
      }
      continue;
    }
    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }
    if (char === "/" && next === "/") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      blockComment = true;
      index += 1;
      continue;
    }
    withoutComments += char;
  }
  let result = "";
  inString = false;
  escaped = false;
  for (let index = 0; index < withoutComments.length; index += 1) {
    const char = withoutComments[index];
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ",") {
      let lookahead = index + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead += 1;
      if (withoutComments[lookahead] === "}" || withoutComments[lookahead] === "]") continue;
    }
    result += char;
  }
  return JSON.parse(result);
}
var BUILTIN_AGENTS = [
  { id: "build", name: "Build", description: "The default coding agent.", mode: "primary" },
  { id: "plan", name: "Plan", description: "Read-only planning agent.", mode: "primary" }
];
var applyDefinition = (agents, id, definition = {}) => {
  const existing = agents.get(id);
  const next = existing ?? {
    id,
    name: id,
    description: "",
    mode: "primary",
    hidden: false,
    disabled: false
  };
  if (typeof definition.description === "string" && definition.description.trim()) next.description = definition.description.trim();
  if (definition.mode === "primary" || definition.mode === "subagent" || definition.mode === "all") next.mode = definition.mode;
  if (typeof definition.hidden === "boolean") next.hidden = definition.hidden;
  if (typeof definition.disabled === "boolean") next.disabled = definition.disabled;
  agents.set(id, next);
};
var boolValue = (value) => {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return void 0;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return void 0;
};
var frontmatterValue = (block, key) => {
  const lines = block.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line));
  if (start < 0) return void 0;
  const collected = [lines[start].replace(new RegExp(`^${key}\\s*:\\s*`), "")];
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^\s+\S/.test(lines[index])) collected.push(lines[index].trim());
    else break;
  }
  let value = collected.join(" ").trim();
  if (value.startsWith('"') && value.endsWith('"') || value.startsWith("'") && value.endsWith("'")) {
    value = value.slice(1, -1);
  }
  return value;
};
var readAgentFile = async (filePath, relativePath) => {
  let text;
  try {
    text = await readFile(filePath, "utf8");
  } catch {
    return null;
  }
  const match = /^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const block = match ? match[1] : "";
  const declaredName = frontmatterValue(block, "name");
  const id = declaredName || relativePath.replace(/\.md$/i, "").split(path.sep).join("/");
  return {
    id,
    description: frontmatterValue(block, "description"),
    mode: frontmatterValue(block, "mode"),
    hidden: boolValue(frontmatterValue(block, "hidden")),
    disabled: boolValue(frontmatterValue(block, "disabled"))
  };
};
var walkAgentFiles = async (dir, relative = "") => {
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
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      files.push({ filePath: path.join(dir, entry.name), relativePath: nextRelative });
    }
  }
  return files;
};
async function listAvailableAgents({ configDir = defaultOpenCodeConfigDir() } = {}) {
  const agents = /* @__PURE__ */ new Map();
  for (const agent of BUILTIN_AGENTS) agents.set(agent.id, { ...agent, hidden: false, disabled: false });
  let defaultAgent = null;
  for (const fileName of ["opencode.json", "opencode.jsonc"]) {
    let parsed;
    try {
      parsed = parseJsonc(await readFile(path.join(configDir, fileName), "utf8"));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    if (typeof parsed.default_agent === "string" && parsed.default_agent.trim()) defaultAgent = parsed.default_agent.trim();
    if (!parsed.agents || typeof parsed.agents !== "object" || Array.isArray(parsed.agents)) continue;
    for (const [id, definition] of Object.entries(parsed.agents)) {
      if (!id || !definition || typeof definition !== "object" || Array.isArray(definition)) continue;
      applyDefinition(agents, id, definition);
    }
  }
  const files = await walkAgentFiles(path.join(configDir, "agents"));
  for (const { filePath, relativePath } of files) {
    const definition = await readAgentFile(filePath, relativePath);
    if (definition) applyDefinition(agents, definition.id, definition);
  }
  const visible = [...agents.values()].filter((agent) => !agent.hidden && !agent.disabled && (agent.mode === "primary" || agent.mode === "all")).map(({ id, name, description }) => ({ id, name, description }));
  return { defaultAgent, agents: visible };
}

// service/src/bots.js
import { randomUUID } from "node:crypto";
import { mkdir, readFile as readFile2, rename, rm, writeFile } from "node:fs/promises";
import path2 from "node:path";

// shared/bot-validation.js
function normalizeAllowedUsers(value) {
  const ids = [];
  const invalid = [];
  for (const entry of String(value ?? "").split(/[\s,;]+/).filter(Boolean)) {
    const id = entry.replace(/^(?:telegram|tg):/i, "");
    if (/^\d+$/.test(id)) {
      if (!ids.includes(id)) ids.push(id);
    } else {
      invalid.push(entry);
    }
  }
  return { ids, invalid, value: ids.join(", ") };
}
function validateBotInput(input, { requireToken = true } = {}) {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name) return { ok: false, field: "name", error: "Name is required." };
  if (name.length > 64) return { ok: false, field: "name", error: "Name must be at most 64 characters." };
  const token = typeof input?.token === "string" ? input.token.trim() : "";
  if (requireToken && !token) return { ok: false, field: "token", error: "Bot token is required." };
  if (token.length > 256) return { ok: false, field: "token", error: "Bot token is too long." };
  const users = normalizeAllowedUsers(input?.allowedUsers);
  if (users.invalid.length > 0) {
    return {
      ok: false,
      field: "allowedUsers",
      error: `Allowed users must be numeric Telegram IDs. Invalid: ${users.invalid.join(", ")}`
    };
  }
  if (users.ids.length === 0) {
    return { ok: false, field: "allowedUsers", error: "Add at least one numeric Telegram user ID." };
  }
  const agent = typeof input?.agent === "string" ? input.agent.trim() : "";
  if (agent.length > 128) return { ok: false, field: "agent", error: "Agent ID must be at most 128 characters." };
  return {
    ok: true,
    value: {
      name,
      token,
      allowedUsers: users.value,
      agent: agent || null
    }
  };
}

// service/src/bots.js
var MAX_BOTS = 20;
var ConfigError = class extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ConfigError";
    this.status = status;
  }
};
var emptyConfig = () => ({ version: 1, typingIndicator: true, bots: [] });
var newBotId = () => `bot_${randomUUID()}`;
var isText = (value) => typeof value === "string" && value.length > 0;
var normalizeBot = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (!isText(value.id) || !isText(value.name) || !isText(value.token)) return null;
  if (typeof value.allowedUsers !== "string") return null;
  const agent = typeof value.agent === "string" && value.agent.trim() ? value.agent.trim() : null;
  return {
    id: value.id,
    name: value.name.trim(),
    token: value.token.trim(),
    allowedUsers: value.allowedUsers,
    agent
  };
};
var normalizeConfig = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyConfig();
  const typingIndicator = typeof raw.typingIndicator === "boolean" ? raw.typingIndicator : true;
  const seen = /* @__PURE__ */ new Set();
  const bots = [];
  if (Array.isArray(raw.bots)) {
    for (const entry of raw.bots) {
      const bot = normalizeBot(entry);
      if (!bot || seen.has(bot.id)) continue;
      seen.add(bot.id);
      bots.push(bot);
    }
  }
  return { version: 1, typingIndicator, bots };
};
function createConfigStore(filePath) {
  let writing = Promise.resolve();
  let sequence = 0;
  const load = async () => {
    try {
      return normalizeConfig(JSON.parse(await readFile2(filePath, "utf8")));
    } catch {
      return emptyConfig();
    }
  };
  const write = async (config) => {
    await mkdir(path2.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${++sequence}`;
    try {
      await writeFile(tmp, `${JSON.stringify(config, null, 2)}
`, { encoding: "utf8", mode: 384 });
      await rename(tmp, filePath);
    } catch (error) {
      await rm(tmp, { force: true }).catch(() => {
      });
      throw error;
    }
  };
  const save = (config) => {
    const run = writing.then(() => write(normalizeConfig(config)));
    writing = run.catch(() => {
    });
    return run;
  };
  return { load, save };
}
function createBot(input, { id = newBotId(), existingIds = [] } = {}) {
  if (existingIds.includes(id)) throw new ConfigError("Bot ID already exists.");
  const check = validateBotInput(input, { requireToken: true });
  if (!check.ok) throw new ConfigError(check.error);
  return { id, ...check.value };
}
function applyBotUpdate(bot, patch = {}) {
  const merged = {
    name: patch.name !== void 0 ? patch.name : bot.name,
    token: typeof patch.token === "string" && patch.token.trim() ? patch.token : bot.token,
    allowedUsers: patch.allowedUsers !== void 0 ? patch.allowedUsers : bot.allowedUsers,
    agent: patch.agent !== void 0 ? patch.agent : bot.agent ?? ""
  };
  const check = validateBotInput(merged, { requireToken: true });
  if (!check.ok) throw new ConfigError(check.error);
  return { ...bot, ...check.value };
}
function publicConfig(config, statuses = /* @__PURE__ */ new Map()) {
  const statusOf = (id) => (typeof statuses.get === "function" ? statuses.get(id) : statuses[id]) ?? "stopped";
  return {
    typingIndicator: config.typingIndicator,
    bots: config.bots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      allowedUsers: bot.allowedUsers,
      agent: bot.agent ?? "",
      hasToken: Boolean(bot.token),
      status: statusOf(bot.id)
    }))
  };
}

// service/src/config.js
var parseBoolean = (value, fallback) => {
  if (value === void 0 || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const normalized = String(value).trim().toLowerCase();
  if (["true", "1", "on", "yes"].includes(normalized)) return true;
  if (["false", "0", "off", "no"].includes(normalized)) return false;
  return fallback;
};
function parseBotSettings(raw = {}) {
  const agent = typeof raw.agent === "string" && raw.agent.trim() ? raw.agent.trim() : null;
  const typingIndicator = parseBoolean(raw["typing-indicator"], true);
  const users = normalizeAllowedUsers(raw["allowed-users"]);
  return {
    agent,
    typingIndicator,
    allowedUsers: new Set(users.ids),
    invalidAllowedUsers: users.invalid
  };
}

// service/src/format.js
var TELEGRAM_MESSAGE_LIMIT = 4096;
function splitMessage(text, limit = TELEGRAM_MESSAGE_LIMIT) {
  if (text.length <= limit) return [text];
  const chunks = [];
  let rest = text;
  while (rest.length > limit) {
    const window2 = rest.slice(0, limit);
    const newline = window2.lastIndexOf("\n");
    const cut = newline > 0 ? newline + 1 : limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

// service/src/state.js
import { mkdir as mkdir2, readFile as readFile3, rename as rename2, writeFile as writeFile2, rm as rm2 } from "node:fs/promises";
import path3 from "node:path";
var emptyState = () => ({ offset: 0, chats: {} });
var isValid = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (!Number.isSafeInteger(value.offset) || value.offset < 0) return false;
  if (!value.chats || typeof value.chats !== "object" || Array.isArray(value.chats)) return false;
  return Object.entries(value.chats).every(([chatId, sessionId]) => /^-?\d+$/.test(chatId) && typeof sessionId === "string" && sessionId.length > 0);
};
function createStateStore(filePath) {
  let writing = Promise.resolve();
  let sequence = 0;
  const load = async () => {
    try {
      const parsed = JSON.parse(await readFile3(filePath, "utf8"));
      return isValid(parsed) ? { offset: parsed.offset, chats: { ...parsed.chats } } : emptyState();
    } catch {
      return emptyState();
    }
  };
  const write = async (state) => {
    await mkdir2(path3.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${++sequence}`;
    try {
      await writeFile2(tmp, `${JSON.stringify(state, null, 2)}
`, { encoding: "utf8", mode: 384 });
      await rename2(tmp, filePath);
    } catch (error) {
      await rm2(tmp, { force: true }).catch(() => {
      });
      throw error;
    }
  };
  const save = (state) => {
    const run = writing.then(() => write({ offset: state.offset, chats: { ...state.chats } }));
    writing = run.catch(() => {
    });
    return run;
  };
  return { load, save };
}

// service/src/typing.js
function createTypingIndicator({ telegram, isEnabled, logger = console, intervalMs = 4e3 }) {
  const timers = /* @__PURE__ */ new Map();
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
      await telegram.sendChatAction(chatId, "typing");
    } catch (error) {
      logger.warn(`[telegram] falha ao mostrar o indicador de escrita: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!timers.has(chatId)) return;
    if (!isEnabled()) {
      stop(chatId);
      return;
    }
    const timer = setTimeout(() => {
      void tick(chatId);
    }, intervalMs);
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
    isActive: (chatId) => timers.has(chatId)
  };
}

// service/src/bridge.js
var CHATS_PROJECT_ID = "openchamber:chats";
var HELP_TEXT = [
  "Comandos:",
  "/new \u2014 come\xE7a uma conversa nova",
  "/stop \u2014 para o turno atual",
  "/status \u2014 mostra a conversa e o estado",
  "/help \u2014 mostra esta ajuda",
  "",
  "Envia uma mensagem ou link para falar com o agente."
].join("\n");
var truncate = (text, limit = 4096) => text.length <= limit ? text : `${text.slice(0, limit - 1)}\u2026`;
var short = (text, limit = 80) => text.length <= limit ? text : `${text.slice(0, limit - 1)}\u2026`;
var isMissingSessionError = (error) => {
  const code = error?.code;
  const message = typeof error?.message === "string" ? error.message : "";
  if (code === "NOT_FOUND" || code === "NO_SESSION") return true;
  if (code === "SESSION_FAILED" && (error?.status === 404 || /session not found/i.test(message))) return true;
  return /session not found/i.test(message);
};
var isStaleRequestError = (error) => error?.status === 404 || error?.code === "NOT_FOUND" || error?.code === "NO_SESSION" || isMissingSessionError(error);
function createBridge({ host: host2, telegram, store, logger = console, typingIntervalMs = 4e3 }) {
  let state = emptyState();
  let config = parseBotSettings({});
  let pendingSequence = 0;
  const typing = createTypingIndicator({
    telegram,
    isEnabled: () => config.typingIndicator,
    logger,
    intervalMs: typingIntervalMs
  });
  const pendingPermissions = /* @__PURE__ */ new Map();
  const pendingChoices = /* @__PURE__ */ new Map();
  const pendingText = /* @__PURE__ */ new Map();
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
      logger.error(`[telegram] n\xE3o consegui guardar o estado: ${error instanceof Error ? error.message : String(error)}`);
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
      const started = await host2.sessions.start({
        prompt,
        projectId: CHATS_PROJECT_ID,
        ...config.agent ? { agent: config.agent } : {}
      });
      state.chats[chatId] = started.sessionId;
      await persist();
    } catch (error) {
      await send(chatId, `N\xE3o consegui iniciar a conversa: ${short(error instanceof Error ? error.message : String(error), 300)}`);
    }
  };
  const sendToSession = async (chatId, sessionId, prompt) => {
    typing.start(chatId);
    try {
      await host2.sessions.send(sessionId, prompt);
    } catch (error) {
      if (isMissingSessionError(error)) {
        delete state.chats[chatId];
        await persist();
        await startSession(chatId, prompt);
        return;
      }
      await send(chatId, `N\xE3o consegui enviar a mensagem: ${short(error instanceof Error ? error.message : String(error), 300)}`);
    }
  };
  const answerPendingText = async (chatId, pending, text) => {
    let value = text;
    if (pending.type === "number" || pending.type === "integer") {
      value = Number(text);
      if (!Number.isFinite(value) || pending.type === "integer" && !Number.isInteger(value)) {
        await send(chatId, pending.type === "integer" ? "Preciso de um n\xFAmero inteiro." : "Preciso de um n\xFAmero.");
        return;
      }
    }
    try {
      await host2.sessions.answerForm(pending.sessionId, pending.formId, { [pending.key]: value });
      pendingText.delete(chatId);
      await send(chatId, "\u2705 Resposta enviada.");
      typing.start(chatId);
    } catch (error) {
      pendingText.delete(chatId);
      if (isStaleRequestError(error)) {
        await sendToSession(chatId, pending.sessionId, text);
        return;
      }
      await send(chatId, `N\xE3o consegui enviar a resposta: ${short(error instanceof Error ? error.message : String(error), 300)}`);
    }
  };
  const handleCommand = async (chatId, command) => {
    if (command === "/new") {
      delete state.chats[chatId];
      clearPendingForChat(chatId);
      await persist();
      await send(chatId, "\u{1F195} Nova conversa. Envia a pr\xF3xima mensagem para come\xE7ar.");
      return;
    }
    if (command === "/stop") {
      const sessionId = state.chats[chatId];
      if (!sessionId) {
        await send(chatId, "N\xE3o h\xE1 conversa ativa. Usa /new para come\xE7ar uma.");
        return;
      }
      try {
        const result = await host2.sessions.stop(sessionId);
        clearPendingForChat(chatId);
        await send(chatId, result?.stopped ? "\u23F9\uFE0F Turno parado." : "N\xE3o h\xE1 nada a correr nessa conversa.");
      } catch (error) {
        await send(chatId, `N\xE3o consegui parar o turno: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }
    if (command === "/status") {
      const sessionId = state.chats[chatId];
      if (!sessionId) {
        await send(chatId, "Sem conversa ativa. Usa /new para come\xE7ar uma.");
        return;
      }
      try {
        const result = await host2.sessions.status(sessionId);
        await send(chatId, `Agente: ${config.agent ?? "padr\xE3o"}
Estado: ${result?.status ?? "desconhecido"}
Sess\xE3o: ${sessionId}`);
      } catch (error) {
        await send(chatId, `N\xE3o consegui ler o estado: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }
    if (command === "/help" || command === "/start") {
      await send(chatId, HELP_TEXT);
      return;
    }
    await send(chatId, `Comando desconhecido. Usa /help para ver os comandos.`);
  };
  const handleMessage = async (message) => {
    if (message?.chat?.type !== "private") return;
    if (typeof message.text !== "string") return;
    if (!isAllowed(message.from?.id)) return;
    const chatId = String(message.chat.id);
    const text = message.text.trim();
    if (!text) return;
    if (text.startsWith("/")) {
      const command = text.split(/\s+/, 1)[0].split("@")[0].toLowerCase();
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
    if (callbackQuery?.message?.chat?.type !== "private") return;
    if (!isAllowed(callbackQuery.from?.id)) return;
    const chatId = String(callbackQuery.message.chat.id);
    const messageId = callbackQuery.message.message_id;
    const original = typeof callbackQuery.message.text === "string" ? callbackQuery.message.text : "";
    const data = typeof callbackQuery.data === "string" ? callbackQuery.data : "";
    if (data.startsWith("p:")) {
      const [, id, action] = data.split(":");
      const pending = pendingPermissions.get(id);
      if (!pending || pending.chatId !== chatId || action !== "allow" && action !== "deny") {
        await answerCallback(callbackQuery.id, "Esta permiss\xE3o j\xE1 expirou.");
        return;
      }
      try {
        await host2.sessions.answerPermission(pending.sessionId, pending.requestId, { decision: action });
        pendingPermissions.delete(id);
        await answerCallback(callbackQuery.id, action === "allow" ? "Permitido" : "Negado");
        await editMessage(chatId, messageId, `${original}

${action === "allow" ? "\u2705 Permitido" : "\u274C Negado"}`, { inline_keyboard: [] });
        typing.start(chatId);
      } catch (error) {
        pendingPermissions.delete(id);
        await answerCallback(callbackQuery.id, "N\xE3o consegui responder.");
        await send(chatId, `N\xE3o consegui responder \xE0 permiss\xE3o: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }
    if (data.startsWith("q:")) {
      const [, id, index] = data.split(":");
      const pending = pendingChoices.get(id);
      const option = pending?.options[Number(index)];
      if (!pending || pending.chatId !== chatId || !option) {
        await answerCallback(callbackQuery.id, "Esta pergunta j\xE1 expirou.");
        return;
      }
      try {
        await host2.sessions.answerForm(pending.sessionId, pending.formId, { [pending.key]: option.value });
        pendingChoices.delete(id);
        await answerCallback(callbackQuery.id, "Respondido");
        await editMessage(chatId, messageId, `${original}

\u2705 ${option.label}`, { inline_keyboard: [] });
        typing.start(chatId);
      } catch (error) {
        pendingChoices.delete(id);
        await answerCallback(callbackQuery.id, "N\xE3o consegui responder.");
        await send(chatId, `N\xE3o consegui enviar a resposta: ${short(error instanceof Error ? error.message : String(error), 300)}`);
      }
      return;
    }
    await answerCallback(callbackQuery.id);
  };
  const handleUpdate = async (update) => {
    if (!update || typeof update !== "object") return;
    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return;
    }
    if (update.message) await handleMessage(update.message);
  };
  const handlePermissionAsked = async (chatId, event, content, sessionId) => {
    const requestId = event.permission?.requestId;
    if (!requestId || content?.type !== "permission-asked") return;
    const id = String(++pendingSequence);
    pendingPermissions.set(id, { chatId, sessionId, requestId });
    const resources = Array.isArray(content.resources) ? content.resources.slice(0, 10).join(", ") : "";
    const lines = [
      "\u{1F510} O agente pede permiss\xE3o",
      `A\xE7\xE3o: ${content.action}`,
      ...resources ? [`Recursos: ${resources}`] : [],
      ...content.message ? ["", content.message] : []
    ];
    await send(chatId, lines.join("\n"), {
      inline_keyboard: [[
        { text: "\u2705 Permitir", callback_data: `p:${id}:allow` },
        { text: "\u274C Negar", callback_data: `p:${id}:deny` }
      ]]
    });
  };
  const handleQuestionAsked = async (chatId, content, sessionId) => {
    if (content?.type !== "question-asked") return;
    const ask = content.ask;
    if (!ask) return;
    if (ask.kind === "page") {
      await send(chatId, `\u2753 ${ask.title ?? "O agente tem uma pergunta"}

Abre o OpenChamber para responder.`);
      return;
    }
    const fields = Array.isArray(ask.fields) ? ask.fields : [];
    if (fields.length !== 1) {
      await send(chatId, `\u2753 ${ask.title ?? "Pergunta"}

Este formul\xE1rio tem ${fields.length} campos \u2014 responde no OpenChamber.`);
      return;
    }
    const field = fields[0];
    const heading = [`\u2753 ${ask.title ?? "Pergunta"}`, "", field.title, ...field.description ? [field.description] : []].join("\n");
    if (Array.isArray(field.options) && field.options.length > 0) {
      const id = String(++pendingSequence);
      pendingChoices.set(id, {
        chatId,
        sessionId,
        formId: ask.id,
        key: field.key,
        options: field.options.map((option) => ({ label: String(option.label), value: option.value }))
      });
      const keyboard = field.options.map((option, index) => [{
        text: short(String(option.label), 64),
        callback_data: `q:${id}:${index}`
      }]);
      await send(chatId, heading, { inline_keyboard: keyboard });
      return;
    }
    if (field.type === "boolean") {
      const id = String(++pendingSequence);
      pendingChoices.set(id, {
        chatId,
        sessionId,
        formId: ask.id,
        key: field.key,
        options: [{ label: "Sim", value: true }, { label: "N\xE3o", value: false }]
      });
      await send(chatId, heading, {
        inline_keyboard: [[
          { text: "Sim", callback_data: `q:${id}:0` },
          { text: "N\xE3o", callback_data: `q:${id}:1` }
        ]]
      });
      return;
    }
    if (field.type === "string" || field.type === "number" || field.type === "integer") {
      pendingText.set(chatId, { sessionId, formId: ask.id, key: field.key, type: field.type });
      await send(chatId, `${heading}

Responde a esta mensagem com o valor.`);
      return;
    }
    await send(chatId, `${heading}

Este tipo de pergunta s\xF3 pode ser respondido no OpenChamber.`);
  };
  const handleSessionEvent = async (request) => {
    const event = request?.event;
    if (!event?.session?.id || event.session.parentId) return { ok: true };
    const chatId = chatForSession(event.session.id);
    if (!chatId) return { ok: true };
    const content = request.content;
    try {
      if (event.type === "turn-finished") {
        clearPendingForChat(chatId);
        const reply = content?.type === "turn-finished" ? content.reply : "";
        const text = typeof reply === "string" && reply.length > 0 ? reply : "(O agente terminou sem resposta.)";
        for (const chunk of splitMessage(text)) await send(chatId, chunk);
      } else if (event.type === "turn-failed") {
        clearPendingForChat(chatId);
        const details = content?.type === "turn-failed" ? content.error : null;
        const reason = details?.message || details?.type || "erro desconhecido";
        await send(chatId, `\u274C O turno falhou: ${short(reason, 1e3)}`);
      } else if (event.type === "permission-asked") {
        await handlePermissionAsked(chatId, event, content, event.session.id);
      } else if (event.type === "question-asked") {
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
    dispose: () => typing.stopAll()
  };
}

// service/src/poller.js
var abortableSleep = (ms, signal) => new Promise((resolve) => {
  if (signal.aborted) {
    resolve();
    return;
  }
  const timer = setTimeout(() => {
    signal.removeEventListener("abort", onAbort);
    resolve();
  }, ms);
  const onAbort = () => {
    clearTimeout(timer);
    resolve();
  };
  signal.addEventListener("abort", onAbort, { once: true });
});
async function runPoller({
  telegram,
  bridge,
  signal,
  logger = console,
  onUnauthorized,
  pollTimeout = 25,
  idleDelayMs = 100,
  baseBackoffMs = 500,
  maxBackoffMs = 15e3,
  sleep = abortableSleep
}) {
  let backoff = baseBackoffMs;
  const handleFailure = async (error, label) => {
    if (signal.aborted || error?.name === "AbortError") return "stop";
    if (error?.code === 401) {
      try {
        onUnauthorized?.();
      } catch (callbackError) {
        logger.error(`[telegram] ${callbackError instanceof Error ? callbackError.message : String(callbackError)}`);
      }
      return "stop";
    }
    const description = error?.description ?? error?.message ?? "erro desconhecido";
    logger.warn(`[telegram] ${label}: ${description}`);
    const delay = error?.retryAfter ? error.retryAfter * 1e3 : backoff;
    backoff = Math.min(backoff * 2, maxBackoffMs);
    await sleep(delay, signal);
    return "continue";
  };
  while (!signal.aborted) {
    try {
      await telegram.getMe(signal);
      break;
    } catch (error) {
      if (await handleFailure(error, "getMe falhou") === "stop") return;
    }
  }
  while (!signal.aborted) {
    let updates;
    try {
      updates = await telegram.getUpdates({ offset: bridge.getState().offset, timeout: pollTimeout, signal });
      backoff = baseBackoffMs;
    } catch (error) {
      if (await handleFailure(error, "polling falhou") === "stop") return;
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

// service/src/telegram.js
var TelegramError = class extends Error {
  constructor(message, { code = 0, description = message, retryAfter = null } = {}) {
    super(message);
    this.name = "TelegramError";
    this.code = code;
    this.description = description;
    this.retryAfter = retryAfter;
  }
};
function createTelegram({ token, baseUrl = "https://api.telegram.org", fetchImpl = fetch }) {
  const root = baseUrl.replace(/\/+$/, "");
  const call = async (method, params, signal) => {
    let response;
    try {
      response = await fetchImpl(`${root}/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(params),
        ...signal ? { signal } : {}
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw new TelegramError("Falha de rede ao contactar a Telegram Bot API.", { code: 0, description: "network" });
    }
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.ok !== true) {
      const code = Number(body?.error_code ?? response.status) || 0;
      const description = typeof body?.description === "string" ? body.description : `Telegram respondeu HTTP ${response.status}.`;
      throw new TelegramError(`Telegram API (${method}): ${description}`, {
        code,
        description,
        retryAfter: Number(body?.parameters?.retry_after) || null
      });
    }
    return body.result;
  };
  return {
    getMe: (signal) => call("getMe", {}, signal),
    getUpdates: ({ offset, timeout, signal }) => call("getUpdates", {
      offset,
      timeout,
      allowed_updates: ["message", "callback_query"]
    }, signal),
    sendMessage: (chatId, text, replyMarkup) => call("sendMessage", {
      chat_id: chatId,
      text,
      ...replyMarkup ? { reply_markup: replyMarkup } : {}
    }),
    sendChatAction: (chatId, action = "typing") => call("sendChatAction", {
      chat_id: chatId,
      action
    }),
    answerCallbackQuery: (callbackQueryId, text) => call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...text ? { text } : {}
    }),
    editMessageText: (chatId, messageId, text, replyMarkup) => call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      ...replyMarkup ? { reply_markup: replyMarkup } : {}
    })
  };
}

// service/src/bot-manager.js
var bridgeSettings = (bot, typingIndicator) => ({
  "allowed-users": bot.allowedUsers,
  agent: bot.agent ?? "",
  "typing-indicator": typingIndicator ? "true" : "false"
});
function createBotManager({
  host: host2,
  dataDir: dataDir2,
  logger = console,
  baseUrl = "https://api.telegram.org",
  fetchImpl = fetch,
  typingIntervalMs = 4e3,
  telegramFactory,
  runPollerImpl = runPoller,
  listAgents = listAvailableAgents,
  onNoteChange
}) {
  const configStore = createConfigStore(path4.join(dataDir2, "config.json"));
  const botsDir = path4.join(dataDir2, "bots");
  const makeTelegram = telegramFactory ?? ((token) => createTelegram({ token, baseUrl, fetchImpl }));
  let config = emptyConfig();
  let started = false;
  let note;
  const runtimes = /* @__PURE__ */ new Map();
  const statuses = /* @__PURE__ */ new Map();
  const getPublicConfig = () => publicConfig(config, statuses);
  const computeNote = () => {
    if (config.bots.length === 0) return "Add a Telegram bot in the extension panel.";
    const rejected = config.bots.filter((bot) => statuses.get(bot.id) === "invalid-token").map((bot) => `"${bot.name}"`);
    if (rejected.length > 0) return `Telegram rejected the token for ${rejected.join(", ")}. Update it in the extension panel.`;
    const failed = config.bots.filter((bot) => statuses.get(bot.id) === "error").map((bot) => `"${bot.name}"`);
    if (failed.length > 0) return `The bot ${failed.join(", ")} stopped unexpectedly. Check the OpenChamber logs.`;
    return null;
  };
  const syncNote = (force = false) => {
    const next = computeNote();
    if (!force && next === note) return;
    note = next;
    try {
      const result = onNoteChange?.(next);
      if (result && typeof result.catch === "function") {
        result.catch((error) => logger.warn(`[telegram] n\xE3o consegui actualizar a nota: ${error instanceof Error ? error.message : String(error)}`));
      }
    } catch (error) {
      logger.warn(`[telegram] n\xE3o consegui actualizar a nota: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const startRuntime = async (bot) => {
    const stateStore = createStateStore(path4.join(botsDir, bot.id, "state.json"));
    const telegram = makeTelegram(bot.token);
    const bridge = createBridge({ host: host2, telegram, store: stateStore, logger, typingIntervalMs });
    await bridge.init();
    bridge.applySettings(bridgeSettings(bot, config.typingIndicator));
    const runtime = { id: bot.id, bot, bridge, telegram, controller: new AbortController(), task: null, status: "running" };
    runtimes.set(bot.id, runtime);
    statuses.set(bot.id, "running");
    runtime.task = Promise.resolve().then(() => runPollerImpl({
      telegram,
      bridge,
      signal: runtime.controller.signal,
      logger,
      onUnauthorized: () => {
        if (runtime.status !== "running") return;
        runtime.status = "invalid-token";
        statuses.set(bot.id, "invalid-token");
        bridge.dispose();
        syncNote();
      }
    })).catch((error) => {
      if (runtime.status !== "running") return;
      runtime.status = "error";
      statuses.set(bot.id, "error");
      logger.error(`[telegram] bot "${bot.name}" parou: ${error instanceof Error ? error.message : String(error)}`);
      syncNote();
    }).finally(() => {
      if (runtime.status !== "running") return;
      runtime.status = "error";
      statuses.set(bot.id, "error");
      logger.error(`[telegram] bot "${bot.name}" terminou inesperadamente.`);
      syncNote();
    });
    return runtime;
  };
  const stopRuntime = async (id) => {
    const runtime = runtimes.get(id);
    if (!runtime) return;
    runtimes.delete(id);
    runtime.status = "stopped";
    statuses.set(id, "stopped");
    runtime.controller.abort();
    runtime.bridge.dispose();
    try {
      await runtime.task;
    } catch {
    }
  };
  const start = async () => {
    if (started) return;
    started = true;
    config = await configStore.load();
    for (const bot of config.bots) {
      statuses.set(bot.id, "starting");
      try {
        await startRuntime(bot);
      } catch (error) {
        statuses.set(bot.id, "error");
        logger.error(`[telegram] n\xE3o consegui iniciar o bot "${bot.name}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    syncNote(true);
  };
  const addBot = async (input) => {
    if (config.bots.length >= MAX_BOTS) throw new ConfigError(`At most ${MAX_BOTS} bots are supported.`);
    const bot = createBot(input, { existingIds: config.bots.map((entry) => entry.id) });
    const next = { ...config, bots: [...config.bots, bot] };
    await configStore.save(next);
    config = next;
    statuses.set(bot.id, "starting");
    try {
      await startRuntime(bot);
    } catch (error) {
      statuses.set(bot.id, "error");
      logger.error(`[telegram] n\xE3o consegui iniciar o bot "${bot.name}": ${error instanceof Error ? error.message : String(error)}`);
    }
    syncNote();
    return getPublicConfig();
  };
  const updateBot = async (id, patch = {}) => {
    const index = config.bots.findIndex((bot) => bot.id === id);
    if (index < 0) throw new ConfigError("Bot not found.", 404);
    const existing = config.bots[index];
    const updated = applyBotUpdate(existing, patch);
    const next = { ...config, bots: config.bots.map((bot, position) => position === index ? updated : bot) };
    await configStore.save(next);
    config = next;
    const hasNewToken = typeof patch?.token === "string" && patch.token.trim().length > 0;
    if (hasNewToken) {
      await stopRuntime(id);
      statuses.set(id, "starting");
      try {
        await startRuntime(updated);
      } catch (error) {
        statuses.set(id, "error");
        logger.error(`[telegram] n\xE3o consegui reiniciar o bot "${updated.name}": ${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      const runtime = runtimes.get(id);
      if (runtime) {
        runtime.bot = updated;
        runtime.bridge.applySettings(bridgeSettings(updated, config.typingIndicator));
      }
    }
    syncNote();
    return getPublicConfig();
  };
  const removeBot = async (id) => {
    const existing = config.bots.find((bot) => bot.id === id);
    if (!existing) throw new ConfigError("Bot not found.", 404);
    const next = { ...config, bots: config.bots.filter((bot) => bot.id !== id) };
    await configStore.save(next);
    config = next;
    await stopRuntime(id);
    statuses.delete(id);
    await rm3(path4.join(botsDir, id), { recursive: true, force: true }).catch((error) => {
      logger.warn(`[telegram] n\xE3o consegui apagar o estado do bot "${existing.name}": ${error instanceof Error ? error.message : String(error)}`);
    });
    syncNote();
    return getPublicConfig();
  };
  const setTypingIndicator = async (value) => {
    if (typeof value !== "boolean") throw new ConfigError("typingIndicator must be true or false.");
    const next = { ...config, typingIndicator: value };
    await configStore.save(next);
    config = next;
    for (const runtime of runtimes.values()) {
      runtime.bridge.applySettings(bridgeSettings(runtime.bot, config.typingIndicator));
    }
    return getPublicConfig();
  };
  const handleSessionEvent = async (request) => {
    for (const runtime of [...runtimes.values()]) {
      try {
        const result = await runtime.bridge.handleSessionEvent(request);
        if (result && result.ok === false) return result;
      } catch (error) {
        logger.error(`[telegram] falha ao entregar evento ao bot "${runtime.bot.name}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { ok: true };
  };
  const stopAll = async () => {
    for (const id of [...runtimes.keys()]) await stopRuntime(id);
  };
  return {
    start,
    getPublicConfig,
    getNote: () => note,
    addBot,
    updateBot,
    removeBot,
    setTypingIndicator,
    handleSessionEvent,
    getAvailableAgents: () => listAgents(),
    stopAll
  };
}

// service/src/server.js
import http from "node:http";
var BODY_MAX = 1e6;
var json = (res, status, body) => {
  if (res.writableEnded) return;
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};
var readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > BODY_MAX) {
      reject(Object.assign(new Error("body too large"), { tooLarge: true }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  req.on("error", reject);
});
var parseJsonObject = (text) => {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};
function createServiceServer({ manager: manager2, token, parseSessionEvent, logger = console }) {
  const fail = (res, error) => {
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status >= 500) {
      logger.error(`[telegram] erro no servi\xE7o: ${error instanceof Error ? error.message : String(error)}`);
      json(res, 500, { error: "Internal error." });
      return;
    }
    json(res, status, { error: error instanceof Error ? error.message : "Invalid request." });
  };
  return http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const method = req.method ?? "GET";
    if (url.pathname === "/health" && method === "GET") {
      json(res, 200, { ok: true });
      return;
    }
    if (url.pathname === "/session-events" && method === "POST") {
      let body;
      try {
        body = await readBody(req);
      } catch (error) {
        json(res, error?.tooLarge ? 413 : 500, { ok: false, error: "could not read the request" });
        return;
      }
      const request = parseSessionEvent(body);
      if (!request) {
        json(res, 400, { ok: false, error: "not a session event this service understands" });
        return;
      }
      try {
        const result = await manager2.handleSessionEvent(request);
        json(res, 200, result ?? { ok: true });
      } catch (error) {
        logger.error(`[telegram] falha ao tratar evento: ${error instanceof Error ? error.message : String(error)}`);
        json(res, 200, { ok: false, error: "could not handle the session event" });
      }
      return;
    }
    if (url.pathname === "/config" && method === "GET") {
      json(res, 200, manager2.getPublicConfig());
      return;
    }
    if (url.pathname === "/agents" && method === "GET") {
      try {
        json(res, 200, await manager2.getAvailableAgents());
      } catch (error) {
        fail(res, error);
      }
      return;
    }
    if (url.pathname === "/config" && method === "PATCH") {
      try {
        const body = parseJsonObject(await readBody(req));
        if (!body) {
          json(res, 400, { error: "Invalid JSON body." });
          return;
        }
        json(res, 200, await manager2.setTypingIndicator(body.typingIndicator));
      } catch (error) {
        fail(res, error);
      }
      return;
    }
    if (url.pathname === "/bots" && method === "POST") {
      try {
        const body = parseJsonObject(await readBody(req));
        if (!body) {
          json(res, 400, { error: "Invalid JSON body." });
          return;
        }
        json(res, 200, await manager2.addBot(body));
      } catch (error) {
        fail(res, error);
      }
      return;
    }
    const botRoute = /^\/bots\/([^/]+)$/.exec(url.pathname);
    if (botRoute && (method === "PUT" || method === "PATCH")) {
      try {
        const body = parseJsonObject(await readBody(req));
        if (!body) {
          json(res, 400, { error: "Invalid JSON body." });
          return;
        }
        json(res, 200, await manager2.updateBot(decodeURIComponent(botRoute[1]), body));
      } catch (error) {
        fail(res, error);
      }
      return;
    }
    if (botRoute && method === "DELETE") {
      try {
        json(res, 200, await manager2.removeBot(decodeURIComponent(botRoute[1])));
      } catch (error) {
        fail(res, error);
      }
      return;
    }
    json(res, 404, { error: "not-found" });
  });
}

// service/src/main.js
var port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
var serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
if (!port || !serviceToken) {
  console.error("[telegram] OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required");
  process.exit(1);
}
var dataDir = process.env[OPENCHAMBER_SERVICE_DATA_DIR] || path5.join(os2.tmpdir(), "openchamber-telegram");
var telegramApiBase = process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
var host = createServiceHost({ env: process.env });
var manager = createBotManager({
  host,
  dataDir,
  logger: console,
  baseUrl: telegramApiBase,
  onNoteChange: async (note) => {
    await host.needsConfiguration(note);
  }
});
var stopping = false;
var server = null;
var shutdown = async () => {
  if (stopping) return;
  stopping = true;
  try {
    await manager.stopAll();
  } catch (error) {
    console.error(`[telegram] falha ao parar os bots: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  process.exit(0);
};
server = createServiceServer({
  manager,
  token: serviceToken,
  parseSessionEvent: readSessionEventRequest,
  logger: console
});
try {
  await manager.start();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
} catch (error) {
  console.error(`[telegram] n\xE3o consegui iniciar o servi\xE7o: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
