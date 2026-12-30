# OpenChamber Telegram

An OpenChamber extension that bridges Telegram private chats to OpenCode agents through OpenChamber **Chats**.

Send a message or a link to a Telegram bot and it reaches the agent configured for that bot. The agent's replies come back to the same Telegram chat. Each Telegram chat keeps its own conversation, and `/new` starts a fresh one. No OpenChamber project is needed.

You can run **several bots at once**, each with its own bot token, allowed users and agent. Every bot keeps its own Telegram polling loop, chat-to-session mappings and OpenChamber Chats, so two bots can even talk to the same Telegram user without sharing conversations.

The extension only carries messages, replies and agent requests between Telegram and OpenChamber. It does not care what the agent does with links or files, so workflows such as extracting a recipe from a video link are configured on the agent side.

## Features

- **Multiple Telegram bots**, added and removed from the extension's own panel, each with its own name, token, allowed users and agent.
- **Collapsible bot cards** in the panel: click a bot's header to expand or collapse its setup.
- **Agent dropdown** listing the visible primary agents available in OpenCode (built-in `build` and `plan`, plus custom agents from the OpenCode config and Markdown agent files), with a default-agent option.
- Detailed **How to connect** instructions on the extension page in **Settings → Extensions**, placed after the details section.
- Telegram **long polling** (`getUpdates`) per bot, so no public webhook, domain or open port is needed.
- Private chats only, restricted to numeric Telegram user IDs in each bot's **Allowed users**.
- One persistent OpenChamber Chat session per bot and Telegram chat, created with that bot's configured agent.
- `/new`, `/stop`, `/status` and `/help` commands.
- Agent final replies delivered back to Telegram, split at 4096 characters.
- **Typing indicator** in Telegram (`sendChatAction: typing`) while the agent works on a reply, refreshed every 4 seconds and stopped when the reply or a permission/question request arrives. It can be turned off globally in the panel.
- Failed turns reported to the chat.
- Permission requests forwarded with **Allow / Deny** buttons.
- Single-field agent questions forwarded and answered from Telegram:
  - text, number and integer fields by replying with a message;
  - boolean fields and option lists with inline buttons.
- Multi-field forms and agent pages are reported to the chat and answered in OpenChamber.
- Changes in the panel apply immediately; changing a bot's token restarts only that bot's polling.
- Only each bot's Telegram update offset and chat-to-session mapping are stored. Message content is never written to disk or logged.

## Requirements

- OpenChamber `2.7.1` or newer.
- One or more Telegram bot tokens from [@BotFather](https://t.me/BotFather).
- Your numeric Telegram user ID, for example from [@userinfobot](https://t.me/userinfobot).

## Install

### From Git

In **Settings → Extensions**, choose **Folder, ZIP, or URL** and enter:

```text
https://github.com/BuiltByLou/OpenChamber-Telegram-Integration.git
```

The compiled service (`service/main.js`) and panel (`panel/main.js`) are committed, so OpenChamber can install the repository directly without a build step.

### From a local folder

Enter the absolute path of this repository (the folder containing `package.json`, `panel/` and `service/main.js`) in the same field and choose **Add**.

### Allow and configure

1. Allow the permissions shown in the dialog:
   - run a local service;
   - start sessions and send messages on its own;
   - read what the agent says in the background;
   - answer permission and question requests.
2. The extension page in **Settings → Extensions** shows a **How to connect** section after **Details** with the same steps. Open the **Telegram** icon on the right-hand OpenChamber panel rail; the panel is the configuration screen.
3. Choose **Add bot** and fill in:
   - **Name** — a label to tell your bots apart, for example `Recipes`.
   - **Bot token** — the token from @BotFather.
   - **Allowed users** — numeric Telegram user IDs allowed to talk to this bot, separated by commas (for example `123456789, 987654321`). An empty or invalid list is rejected.
   - **Agent** — pick an agent from the dropdown. **Default agent** uses the OpenCode default; the other entries are the available visible primary agents.
4. Repeat **Add bot** for each additional bot. Each bot starts polling Telegram immediately.
5. Send a private message or link to the bot on Telegram.

Each bot card is a toggle box: its header shows the name and status, and clicking it expands or collapses the setup fields. A newly added bot opens expanded; existing bots start collapsed. Inside an expanded card, **Save** applies changes and **Remove** asks for confirmation, stops that bot, and deletes its saved chat mappings; the OpenChamber Chats themselves stay under **Chats**. Editing the name, allowed users or agent applies live. Entering a new token and saving restarts that bot's polling with the new token; leaving the token blank keeps the saved one.

The **Typing indicator** switch at the top of the panel applies to every bot immediately. Turning it off stops active indicators and sends no `sendChatAction` calls.

### Upgrading from 1.0.1

Configuration moved from the fixed **Settings → Extensions** fields into the extension panel in 1.0.2. Options saved by 1.0.1 are not read anymore and their fields are no longer shown: open the Telegram panel and add your bot again with its name, token, allowed users and agent. Chat mappings from 1.0.1 are not migrated.

## Panel fields

| Field | Description |
| --- | --- |
| **Name** | Label for the bot, 1 to 64 characters. |
| **Bot token** | Token from @BotFather. Required when adding a bot; leave blank while editing to keep the saved token. Never shown again by the panel or the service's public API. |
| **Allowed users** | Numeric Telegram user IDs, separated by commas or spaces. `telegram:` and `tg:` prefixes are accepted and normalized. Invalid entries are rejected. |
| **Agent** | Dropdown of available visible primary agents for new conversations, plus **Default agent** (empty value, uses the OpenCode default). The list includes built-in `build` and `plan` and custom primary agents from OpenCode configuration; hidden, disabled and subagent-only agents are left out. Long agent descriptions are shortened in the dropdown so agent names stay visible. A bot whose saved agent is not in the current list still shows it as “(current)” so saving other fields does not lose it. |
| **Typing indicator** | Global switch for all bots; on by default. |

Each bot card shows a status badge: **Running**, **Token rejected**, **Error**, **Starting** or **Stopped**. If a bot's token is rejected, the extension card in **Settings → Extensions** also shows a configuration note naming the bot.

## Commands

| Command | Action |
| --- | --- |
| `/new` | Forget the current session for this Telegram chat; the next message creates another OpenChamber Chat |
| `/stop` | Stop the running turn, if any |
| `/status` | Show the configured agent, session state and session ID |
| `/help` or `/start` | Show the command list |

Unknown commands get a short reply and are not sent to the agent.

## How it works

```text
Telegram user
    │
    ▼
Telegram Bot API ◄── long polling ──┐  (one poller per bot)
                                    │
                         Local extension service
                         (service/main.js)
                          │              │
             host API     │              │  POST /session-events
             (sessions,   │              │  (turn-finished, turn-failed,
              permissions,│              │   permission-asked, question-asked)
              questions)  ▼              │
                    OpenChamber host ────┘
                          │
                          ▼
             OpenCode sessions in Chats (one per bot + chat)
```

The extension is one OpenChamber package with a rail panel, a loopback service and no fixed settings fields:

- `package.json` declares the extension identity, `panel.entry` (the configuration screen), `service.keepRunning`, `sessionControl` (with answers) and the `sessionEvents` subscription.
- OpenChamber starts the bundled `service/main.js` on loopback and passes it a service token, a callback URL and a private data folder. The service authenticates every host call and every incoming request.
- The panel talks to the service through OpenChamber's `serviceRequest` proxy. It reads a public configuration (tokens are never returned) and adds, updates or removes bots through `GET /config`, `PATCH /config`, `POST /bots`, `PUT /bots/:id` and `DELETE /bots/:id`.
- The Agent dropdown is filled from `GET /agents`. The service reads OpenCode's configuration (`opencode.json` / `opencode.jsonc` under the OpenCode config directory and Markdown files under `agents/`), keeps built-in `build` and `plan`, applies `hidden`, `disabled` and `mode` rules, and returns only primary-capable visible agents plus the configured `default_agent`. A bot whose saved agent is no longer listed still keeps that value as “(current)”.
- Bot cards are toggle boxes; the open/closed state is kept while the panel is open, while status badges refresh every 5 seconds. The **How to connect** section on the extension page is rendered by OpenChamber from a settings section because that is the only place it can appear between **Details** and the following sections.
- The service stores bots in `config.json` in its data folder (file mode `0600`). Each bot gets its own state file at `bots/<id>/state.json` with its Telegram update offset and chat-to-session mapping.
- Every bot runs its own `getUpdates` long-poll loop. Incoming private messages are checked against that bot's **Allowed users**; everyone else and all group messages are ignored.
- The first accepted message in a Telegram chat calls `sessions.start` with `projectId: "openchamber:chats"` and that bot's agent. OpenChamber creates a Chat session and sends the message to the agent. Later messages use `sessions.send` on the same session. If you delete that conversation in OpenChamber, the next Telegram message detects the missing session (`SESSION_FAILED`/404, `NOT_FOUND` or `NO_SESSION`), drops the old mapping and automatically creates a new Chat session instead of replying with an error.
- `/new` removes the mapping for that chat on that bot; the old conversation remains in OpenChamber under **Chats**. Removing a bot deletes its mapping state file; its old Chats remain.
- While the agent works, the service sends Telegram's `sendChatAction` (`typing`) for that bot and chat, refreshing it every 4 seconds (Telegram shows it for about 5 seconds at a time). The indicator starts when a message, command answer or button press is sent to the host and stops as soon as an outbound Telegram message is sent or a session event delivers the reply, a failure, a permission request or a question. With **Typing indicator** off, no `sendChatAction` call is made.
- OpenChamber posts session events to the service's loopback `/session-events` endpoint. The service tries each bot's session mapping and the bot that owns the session handles it:
  - `turn-finished` sends the final reply to the mapped Telegram chat.
  - `turn-failed` sends a short failure message.
  - `permission-asked` sends **Allow / Deny** buttons; pressing one answers the request through the host API.
  - `question-asked` sends inline option buttons or waits for the next message to answer a single-field form.
- Replies for sessions not created from Telegram (for example other Chats or project sessions) are ignored.
- Adding, editing or removing a bot stops or starts only that bot's poller. Editing a token starts a new poller with the new token; changing the typing switch updates every bot.

### Reliability notes

- Telegram updates are confirmed after they are handled and the offset is saved. If the service crashes between handling a message and saving the offset, that update may be handled again (at-least-once delivery).
- Permission and question buttons live in the service's memory. After a service restart or a bot restart, pressing an old button reports that it has expired; the request can still be answered in OpenChamber.
- A pending single-field question is cleared when the turn finishes or fails, or when `/new` or `/stop` is used. If the question was already answered or its session was deleted in OpenChamber, the next Telegram message is sent as a normal prompt (and starts a new Chat if the session is gone).
- If Telegram rejects a bot's token, that bot stops and shows **Token rejected**; other bots keep running. Save a new token for that bot to restart it.

## Security and privacy

- Bot tokens are stored only in `config.json` inside the extension's private data folder on the OpenChamber server, with file mode `0600` where the platform supports it. They are not stored in OpenChamber's plugin-secret vault, because the dynamic bot list lives in the extension service. The panel and the service's public endpoints never return saved tokens; a token is only sent from the panel to the service when you enter a new one.
- The service talks only to the Telegram Bot API and the OpenChamber host callback; its own HTTP server listens on `127.0.0.1` only and requires a bearer token. The panel reaches it only through OpenChamber's authenticated proxy.
- Unauthorized Telegram users and group chats are ignored without a reply.
- Only Telegram offsets and chat-to-session maps are persisted per bot. Message text and agent replies are not written to disk or logged. Error logs contain Telegram/OpenChamber error descriptions, not tokens or message content.
- The extension never executes downloaded media, links or transcripts. It passes text to the agent unchanged.

## Scope and limits

- Text messages only. Photos, files, voice notes, stickers and edited messages are ignored.
- Private chats only; groups and channels are ignored.
- One active session per bot and Telegram chat; a second message goes to the same session.
- At most 20 bots are supported.
- A link is passed to the agent as ordinary text. Recipe extraction, transcripts, saving recipes and other workflows are not part of this extension.
- Agent and project configuration is done in OpenChamber/OpenCode; each bot only selects the agent ID for its new Chat sessions. The Agent dropdown reads OpenCode config files, so agents registered only dynamically by plugins do not appear; a saved agent that is not listed is kept as “(current)”.
- Upgrading from 1.0.1 requires adding your bot again in the panel; old fixed settings and chat mappings are not migrated.

## Repository layout

```text
package.json            OpenChamber manifest, scripts and dev dependencies
README.md               this document
shared/
  bot-validation.js     bot field validation shared by the panel and the service
panel/
  index.html            panel document and layout styles
  src/main.js           panel source (SDK + UI kit)
  main.js               bundled panel (IIFE) that OpenChamber loads (committed)
service/
  main.js               bundled service that OpenChamber runs (committed)
  src/
    main.js             env, host client, server and manager startup, shutdown
    bot-manager.js      per-bot runtimes, pollers, config updates, session-event routing
    bots.js             bot config validation, config store (0600) and public config
    agents.js           available OpenCode agents discovery for the Agent dropdown
    bridge.js           Telegram update and session-event handling, pending prompts
    config.js           runtime settings parsing for a bot
    poller.js           long-polling loop, backoff and unauthorized handling
    server.js           loopback HTTP server (/health, /session-events, /config, /bots)
    state.js            atomic per-bot JSON state store
    telegram.js         Telegram Bot API client
    typing.js           repeated "typing…" chat action while the agent works
    format.js           message splitting for Telegram limits
scripts/check-guest.mjs local package/manifest check used by npm run check
tests/                  Node test suite (unit + integration + multi-bot manager tests)
```

`service/main.js` is generated from `service/src/main.js`, and `panel/main.js` from `panel/src/main.js`. Both are tracked on purpose because OpenChamber installs the folder or git repository as-is and does not compile or bundle scripts at install time.

## Development

```bash
npm install
npm test          # unit tests + manager tests + end-to-end test with fake Telegram and fake OpenChamber host
npm run build     # bundles the service and the panel
npm run check     # validates the manifest, the bundled service and the panel files
```

After changing anything under `service/src/`, `panel/src/` or `shared/`, run `npm run build` before committing so `service/main.js` and `panel/main.js` match the source.

`TELEGRAM_API_BASE` can point the service at another Bot API base; it is used by the integration test and can be used with a self-hosted Bot API server. It defaults to `https://api.telegram.org`.

## License

No license has been chosen for this repository yet.
