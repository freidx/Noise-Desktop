// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Renders an exported chat as HTML, JSON or plain text. The data is gathered
// in ts/services/chatExport.preload.ts; everything here is pure so it can be
// tested without the app.

export const CHAT_EXPORT_FORMATS = ['html', 'json', 'text'] as const;
export type ChatExportFormat = (typeof CHAT_EXPORT_FORMATS)[number];

export type ChatExportOptions = Readonly<{
  format: ChatExportFormat;
  includeAttachments: boolean;
  includeDisappearing: boolean;
}>;

export type ExportedAttachment = Readonly<{
  contentType: string;
  fileName?: string;
  size?: number;
  /** Relative to the export folder; unset when the file wasn't exported */
  path?: string;
}>;

export type ExportedMessage = Readonly<{
  id: string;
  /** Notifications like group changes and calls are 'event' */
  kind: 'message' | 'event';
  outgoing: boolean;
  author?: string;
  sentAt: number;
  text: string;
  quote?: Readonly<{ author?: string; text: string }>;
  attachments: ReadonlyArray<ExportedAttachment>;
  reactions: ReadonlyArray<Readonly<{ emoji: string; from?: string }>>;
  edited: boolean;
  deleted: boolean;
  viewOnce: boolean;
  /** Disappearing message timer in seconds */
  expireTimer?: number;
}>;

export type ExportedChat = Readonly<{
  title: string;
  exportedAt: number;
  messages: ReadonlyArray<ExportedMessage>;
}>;

export type ChatExportStrings = Readonly<{
  title: string;
  exportedAt: string;
  you: string;
  edited: string;
  deleted: string;
  viewOnce: string;
  attachmentNotExported: string;
  reactions: string;
}>;

export type FormatTimestamp = (timestamp: number) => string;

export function getChatExportFileName(format: ChatExportFormat): string {
  switch (format) {
    case 'html':
      return 'index.html';
    case 'json':
      return 'chat.json';
    case 'text':
      return 'chat.txt';
    default:
      return format satisfies never;
  }
}

export function renderChatExport(
  chat: ExportedChat,
  format: ChatExportFormat,
  strings: ChatExportStrings,
  formatTimestamp: FormatTimestamp
): string {
  switch (format) {
    case 'html':
      return renderHtml(chat, strings, formatTimestamp);
    case 'json':
      return renderJson(chat);
    case 'text':
      return renderText(chat, strings, formatTimestamp);
    default:
      return format satisfies never;
  }
}

/** Keeps a chat title usable as a folder name on every OS */
export function getSafeFolderName(title: string): string {
  const replaced = title
    // Control characters, path separators and characters Windows rejects
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_');
  // Cut by code point so an emoji isn't split, then trim what the cut exposed
  const cleaned = Array.from(replaced)
    .slice(0, 80)
    .join('')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  return cleaned || 'chat';
}

// JSON

function renderJson(chat: ExportedChat): string {
  return `${JSON.stringify(
    {
      title: chat.title,
      exportedAt: new Date(chat.exportedAt).toISOString(),
      messages: chat.messages.map(message => ({
        ...message,
        sentAt: new Date(message.sentAt).toISOString(),
      })),
    },
    null,
    2
  )}\n`;
}

// Plain text

function getAuthorName(
  message: ExportedMessage,
  strings: ChatExportStrings
): string {
  return message.outgoing ? strings.you : (message.author ?? '');
}

function getAttachmentName(attachment: ExportedAttachment): string {
  return attachment.path ?? attachment.fileName ?? attachment.contentType;
}

function renderText(
  chat: ExportedChat,
  strings: ChatExportStrings,
  formatTimestamp: FormatTimestamp
): string {
  const lines = [strings.title, strings.exportedAt, ''];

  for (const message of chat.messages) {
    const time = `[${formatTimestamp(message.sentAt)}]`;
    if (message.kind === 'event') {
      lines.push(`${time} * ${message.text}`);
      continue;
    }

    let text = message.text;
    if (message.deleted) {
      text = strings.deleted;
    } else if (message.viewOnce) {
      text = strings.viewOnce;
    } else if (message.edited) {
      text = `${text} (${strings.edited})`;
    }
    const [first, ...rest] = text.split('\n');
    lines.push(`${time} ${getAuthorName(message, strings)}: ${first}`);
    for (const line of rest) {
      lines.push(`    ${line}`);
    }

    if (message.quote) {
      const quoteText = message.quote.text.replace(/\n/g, ' ');
      lines.push(
        `    > ${message.quote.author ? `${message.quote.author}: ` : ''}${quoteText}`
      );
    }
    for (const attachment of message.attachments) {
      lines.push(
        attachment.path
          ? `    [${attachment.path}]`
          : `    [${getAttachmentName(attachment)}, ${strings.attachmentNotExported}]`
      );
    }
    if (message.reactions.length) {
      lines.push(
        `    ${strings.reactions}: ${message.reactions
          .map(({ emoji, from }) => (from ? `${emoji} ${from}` : emoji))
          .join(', ')}`
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

// HTML

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => HTML_ESCAPES[char] ?? char);
}

/** A relative URL for a path inside the export folder */
function toRelativeUrl(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function renderAttachmentHtml(
  attachment: ExportedAttachment,
  strings: ChatExportStrings
): string {
  const { path, contentType } = attachment;
  const name = escapeHtml(attachment.fileName ?? path ?? contentType);
  if (!path) {
    return `<div class="file missing">${name} · ${escapeHtml(strings.attachmentNotExported)}</div>`;
  }
  const url = escapeHtml(toRelativeUrl(path));
  if (contentType.startsWith('image/')) {
    return `<img class="media" src="${url}" alt="${name}" loading="lazy">`;
  }
  if (contentType.startsWith('video/')) {
    return `<video class="media" src="${url}" controls preload="metadata"></video>`;
  }
  if (contentType.startsWith('audio/')) {
    return `<audio src="${url}" controls preload="metadata"></audio>`;
  }
  // Not linked: a received .html or script shouldn't be one click away from
  // opening in a browser next to the rest of the chat
  return `<div class="file">${escapeHtml(path)}</div>`;
}

function renderMessageHtml(
  message: ExportedMessage,
  strings: ChatExportStrings,
  formatTimestamp: FormatTimestamp
): string {
  const time = escapeHtml(formatTimestamp(message.sentAt));
  if (message.kind === 'event') {
    return `<div class="event">${escapeHtml(message.text)} · <time>${time}</time></div>`;
  }

  const parts: Array<string> = [];
  if (!message.outgoing && message.author) {
    parts.push(`<div class="author">${escapeHtml(message.author)}</div>`);
  }
  if (message.quote) {
    const author = message.quote.author
      ? `<div class="author">${escapeHtml(message.quote.author)}</div>`
      : '';
    parts.push(
      `<blockquote>${author}${escapeHtml(message.quote.text)}</blockquote>`
    );
  }
  if (message.deleted) {
    parts.push(`<div class="note">${escapeHtml(strings.deleted)}</div>`);
  } else if (message.viewOnce) {
    parts.push(`<div class="note">${escapeHtml(strings.viewOnce)}</div>`);
  } else {
    parts.push(
      ...message.attachments.map(attachment =>
        renderAttachmentHtml(attachment, strings)
      )
    );
    if (message.text) {
      parts.push(`<div class="text">${escapeHtml(message.text)}</div>`);
    }
  }
  const edited = message.edited ? ` · ${escapeHtml(strings.edited)}` : '';
  parts.push(`<div class="meta"><time>${time}</time>${edited}</div>`);
  if (message.reactions.length) {
    const reactions = message.reactions
      .map(
        ({ emoji, from }) =>
          `<span title="${escapeHtml(from ?? '')}">${escapeHtml(emoji)}</span>`
      )
      .join('');
    parts.push(`<div class="reactions">${reactions}</div>`);
  }

  const direction = message.outgoing ? 'outgoing' : 'incoming';
  return `<div class="row ${direction}"><div class="bubble">${parts.join('')}</div></div>`;
}

const HTML_STYLE = `
:root { color-scheme: light dark; --bg: #fff; --fg: #1b1b1d; --muted: #6b6b70;
  --in: #e9e9eb; --out: #2c6bed; --out-fg: #fff; --line: #d0d0d4; }
@media (prefers-color-scheme: dark) { :root { --bg: #121212; --fg: #e9e9e9;
  --muted: #a0a0a5; --in: #2c2c2e; --line: #3a3a3c; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg);
  font: 15px/1.4 system-ui, sans-serif; }
header { padding: 16px; border-bottom: 1px solid var(--line); }
h1 { margin: 0; font-size: 20px; }
header p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
main { max-width: 760px; margin: 0 auto; padding: 16px; }
.row { display: flex; margin: 4px 0; }
.row.outgoing { justify-content: flex-end; }
.bubble { max-width: 75%; padding: 8px 12px; border-radius: 18px;
  background: var(--in); overflow-wrap: anywhere; }
.outgoing .bubble { background: var(--out); color: var(--out-fg); }
.author { font-weight: 600; font-size: 13px; margin-bottom: 2px; }
.text { white-space: pre-wrap; }
blockquote { margin: 0 0 6px; padding: 4px 8px; border-inline-start: 3px solid
  currentColor; border-radius: 4px; opacity: 0.8; white-space: pre-wrap; }
.media { display: block; max-width: 100%; max-height: 420px; border-radius: 12px;
  margin: 2px 0; }
audio { display: block; max-width: 100%; }
.file { font-family: ui-monospace, monospace; font-size: 13px; }
.file.missing, .note { font-style: italic; opacity: 0.75; }
.meta { font-size: 11px; opacity: 0.7; text-align: end; margin-top: 2px; }
.reactions { font-size: 14px; margin-top: 2px; }
.event { text-align: center; color: var(--muted); font-size: 13px; margin: 12px 0; }
`;

function renderHtml(
  chat: ExportedChat,
  strings: ChatExportStrings,
  formatTimestamp: FormatTimestamp
): string {
  const messages = chat.messages
    .map(message => renderMessageHtml(message, strings, formatTimestamp))
    .join('\n');
  // No scripts at all, so nothing in a message can run even if escaping
  // were ever missed
  const csp =
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:; media-src 'self' file:";
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(strings.title)}</title>
<style>${HTML_STYLE}</style>
</head>
<body>
<header><h1>${escapeHtml(strings.title)}</h1><p>${escapeHtml(strings.exportedAt)}</p></header>
<main>
${messages}
</main>
</body>
</html>
`;
}
