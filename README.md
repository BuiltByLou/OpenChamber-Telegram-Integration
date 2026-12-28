# OpenChamber Telegram

An OpenChamber extension that bridges Telegram private chats to OpenCode agents through OpenChamber **Chats**.

Send a message or a link to your Telegram bot and it reaches the agent you configured. The agent's replies come back to the same Telegram chat. Each Telegram chat keeps its own conversation, and `/new` starts a fresh one. No OpenChamber project is needed.

The extension only carries messages, replies and agent requests between Telegram and OpenChamber. It does not care what the agent does with links or files, so workflows such as extracting a recipe from a video link are configured on the agent side.

## Features

- Telegram **long polling** (`getUpdates`), so no public webhook, domain or open port is needed.
- Private chats only, restricted to numeric Telegram user IDs in **Allowed users**.
- One persistent OpenChamber Chat session per Telegram chat, created with the configured agent.
- `/new`, `/stop`, `/status` and `/help` commands.
- Agent final replies delivered back to Telegram, split at 4096 characters.
- **Typing indicator** in Telegram (`sendChatAction: typing`) while the agent works on a reply, refreshed every 4 seconds and stopped when the reply or a permission/question request arrives. It can be turned off in the options.
- Failed turns reported to the chat.
- Permission requests forwarded with **Allow / Deny** buttons.
- Single-field agent questions forwarded and answered from Telegram:
  - text, number and integer fields by replying with a message;
  - boolean fields and option lists with inline buttons.
- Multi-field forms and agent pages are reported to the chat and answered in OpenChamber.
- Settings changes apply without restarting OpenChamber (checked every 5 seconds). Changing the bot token restarts polling.
- Only the Telegram update offset and chat-to-session mapping are stored. Message content is never written to disk or logged.

## Requirements

- OpenChamber `2.7.1` or newer.
- A Telegram bot token from [@BotFather](https://t.me/BotFather).
- Your numeric Telegram user ID, for example from [@userinfobot](https://t.me/userinfobot).

## Install

### From Git

In **Settings → Extensions**, choose **Folder, ZIP, or URL** and enter:

```text
https://github.com/BuiltByLou/OpenChamber-Telegram-Integration.git
```

The compiled service (`service/main.js`) is committed, so OpenChamber can install the repository directly without a build step.

### From a local folder

Enter the absolute path of this repository (the folder containing `package.json` and `service/main.js`) in the same field and choose **Add**.

### Allow and configure

1. Allow the permissions shown in the dialog:
   - run a local service;
   - start sessions and send messages on its own;
   - read what the agent says in the background;
   - answer permission and question requests.
2. Open the **Telegram** extension screen under **Settings → Extensions** and fill in the options below.
3. Send a private message or link to your bot on Telegram.

## Options

| Option | Description |
| --- | --- |
| **Bot token** | Token from @BotFather. Stored as a secret by OpenChamber and read only by the extension's local service. |
| **Allowed users** | Numeric Telegram user IDs allowed to talk to the bot, separated by commas (for example `123456789, 987654321`). An empty or invalid list blocks every user and shows a configuration note on the extension card. |
| **Agent** | OpenCode agent ID used when a new conversation is created (for example `dev`). Leave empty to use the OpenCode default agent. |
| **Typing indicator** | On by default. Shows “typing…” in Telegram while the agent is working on a reply. Turn it off to send no `sendChatAction` requests. |

If the token is missing or Telegram rejects it, the service does not poll and the extension card shows what needs fixing. Correcting the options is enough; no restart is required. Turning the typing indicator off takes effect immediately and stops an active indicator.

## Commands

| Command | Action |
| --- | --- |
| `/new` | Forget the current session for this chat; the next message creates another OpenChamber Chat |
| `/stop` | Stop the running turn, if any |
| `/status` | Show the configured agent, session state and session ID |
| `/help` or `/start` | Show the command list |

Unknown commands get a short reply and are not sent to the agent.

## How it works

```text
Telegram user
    │
    ▼
Telegram Bot API ◄── long polling ──┐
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
                 OpenCode session in Chats
```

The extension is a single OpenChamber package with an always-on local service and no UI panel:

- `package.json` declares the extension identity, the options shown in **Settings → Extensions**, `service.keepRunning`, `sessionControl` (with answers) and the `sessionEvents` subscription.
- OpenChamber starts the bundled `service/main.js` on loopback and passes it a service token, a callback URL and a private data folder. The service authenticates every host call and every incoming request.
- The service polls Telegram with `getUpdates`. Incoming private messages are checked against **Allowed users**; everyone else and all group messages are ignored.
- The first accepted message in a Telegram chat calls `sessions.start` with `projectId: "openchamber:chats"` and the configured agent. OpenChamber creates a Chat session and sends the message to the agent. Later messages use `sessions.send` on the same session. If the session no longer exists, the mapping is dropped and a new Chat session is created.
- While the agent works, the service sends Telegram's `sendChatAction` (`typing`) for that chat, refreshing it every 4 seconds (Telegram shows it for about 5 seconds at a time). The indicator starts when a message, command answer or button press is sent to the host and stops as soon as an outbound Telegram message is sent or a session event delivers the reply, a failure, a permission request or a question. With **Typing indicator** off, no `sendChatAction` call is made.
- The chat-to-session mapping and the Telegram update offset live in `state.json` in the extension's data folder. `/new` removes the mapping for that chat only; the old conversation remains in OpenChamber under **Chats**.
- OpenChamber posts session events to the service's loopback `/session-events` endpoint:
  - `turn-finished` sends the final reply to the mapped Telegram chat.
  - `turn-failed` sends a short failure message.
  - `permission-asked` sends **Allow / Deny** buttons; pressing one answers the request through the host API.
  - `question-asked` sends inline option buttons or waits for the next message to answer a single-field form.
- Replies for sessions not created from Telegram (for example other Chats or project sessions) are ignored.
- Config is reread from the host every 5 seconds. The allowed-user list and agent apply immediately; a token change aborts the old poll and starts a new one.

### Reliability notes

- Telegram updates are confirmed after they are handled and the offset is saved. If the service crashes between handling a message and saving the offset, that update may be handled again (at-least-once delivery).
- Permission and question buttons live in the service's memory. After a service restart, pressing an old button reports that it has expired; the request can still be answered in OpenChamber.
- A pending single-field question is cleared when the turn finishes or fails, or when `/new` or `/stop` is used. If the question was already answered in OpenChamber, the next Telegram message is sent as a normal prompt.

## Security and privacy

- The bot token is stored in OpenChamber's protected plugin-secret storage, never in a config file. Only the local service receives it at runtime.
- The service talks only to the Telegram Bot API and the OpenChamber host callback; its own HTTP server listens on `127.0.0.1` only and requires a bearer token.
- Unauthorized Telegram users and group chats are ignored without a reply.
- Only the Telegram offset and the chat-to-session map are persisted. Message text and agent replies are not written to disk or logged. Errors logged to stderr contain Telegram/OpenChamber error descriptions, not tokens or message content.
- The extension never executes downloaded media, links or transcripts. It passes text to the agent unchanged.

## Scope and limits

- Text messages only. Photos, files, voice notes, stickers and edited messages are ignored.
- Private chats only; groups and channels are ignored.
- One active session per Telegram chat; a second message goes to the same session.
- A link is passed to the agent as ordinary text. Recipe extraction, transcripts, saving recipes and other workflows are not part of this extension.
- Agent and project configuration is done in OpenChamber/OpenCode; the extension only selects the agent ID for new Chat sessions.

## Repository layout

```text
package.json            OpenChamber manifest, scripts and dev dependencies
README.md               this document
scripts/check-guest.mjs local package/manifest check used by npm run check
service/main.js         bundled service that OpenChamber runs (committed)
service/src/            service source:
  main.js               env, host client, settings loop, poller lifecycle, shutdown
  bridge.js             Telegram update and session-event handling, pending prompts
  config.js             option parsing and validation
  poller.js             long-polling loop, backoff and unauthorized handling
  server.js             loopback HTTP server (/health, /session-events)
  state.js              atomic JSON state store
  telegram.js           Telegram Bot API client
  typing.js             repeated "typing…" chat action while the agent works
  format.js             message splitting for Telegram limits
tests/                  Node test suite, including a fake Telegram + fake host end-to-end test
```

`service/main.js` is generated from `service/src/main.js`. It is tracked on purpose because OpenChamber installs the folder or git repository as-is and does not compile TypeScript or bundle scripts at install time.

## Development

```bash
npm install
npm test          # unit tests + end-to-end test with fake Telegram and fake OpenChamber host
npm run build     # bundles service/src/main.js into service/main.js
npm run check     # validates the manifest and the bundled service
```

After changing anything under `service/src/`, run `npm run build` before committing so `service/main.js` matches the source.

`TELEGRAM_API_BASE` can point the service at another Bot API base; it is used by the integration test and can be used with a self-hosted Bot API server. It defaults to `https://api.telegram.org`.

## License

No license has been chosen for this repository yet.
