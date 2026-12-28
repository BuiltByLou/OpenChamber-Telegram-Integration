# OpenChamber Telegram

An OpenChamber extension that bridges Telegram private chats to OpenCode agents through OpenChamber **Chats**. Each Telegram chat keeps its own conversation, and `/new` starts a fresh one. No project is needed, and the extension does not care what the agent does with links or files: it only carries messages, replies and agent requests between Telegram and OpenChamber.

## Install

Requires OpenChamber 2.7.1 or newer.

1. Open **Settings → Extensions**.
2. In **Folder, ZIP, or URL**, enter the absolute path of this folder (the one containing `package.json` and `service/main.js`) and choose **Add**.
3. Allow the permissions in the dialog: run a local service, start sessions and send messages, read what the agent says, and answer permission/question requests.
4. Open the **Telegram** extension screen and fill in:
   - **Bot token** — the token from [@BotFather](https://t.me/BotFather). It is saved as a secret and read only by the extension's local service.
   - **Allowed users** — numeric Telegram user IDs allowed to talk to the bot, separated by commas (for example `123456789, 987654321`). Send a message to [@userinfobot](https://t.me/userinfobot) to find yours.
   - **Agent** — OpenCode agent ID used when a conversation is created (for example `dev`). Leave empty to use the OpenCode default agent.
5. Send a private message or link to your bot on Telegram.

Changes to the options apply within a few seconds without restarting OpenChamber. Changing the token restarts Telegram polling with the new token.

## What it does

- Uses Telegram **long polling** (`getUpdates`), so no public webhook or open port is needed.
- Answers only private messages from allowed Telegram users. Messages from anyone else and messages in groups are ignored.
- The first message in a Telegram chat creates a session in OpenChamber Chats (`openchamber:chats`) with the selected agent and sends the message to it. Later messages go to the same session.
- `/new` forgets the current session for that chat; the next message creates another chat session. The old conversation stays in OpenChamber under Chats.
- Sends the agent's final reply back to Telegram, splitting replies longer than Telegram's 4096-character limit.
- Reports failed turns.
- Forwards permission requests with **Allow / Deny** buttons.
- Forwards single-field agent questions (text, number, boolean, or option buttons) and answers them. Forms with several fields and agent pages must be answered in OpenChamber.
- Stores only the Telegram update offset and chat-to-session mapping in `state.json` inside the extension's data folder. Message content is never written to disk or logged.

## Commands

| Command | Action |
| --- | --- |
| `/new` | Forget the current session for this chat; the next message starts another |
| `/stop` | Stop the running turn, if any |
| `/status` | Show the configured agent, session state and session ID |
| `/help` (or `/start`) | Show the command list |

Unknown commands get a short reply and are not sent to the agent.

## Scope and limits

- Text messages only. Photos, files, voice notes and stickers are ignored.
- Private chats only; groups and channels are ignored.
- One active session per Telegram chat.
- Recipe extraction, transcripts and saving recipes are not part of this extension. A link is passed to the agent as ordinary text; the agent's configuration decides what to do with it.
- Telegram delivery is at-least-once across a crash: if the service stops after handling a message but before saving the offset, that update may be handled again.

## Development

```bash
npm install
npm test          # unit tests + end-to-end test with fake Telegram and fake OpenChamber host
npm run build     # bundles service/src/main.js into service/main.js
npm run check     # validates the manifest and bundled service
```

`service/src/` holds the source. `service/main.js` is the bundled file OpenChamber runs; rebuild it after changing anything under `service/src/`. `TELEGRAM_API_BASE` can point the service at another Bot API base (used by the integration test and by self-hosted Bot API servers).
