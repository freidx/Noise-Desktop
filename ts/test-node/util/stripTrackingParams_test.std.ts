// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  cleanLinkUrl,
  stripTrackingParams,
  stripTrackingParamsFromUrl,
  unwrapRedirectUrl,
} from '../../util/stripTrackingParams.std.ts';

describe('stripTrackingParams', () => {
  describe('stripTrackingParamsFromUrl', () => {
    it('removes global tracking params', () => {
      assert.strictEqual(
        stripTrackingParamsFromUrl(
          'https://example.com/a?id=1&utm_source=x&fbclid=abc'
        ),
        'https://example.com/a?id=1'
      );
    });

    it('drops the query entirely when nothing is left', () => {
      assert.strictEqual(
        stripTrackingParamsFromUrl('https://example.com/?utm_medium=email#top'),
        'https://example.com/#top'
      );
    });

    it('only removes site-specific params on matching hosts', () => {
      assert.strictEqual(
        stripTrackingParamsFromUrl('https://youtu.be/abc?si=xyz&t=42'),
        'https://youtu.be/abc?t=42'
      );
      assert.strictEqual(
        stripTrackingParamsFromUrl('https://example.com/?si=keep'),
        'https://example.com/?si=keep'
      );
    });

    it('leaves non-http URLs untouched', () => {
      assert.strictEqual(
        stripTrackingParamsFromUrl('mailto:a@b.com?utm_source=x'),
        'mailto:a@b.com?utm_source=x'
      );
    });

    it('preserves the original encoding of kept params', () => {
      assert.strictEqual(
        stripTrackingParamsFromUrl('https://e.com/?q=a%20b&gclid=1&x=%2F'),
        'https://e.com/?q=a%20b&x=%2F'
      );
    });
  });

  describe('stripTrackingParams', () => {
    it('rewrites links inside text', () => {
      const { text } = stripTrackingParams(
        'look https://example.com/?utm_source=a and www.example.org/p?gclid=1 ok'
      );
      assert.strictEqual(
        text,
        'look https://example.com/ and www.example.org/p ok'
      );
    });

    it('returns the input untouched when there is nothing to strip', () => {
      const bodyRanges = [{ start: 0, length: 2, mentionAci: 'a' }];
      const result = stripTrackingParams('hi https://e.com/', bodyRanges);
      assert.strictEqual(result.text, 'hi https://e.com/');
      assert.strictEqual(result.bodyRanges, bodyRanges);
    });

    it('shifts body ranges that come after a rewritten link', () => {
      const input = 'https://e.com/?utm_source=abc @bob';
      const atIndex = input.indexOf('@');
      const { text, bodyRanges } = stripTrackingParams(input, [
        { start: atIndex, length: 4, mentionAci: 'bob' },
        { start: 0, length: input.length, style: 1 },
      ]);
      assert.strictEqual(text, 'https://e.com/ @bob');
      assert.deepEqual(bodyRanges, [
        { start: text.indexOf('@'), length: 4, mentionAci: 'bob' },
        { start: 0, length: text.length, style: 1 },
      ]);
    });
  });

  describe('text right after a link', () => {
    it('keeps emoji, CJK text and mentions that follow a query', () => {
      for (const after of ['😀 nice', '日本語', '\uFFFC']) {
        assert.strictEqual(
          stripTrackingParams(`https://e.com/?utm_source=x${after}`).text,
          `https://e.com/${after}`
        );
      }
    });
  });

  describe('unwrapRedirectUrl', () => {
    it('unwraps Google, Facebook and Outlook redirects', () => {
      assert.strictEqual(
        unwrapRedirectUrl(
          'https://www.google.com/url?sa=t&q=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&ved=x'
        ),
        'https://example.com/a?b=1'
      );
      assert.strictEqual(
        unwrapRedirectUrl(
          'https://www.google.co.uk/url?url=https://example.com/&usg=x'
        ),
        'https://example.com/'
      );
      assert.strictEqual(
        unwrapRedirectUrl(
          'https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.com%2F&h=AT0'
        ),
        'https://example.com/'
      );
      assert.strictEqual(
        unwrapRedirectUrl(
          'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com%2F&data=05'
        ),
        'https://example.com/'
      );
    });

    it('unwraps nested redirects', () => {
      const google = `https://www.google.com/url?q=${encodeURIComponent(
        'https://example.com/'
      )}`;
      assert.strictEqual(
        unwrapRedirectUrl(
          `https://nam02.safelinks.protection.outlook.com/?url=${encodeURIComponent(google)}`
        ),
        'https://example.com/'
      );
    });

    it('ignores non-http targets and other paths or hosts', () => {
      assert.strictEqual(
        unwrapRedirectUrl('https://www.google.com/url?q=javascript:alert(1)'),
        'https://www.google.com/url?q=javascript:alert(1)'
      );
      assert.strictEqual(
        unwrapRedirectUrl('https://www.google.com/search?q=https://e.com/'),
        'https://www.google.com/search?q=https://e.com/'
      );
      assert.strictEqual(
        unwrapRedirectUrl('https://example.com/url?q=https://e.com/'),
        'https://example.com/url?q=https://e.com/'
      );
    });
  });

  describe('cleanLinkUrl', () => {
    it('unwraps and then strips tracking params', () => {
      assert.strictEqual(
        cleanLinkUrl(
          `https://l.facebook.com/l.php?u=${encodeURIComponent(
            'https://example.com/?id=2&utm_source=fb&fbclid=x'
          )}`
        ),
        'https://example.com/?id=2'
      );
    });
  });
});
