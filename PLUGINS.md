# Noise plugins

Plugins are JavaScript files that run inside Noise. Built-in plugins ship with
the app; your own go in the plugins folder. Turn either kind on under
**Settings → Plugins**, then restart Noise.

> [!WARNING]
> **A plugin can read your messages and act on screen.** Plugins from your
> plugins folder can't read your files, use Noise's internals or connect to the
> internet, but they see everything shown in Noise and can change the page,
> including typing into the composer and clicking buttons such as Send, with
> or without permissions. With the `send` permission, a plugin can also change
> what you send, and could hide your data in messages to other people. While
> one is turned on, Noise shows every link in a system dialog before opening
> it, since a plugin could have changed it.
> Only install plugins you have read and trust.

## Built-in plugins

| Plugin                          | What it does                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| IRC layout                      | Plain IRC-style lines (`time <nick> message`) instead of bubbles; click a nick to open that person's profile |
| IRC layout: status on the right | Lines up read receipts and timers at the right edge (needs IRC layout)                                       |

Noise's own slash commands (`/shrug`, `/me`, `/b64`, `/lock` and so on) are
part of the app, not plugins. Turn them on or off under **Settings → Chats →
Slash commands**. Plugins can add their own, but not reuse those names.

A message that starts with `/name` when no turned-on command has that name
asks before sending, so a mistyped command doesn't reach the chat. Start the
message with a space to send a leading slash without being asked.

## Writing a plugin

Put a `.js` file in the plugins folder (**Settings → Plugins → Open plugins
folder**, or `<user data>/plugins`). The file name without `.js` is the
plugin's id. Start it with a header:

```js
// ==NoisePlugin==
// @name        My plugin
// @description What it does
// @author      You
// @version     1.0
// @grant       messages
// ==/NoisePlugin==

noise.onMessage(message => {
  noise.log.info('New message in', message.conversationTitle);
});
```

### Permissions

Each plugin runs in its own isolated JavaScript world: it shares the page with
Noise but none of Noise's code, has no Node.js or file access, and a Content
Security Policy stops it from loading or sending anything over the network.
Opening a link it made up (`window.open`, `location.href`, a synthetic click)
makes Noise ask you first, showing the full link. A plugin could also rewrite
a link on screen before you click it, so while any of your own plugins is
turned on, every link you click in a chat is shown in a system dialog before
it opens. Permissions only cover the
`noise` API: since the page is shared, any plugin can still read what's shown
and click or type into it like you could. It always gets `log`, `addStyle`, `observe`, `notify` and `storage`. Anything
more has to be asked for in the header with `@grant`, one or more per line:

| Permission | Allows                                                                    |
| ---------- | ------------------------------------------------------------------------- |
| `messages` | `onMessage`: get each new message, including in chats that aren't open    |
| `send`     | `onBeforeSend` and `addCommand`: change what you send, add slash commands |
| `state`    | `getReduxState`: read all of Noise's loaded data                          |

Calling something the plugin didn't ask for throws, and the Plugins page
shows the error. Turning a plugin on shows
what it asks for, and since the header is part of the hashed code (see below),
a plugin can't add permissions later without being turned on again. Built-in
plugins are part of Noise and have everything.

When you turn a plugin on, Noise remembers a SHA-256 hash of its code in the
encrypted database. If the file changes afterwards, for example if someone
edits it while Noise is locked, it won't run, and the Plugins page asks you to
check it and turn it on again.

The file body runs once at startup, in strict mode, as a function whose only
argument is `noise`, the plugin API. See [`examples/plugins`](examples/plugins)
for complete plugins.

## API

| Member                                                                         | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noise.id`                                                                     | The plugin's id, e.g. `user:keyword-alerts`                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `noise.log.info/warn/error(...)`                                               | Write to the Noise debug log                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `noise.addStyle(css)`                                                          | Inject a stylesheet. Returns a function that removes it                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `noise.onBeforeSend(hook)` (`send`)                                            | `hook({ conversationId, text })` can return new text for an outgoing message. Skipped for messages with mentions or formatting                                                                                                                                                                                                                                                                                                                                                         |
| `noise.addCommand({ name, description, usage?, replaceInput?, run })` (`send`) | Registers `/name`. Typing `/` at the start of a message lists commands (Tab or Enter completes). On send, `run({ conversationId, args })` can return the text to send instead, or `{ text, styles }` where each style is `{ start, length, style }` with `bold`, `italic`, `spoiler`, `strikethrough` or `monospace`. With `replaceInput: true`, the result replaces the message box contents and nothing is sent. If `run` throws, nothing is sent and the message box keeps the text |
| `noise.onMessage(hook)` (`messages`)                                           | `hook(message)` runs after each new message is saved. `message` has `id`, `conversationId`, `conversationTitle`, `isConversationMuted`, `type`, `body`, `sentAt`                                                                                                                                                                                                                                                                                                                       |
| `noise.observe(selector, callback)`                                            | Calls `callback(element)` for every current and future element matching `selector`                                                                                                                                                                                                                                                                                                                                                                                                     |
| `noise.notify(title, body?)`                                                   | Show a desktop notification                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `noise.storage.get/set/remove(key)`                                            | Small JSON key/value store for the plugin, kept in the encrypted database on this device                                                                                                                                                                                                                                                                                                                                                                                               |
| `noise.getReduxState()` (`state`)                                              | Read-only snapshot of the app state. Its shape can change between versions                                                                                                                                                                                                                                                                                                                                                                                                             |

Every `add…`/`on…`/`observe` call returns an unsubscribe function.

Outgoing text passes through plugin `onBeforeSend` hooks first, then through
tracking-parameter removal (if it's turned on), so links added by plugins are
cleaned too.

## Troubleshooting

- Errors thrown by plugins are caught and written to the debug log
  (**Help → Debug log**), tagged with the plugin id.
- If a plugin breaks the app, start Noise with `NOISE_DISABLE_PLUGINS=1` set in
  the environment, then turn the plugin off.
