// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  escapeHtml,
  getSafeFolderName,
  renderChatExport,
} from '../../util/chatExport.std.ts';
import type {
  ChatExportStrings,
  ExportedChat,
  ExportedMessage,
} from '../../util/chatExport.std.ts';

const STRINGS: ChatExportStrings = {
  title: 'Chat with Alice',
  exportedAt: 'Exported from Noise on today',
  you: 'You',
  edited: 'Edited',
  deleted: 'This message was deleted.',
  viewOnce: 'View-once media',
  attachmentNotExported: 'not included',
  reactions: 'Reactions',
};

const formatTimestamp = (timestamp: number) => `t${timestamp}`;

function message(overrides: Partial<ExportedMessage>): ExportedMessage {
  return {
    id: 'id',
    kind: 'message',
    outgoing: false,
    author: 'Alice',
    sentAt: 1,
    text: '',
    attachments: [],
    reactions: [],
    edited: false,
    deleted: false,
    viewOnce: false,
    ...overrides,
  };
}

function chat(messages: ReadonlyArray<ExportedMessage>): ExportedChat {
  return { title: 'Alice', exportedAt: 0, messages };
}

describe('chatExport', () => {
  describe('escapeHtml', () => {
    it('escapes everything that could open a tag or attribute', () => {
      assert.strictEqual(
        escapeHtml(`<img src=x onerror="a('b')">&`),
        '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;'
      );
    });
  });

  describe('html', () => {
    it('escapes message text, names and file names', () => {
      const html = renderChatExport(
        chat([
          message({
            author: '<b>Eve</b>',
            text: '<script>alert(1)</script>',
            attachments: [
              {
                contentType: 'image/png',
                fileName: '"><svg onload=x>.png',
                path: 'attachments/"><svg onload=x>.png',
              },
            ],
          }),
        ]),
        'html',
        STRINGS,
        formatTimestamp
      );
      assert.notInclude(html, '<script>alert');
      assert.notInclude(html, '<b>Eve');
      assert.notInclude(html, '<svg');
      assert.include(html, '&lt;script&gt;alert(1)&lt;/script&gt;');
      assert.include(
        html,
        'src="attachments/%22%3E%3Csvg%20onload%3Dx%3E.png"'
      );
    });

    it('allows no scripts', () => {
      const html = renderChatExport(chat([]), 'html', STRINGS, formatTimestamp);
      assert.include(html, "default-src 'none'");
      assert.notInclude(html, 'script-src');
    });

    it('shows media inline but never links other files', () => {
      const html = renderChatExport(
        chat([
          message({
            attachments: [
              { contentType: 'video/mp4', path: 'attachments/a.mp4' },
              { contentType: 'text/html', path: 'attachments/page.html' },
            ],
          }),
        ]),
        'html',
        STRINGS,
        formatTimestamp
      );
      assert.include(html, '<video class="media" src="attachments/a.mp4"');
      assert.notInclude(html, 'href=');
      assert.include(html, '<div class="file">attachments/page.html</div>');
    });
  });

  describe('text', () => {
    it('writes one line per message with details indented', () => {
      const text = renderChatExport(
        chat([
          message({
            text: 'Hi\nthere',
            quote: { author: 'You', text: 'Hello' },
            attachments: [
              { contentType: 'image/jpeg', path: 'attachments/a.jpg' },
            ],
            reactions: [{ emoji: '👍', from: 'Bob' }],
          }),
          message({ outgoing: true, sentAt: 2, text: 'Yo', edited: true }),
          message({ kind: 'event', sentAt: 3, text: 'Alice changed the name' }),
          message({
            sentAt: 4,
            attachments: [
              { contentType: 'application/pdf', fileName: 'x.pdf' },
            ],
          }),
        ]),
        'text',
        STRINGS,
        formatTimestamp
      );
      assert.strictEqual(
        text,
        [
          'Chat with Alice',
          'Exported from Noise on today',
          '',
          '[t1] Alice: Hi',
          '    there',
          '    > You: Hello',
          '    [attachments/a.jpg]',
          '    Reactions: 👍 Bob',
          '[t2] You: Yo (Edited)',
          '[t3] * Alice changed the name',
          '[t4] Alice: ',
          '    [x.pdf, not included]',
          '',
        ].join('\n')
      );
    });

    it('hides the text of deleted and view-once messages', () => {
      const text = renderChatExport(
        chat([
          message({ text: 'secret', deleted: true }),
          message({ text: 'also secret', viewOnce: true }),
        ]),
        'text',
        STRINGS,
        formatTimestamp
      );
      assert.notInclude(text, 'secret');
      assert.include(text, 'This message was deleted.');
      assert.include(text, 'View-once media');
    });
  });

  describe('json', () => {
    it('writes ISO dates', () => {
      const parsed = JSON.parse(
        renderChatExport(
          chat([message({ sentAt: 0 })]),
          'json',
          STRINGS,
          formatTimestamp
        )
      );
      assert.strictEqual(parsed.title, 'Alice');
      assert.strictEqual(parsed.messages[0].sentAt, '1970-01-01T00:00:00.000Z');
    });
  });

  describe('getSafeFolderName', () => {
    it('removes path separators and reserved characters', () => {
      assert.strictEqual(getSafeFolderName('../a/b\\c:d*?'), '_a_b_c_d__');
    });

    it('never returns an empty or dot name', () => {
      assert.strictEqual(getSafeFolderName('..'), 'chat');
      assert.strictEqual(getSafeFolderName(''), 'chat');
    });

    it('cuts long names by code point and trims after cutting', () => {
      assert.strictEqual(
        getSafeFolderName(`${'a'.repeat(79)}😀b`),
        `${'a'.repeat(79)}😀`
      );
      assert.strictEqual(
        getSafeFolderName(`${'a'.repeat(79)} b`),
        'a'.repeat(79)
      );
    });
  });
});
