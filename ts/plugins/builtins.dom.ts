// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { AxoTokens } from '@signalapp/axo/AxoTokens';
import type { StateType } from '../state/reducer.preload.ts';
import {
  getContactNameColorSelector,
  getConversationSelector,
} from '../state/selectors/conversations.dom.ts';
import { getUserConversationId } from '../state/selectors/user.std.ts';
import type { BuiltinPlugin } from './types.std.ts';

const TEXT_SHORTCUTS: ReadonlyArray<[string, string]> = [
  ['shrug', '¯\\_(ツ)_/¯'],
  ['tableflip', '(╯°□°)╯︵ ┻━┻'],
  ['unflip', '┬─┬ノ( º _ ºノ)'],
  ['lenny', '( ͡° ͜ʖ ͡°)'],
  ['disapprove', 'ಠ_ಠ'],
];

const textShortcuts: BuiltinPlugin = {
  id: 'builtin:text-shortcuts',
  name: 'Text shortcuts',
  description:
    'Adds /shrug, /tableflip, /unflip, /lenny and /disapprove commands.',
  start(api) {
    const removers = TEXT_SHORTCUTS.map(([name, face]) =>
      api.addCommand({
        name,
        description: `Appends ${face} to your message`,
        usage: '[message]',
        run: ({ args }) => (args ? `${args} ${face}` : face),
      })
    );
    return () => removers.forEach(remove => remove());
  },
};

const blurMedia: BuiltinPlugin = {
  id: 'builtin:blur-media',
  name: 'Blur media',
  description:
    'Blurs images, videos and stickers in conversations until you hover over them.',
  start(api) {
    return api.addStyle(`
      .module-message .module-image__image,
      .module-message video {
        filter: blur(24px);
        transition: filter 150ms ease-out;
      }
      .module-message .module-image:hover .module-image__image,
      .module-message video:hover {
        filter: none;
      }
    `);
  },
};

// Styled by the plugin's own stylesheet, not manifest.css
// oxlint-disable-next-line signal-desktop/enforce-class-name-has-styles
const PRIVACY_SCREEN_CLASS = 'noise-privacy-screen--blurred';

const privacyScreen: BuiltinPlugin = {
  id: 'builtin:privacy-screen',
  name: 'Privacy screen',
  description:
    'Blurs the whole window while it is not focused, so passers-by can’t read your chats.',
  start(api) {
    const removeStyle = api.addStyle(`
      body.${PRIVACY_SCREEN_CLASS} > * {
        filter: blur(16px);
      }
    `);
    const onBlur = () => document.body.classList.add(PRIVACY_SCREEN_CLASS);
    const onFocus = () => document.body.classList.remove(PRIVACY_SCREEN_CLASS);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    if (!document.hasFocus()) {
      onBlur();
    }
    return () => {
      removeStyle();
      onFocus();
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  },
};

const confirmLinks: BuiltinPlugin = {
  id: 'builtin:confirm-links',
  name: 'Confirm links',
  description:
    'Shows the full address and asks for confirmation before opening a link in your browser.',
  start() {
    let bypass: Element | undefined;
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) {
        return;
      }
      const anchor = event.target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement) || anchor === bypass) {
        return;
      }
      if (anchor.protocol !== 'http:' && anchor.protocol !== 'https:') {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      // oxlint-disable-next-line no-alert
      if (window.confirm(`Open this link in your browser?\n\n${anchor.href}`)) {
        bypass = anchor;
        try {
          anchor.click();
        } finally {
          bypass = undefined;
        }
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  },
};

function rot13(text: string): string {
  return text.replace(/[a-z]/gi, letter => {
    const base = letter <= 'Z' ? 65 : 97;
    return String.fromCharCode(
      ((letter.charCodeAt(0) - base + 13) % 26) + base
    );
  });
}

function decodeUtf8(bytes: Uint8Array<ArrayBuffer>): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}

function fromBase64(text: string): string {
  // Also accepts the URL-safe alphabet and missing padding
  const normalized = text
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const binary = atob(
    normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  );
  return decodeUtf8(Uint8Array.from(binary, char => char.charCodeAt(0)));
}

function toHex(text: string): string {
  return Array.from(new TextEncoder().encode(text), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

function fromHex(text: string): string {
  const hex = text.replace(/\s+|0x/gi, '');
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) {
    throw new Error('Not a hex string');
  }
  const pairs = hex.match(/../g) ?? [];
  return decodeUtf8(Uint8Array.from(pairs, pair => parseInt(pair, 16)));
}

const ENCODINGS: ReadonlyArray<
  [name: string, description: string, convert: (text: string) => string]
> = [
  ['rot13', 'Encodes or decodes ROT13', rot13],
  ['b64', 'Encodes as Base64', toBase64],
  ['unb64', 'Decodes Base64', fromBase64],
  ['hex', 'Encodes as hex', toHex],
  ['unhex', 'Decodes hex', fromHex],
];

const encoding: BuiltinPlugin = {
  id: 'builtin:encoding',
  name: 'Encode and decode',
  description:
    'Adds /rot13, /b64, /unb64, /hex and /unhex commands. The result goes into the message box instead of being sent.',
  start(api) {
    const removers = ENCODINGS.map(([name, description, convert]) =>
      api.addCommand({
        name,
        description,
        usage: '<text>',
        replaceInput: true,
        run: ({ args }) => (args ? convert(args) : undefined),
      })
    );
    return () => removers.forEach(remove => remove());
  },
};

const IRC_NICK_LENGTH = 16;
const IRC_DIRECT_NICK_COLOR = '120';
// Styled by the plugin's own stylesheet, not manifest.css
// oxlint-disable-next-line signal-desktop/enforce-class-name-has-styles
const IRC_NICK_HOVER_CLASS = 'noise-irc-nick--hover';

/**
 * The nick is a pseudo-element, so clicks on it land on the row itself. This
 * checks whether the pointer is over the nick's grid column on the first line.
 */
function isOverIrcNick(row: HTMLElement, event: MouseEvent): boolean {
  if (event.target !== row) {
    return false;
  }
  const style = getComputedStyle(row);
  const [timeWidth, nickWidth] = style.gridTemplateColumns
    .split(' ')
    .map(value => parseFloat(value));
  if (timeWidth == null || nickWidth == null) {
    return false;
  }
  const rect = row.getBoundingClientRect();
  const gap = parseFloat(style.columnGap) || 0;
  const offset = timeWidth + gap;
  const start =
    style.direction === 'rtl'
      ? rect.right - parseFloat(style.paddingRight) - offset - nickWidth
      : rect.left + parseFloat(style.paddingLeft) + offset;
  const top = rect.top + parseFloat(style.paddingTop);
  return (
    event.clientX >= start &&
    event.clientX <= start + nickWidth &&
    event.clientY >= top &&
    event.clientY <= top + parseFloat(style.lineHeight)
  );
}

// Every row is a grid: time | <nick> | message. The plugin
// writes the time and nick onto each row as data attributes.
function getIrcLayoutCss(timeWidth: number): string {
  const timeline = '.module-timeline';
  // Extra specificity to win over Signal's incoming/outgoing variants
  const message = `${timeline} .module-message`;
  return `
    ${timeline} {
      --noise-irc-font: ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
      --noise-irc-indent: calc(12px + ${timeWidth}ch + 8px);
    }
    ${timeline} .module-message {
      display: grid;
      grid-template-columns: ${timeWidth}ch auto minmax(0, 1fr);
      column-gap: 8px;
      align-items: start;
      padding-inline: 12px;
      font-family: var(--noise-irc-font);
      font-size: 13px;
      line-height: 18px;
    }
    ${timeline} .module-message:hover {
      background-color: var(--axo-color-fill-secondary);
    }
    ${timeline} .module-message[data-noise-irc-time]::before {
      content: attr(data-noise-irc-time);
      grid-area: 1 / 1;
      color: var(--axo-color-label-secondary);
    }
    ${timeline} .module-message[data-noise-irc-nick]::after {
      content: attr(data-noise-irc-nick);
      grid-area: 1 / 2;
      white-space: pre;
      font-weight: bold;
      color: var(--noise-irc-nick-light, var(--axo-color-label-primary));
    }
    .dark-theme ${timeline} .module-message[data-noise-irc-nick]::after {
      color: var(--noise-irc-nick-dark, var(--axo-color-label-primary));
    }
    ${timeline} .module-message.${IRC_NICK_HOVER_CLASS} {
      cursor: pointer;
    }
    ${timeline} .module-message.${IRC_NICK_HOVER_CLASS}::after {
      text-decoration: underline;
    }
    ${message} .module-message__author-avatar-container,
    ${message} .module-message__author,
    ${message} .module-message__author_with_sticker,
    ${message} .module-message__metadata__date {
      display: none;
    }
    ${message} .module-message__container-outer {
      grid-area: 1 / 3;
      max-width: none;
      margin: 0;
      align-items: flex-start;
      line-height: inherit;
    }
    ${message} .module-message__buttons {
      position: absolute;
      inset-block-start: 0;
      inset-inline-end: 12px;
      z-index: 1;
      padding: 0 4px;
      border-radius: 4px;
      background-color: var(--axo-color-surface-secondary);
    }
    ${message} .module-message__container {
      display: block;
      align-self: flex-start;
      margin: 0;
      padding: 0;
      border-radius: 0;
      overflow: visible;
      background: none !important;
      color: var(--axo-color-label-primary);
    }
    /* These cancel out the bubble padding with negative margins */
    ${message} :is(
        .module-message__attachment-container,
        .module-message__attachment-too-big,
        .module-message__link-preview,
        .module-message__sticker-container,
        .module-message__undownloadable-attachment,
        .module-message__unopened-gift-badge
      ) {
      margin: 2px 0;
    }
    ${message} .module-message__text {
      display: inline;
      text-align: start;
      font: inherit;
      letter-spacing: normal;
      color: var(--axo-color-label-primary);
    }
    ${message} .module-message__text * {
      font-size: inherit !important;
    }
    ${message} .module-message__text .FunInlineEmoji {
      --fun-inline-emoji-size: 16px !important;
    }
    /* Space Signal reserves for the time inside the bubble */
    ${message} .module-message__text > span[style] {
      display: none !important;
    }
    /* Replies: a dim one-line preview, like IRCv3 clients */
    ${message} .module-quote {
      margin: 0;
      border-radius: 0;
      background: none !important;
    }
    ${message} .module-quote .module-quote__button {
      align-items: baseline;
      gap: 1ch;
      color: var(--axo-color-label-secondary);
    }
    ${message} .module-quote .module-quote__button::before {
      content: '↪';
      flex: none;
    }
    ${message} .module-quote :is(.module-quote__primary, .module-quote__reference-warning) {
      display: flex;
      align-items: baseline;
      gap: 1ch;
      min-height: 0;
      padding: 0;
      border: none;
      background: none;
    }
    ${message} .module-quote :is(
        .module-quote__primary__author,
        .module-quote__primary__text,
        .module-quote__primary__text a,
        .module-quote__primary__type-label,
        .module-quote__reference-warning__text
      ) {
      font: inherit;
      color: var(--axo-color-label-secondary);
    }
    ${message} .module-quote .module-quote__primary__author {
      flex: none;
      gap: 0;
      font-weight: bold;
    }
    ${message} .module-quote .module-quote__primary__author::before {
      content: '<';
    }
    ${message} .module-quote .module-quote__primary__author::after {
      content: '>';
    }
    ${message} .module-quote .module-quote__primary__text {
      display: block;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    ${message} .module-quote .module-quote__button:hover .module-quote__primary__text {
      text-decoration: underline;
    }
    ${message} .module-quote .module-quote__icon-container {
      display: none;
    }
    /* Images are rounded to fit the bubble, sometimes on some corners only */
    ${message} :is(
        .module-image,
        .module-image__image,
        .module-image__border-overlay,
        .module-image__bottom-overlay,
        .module-image-grid,
        .module-message__link-preview,
        video
      ) {
      border-radius: 0 !important;
    }
    /* Payment cards are only legible on their bubble */
    ${message} .module-message__container:has(.module-payment-notification__container) {
      max-width: 360px;
      padding: 8px 12px;
      border-radius: 18px;
      background: var(--module-message__container-bg, var(--axo-color-surface-message-outgoing)) !important;
      color: var(--axo-color-label-primary-oncolor);
    }
    ${message} .module-message__text a {
      color: var(--axo-color-label-primary);
    }
    ${message} .module-message__metadata {
      display: inline-flex;
      float: none;
      margin: 0;
      margin-inline-start: 8px;
      vertical-align: middle;
      color: var(--axo-color-label-secondary);
    }
    ${message} .module-message__metadata [class*='--outgoing'] {
      background-color: var(--axo-color-label-secondary);
      color: var(--axo-color-label-secondary);
    }
    /* Read progress avatars get their own column at the end of every line,
       so the status column stays lined up whether or not a line has any */
    ${timeline} [data-message-id]:has(> .ReadProgress__slot) {
      position: relative;
    }
    .module-timeline--read-progress .module-message {
      padding-inline-end: calc(12px + 48px);
    }
    /* Above the avatar, since its start side is the status column */
    ${timeline} .ReadProgress__typing {
      inset-block-end: calc(100% + 2px);
      inset-inline-end: 0;
    }
    ${timeline} [data-message-id] > .ReadProgress__slot {
      position: absolute;
      inset-block-end: 1px;
      inset-inline-end: 12px;
      margin: 0;
    }
    ${timeline} .SystemMessage {
      align-items: flex-start;
      padding-block: 1px;
      padding-inline: var(--noise-irc-indent) 12px;
      text-align: start;
      font-family: var(--noise-irc-font);
      font-size: 13px;
      line-height: 18px;
    }
    ${timeline} .SystemMessage__contents {
      max-width: none;
      text-align: start;
    }
    ${timeline} .SystemMessage__button-container {
      margin-top: 2px;
    }
  `;
}

const ircLayout: BuiltinPlugin = {
  id: 'builtin:irc-layout',
  name: 'IRC layout',
  description:
    'Shows conversations as plain IRC-style lines with times and nicknames instead of bubbles.',
  start(api) {
    const timeFormat = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
    const timeWidth = timeFormat.format(new Date(2000, 0, 1, 23, 59)).length;
    const removeStyle = api.addStyle(getIrcLayoutCss(timeWidth));

    const getRow = (element: Element) => {
      const messageId = element
        .closest('[data-message-id]')
        ?.getAttribute('data-message-id');
      const state = api.getReduxState() as StateType;
      const message =
        messageId != null
          ? state.conversations.messagesLookup[messageId]
          : undefined;
      return message ? { state, message } : undefined;
    };

    // Clicking someone else's nick opens their profile, like the avatar does
    // in bubbles. Not in select mode, where clicking a row selects it.
    const getNickTarget = (event: MouseEvent) => {
      const row =
        event.target instanceof HTMLElement &&
        event.target.matches('.module-timeline .module-message')
          ? event.target
          : undefined;
      if (!row || !isOverIrcNick(row, event)) {
        return undefined;
      }
      const found = getRow(row);
      if (
        !found ||
        found.message.type !== 'incoming' ||
        found.state.conversations.selectedMessageIds != null
      ) {
        return undefined;
      }
      const author = getConversationSelector(found.state)(
        found.message.sourceServiceId
      );
      return {
        row,
        contactId: author.id,
        conversationId: found.message.conversationId,
      };
    };
    let hoveredRow: Element | undefined;
    const onMouseMove = (event: MouseEvent) => {
      const row = getNickTarget(event)?.row;
      if (row === hoveredRow) {
        return;
      }
      hoveredRow?.classList.remove(IRC_NICK_HOVER_CLASS);
      row?.classList.add(IRC_NICK_HOVER_CLASS);
      hoveredRow = row;
    };
    const onClick = (event: MouseEvent) => {
      const target = getNickTarget(event);
      if (!target) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      window.reduxActions.globalModals.showContactModal({
        contactId: target.contactId,
        conversationId: target.conversationId,
      });
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('click', onClick, true);

    const stopObserving = api.observe(
      '.module-timeline .module-message',
      element => {
        if (!(element instanceof HTMLElement)) {
          return;
        }
        const found = getRow(element);
        if (!found) {
          return;
        }
        const { state, message } = found;

        const datetime = element.querySelector('time')?.dateTime;
        const sentAt = datetime
          ? new Date(datetime)
          : new Date(message.sent_at);
        element.setAttribute('data-noise-irc-time', timeFormat.format(sentAt));

        const author =
          message.type === 'outgoing'
            ? getConversationSelector(state)(getUserConversationId(state))
            : getConversationSelector(state)(message.sourceServiceId);
        const title = author.title || '?';
        const nick =
          title.length > IRC_NICK_LENGTH
            ? `${title.slice(0, IRC_NICK_LENGTH - 1)}…`
            : title;
        element.setAttribute('data-noise-irc-nick', `<${nick}>`);

        // Your own nick gets the accent colour, so it stands out from others
        // (Signal gives both sides of a direct chat the same name colour)
        if (message.type === 'outgoing') {
          element.style.setProperty(
            '--noise-irc-nick-light',
            'var(--axo-color-label-accent)'
          );
          element.style.setProperty(
            '--noise-irc-nick-dark',
            'var(--axo-color-label-accent)'
          );
          return;
        }
        const conversation = getConversationSelector(state)(
          message.conversationId
        );
        // Signal's direct-chat colour is a blue, too close to the accent
        const color =
          conversation.type === 'direct'
            ? IRC_DIRECT_NICK_COLOR
            : getContactNameColorSelector(state)(
                message.conversationId,
                author.id
              );
        const { light, dark } = AxoTokens.Contact.getColorValues(color);
        element.style.setProperty('--noise-irc-nick-light', light);
        element.style.setProperty('--noise-irc-nick-dark', dark);
      }
    );

    return () => {
      removeStyle();
      stopObserving();
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('click', onClick, true);
      hoveredRow?.classList.remove(IRC_NICK_HOVER_CLASS);
    };
  },
};

const ircRightStatus: BuiltinPlugin = {
  id: 'builtin:irc-right-status',
  name: 'IRC layout: status on the right',
  description:
    'With the IRC layout on, lines up read receipts and disappearing-message timers at the right edge.',
  start(api) {
    // Only rows the IRC layout has marked, so this does nothing on its own
    const row = '.module-timeline .module-message[data-noise-irc-nick]';
    // The status sits in a reserved strip at the bottom right of the message,
    // so images and text above it keep their normal flow. Voice notes keep it
    // inside the player, which isn't positioned, so this reaches it too.
    return api.addStyle(`
      ${row} .module-message__container:has(.module-message__metadata) {
        align-self: stretch;
        /* Signal sizes the container to the image with an inline width */
        width: auto !important;
        padding-inline-end: 72px;
      }
      ${row} .module-message__container > div > .module-message__attachment-container {
        width: fit-content;
        max-width: 100%;
      }
      ${row} .module-message__container .module-message__metadata {
        position: absolute;
        inset-block-end: 2px;
        inset-inline-end: 0;
        /* Images without a caption overlay it with width: 100% and padding */
        width: auto;
        padding: 0;
        margin: 0;
      }
      /* Single ticks have margin on both sides so bubbles don't shift when
         they become double ticks; here that would misalign the column */
      ${row} .module-message__metadata__status-icon {
        margin-inline-end: 0;
        /* White for drawing over an image, but here it's beside the image */
        color: inherit;
      }
    `);
  },
};

export const BUILTIN_PLUGINS: ReadonlyArray<BuiltinPlugin> = [
  textShortcuts,
  blurMedia,
  privacyScreen,
  confirmLinks,
  encoding,
  ircLayout,
  ircRightStatus,
];
