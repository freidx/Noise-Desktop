// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  DEFAULT_PROXY_SETTINGS,
  getProxyUrl,
  isStrictProxyHost,
  isValidProxyHost,
} from '../../types/Proxy.std.ts';

describe('Proxy', () => {
  describe('getProxyUrl', () => {
    it('uses socks5h for the Tor presets', () => {
      assert.strictEqual(
        getProxyUrl({ ...DEFAULT_PROXY_SETTINGS, preset: 'tor' }),
        'socks5h://127.0.0.1:9050'
      );
      assert.strictEqual(
        getProxyUrl({ ...DEFAULT_PROXY_SETTINGS, preset: 'torBrowser' }),
        'socks5h://127.0.0.1:9150'
      );
    });

    it('ignores custom fields for presets', () => {
      assert.strictEqual(
        getProxyUrl({
          ...DEFAULT_PROXY_SETTINGS,
          preset: 'tor',
          host: 'example.com',
          port: 1234,
        }),
        'socks5h://127.0.0.1:9050'
      );
    });

    it('builds custom URLs with escaped credentials', () => {
      assert.strictEqual(
        getProxyUrl({
          ...DEFAULT_PROXY_SETTINGS,
          preset: 'custom',
          host: ' proxy.example.com ',
          port: 1080,
          username: 'a:b',
          password: 'p@ss',
        }),
        'socks5h://a%3Ab:p%40ss@proxy.example.com:1080'
      );
    });

    it('brackets IPv6 hosts', () => {
      assert.strictEqual(
        getProxyUrl({
          ...DEFAULT_PROXY_SETTINGS,
          preset: 'custom',
          host: '::1',
          port: 9050,
        }),
        'socks5h://[::1]:9050'
      );
    });
  });

  describe('isValidProxyHost', () => {
    it('accepts hostnames and IP addresses', () => {
      assert.isTrue(isValidProxyHost('localhost'));
      assert.isTrue(isValidProxyHost('10.0.0.2'));
      assert.isTrue(isValidProxyHost('::1'));
    });

    it('rejects empty and malformed hosts', () => {
      assert.isFalse(isValidProxyHost(''));
      assert.isFalse(isValidProxyHost('a b'));
      assert.isFalse(isValidProxyHost('host/path'));
    });
  });

  describe('isStrictProxyHost', () => {
    it('accepts addresses and localhost', () => {
      assert.isTrue(isStrictProxyHost('localhost'));
      assert.isTrue(isStrictProxyHost('10.0.0.2'));
      assert.isTrue(isStrictProxyHost('::1'));
    });

    it('rejects names and invalid addresses', () => {
      assert.isFalse(isStrictProxyHost('proxy.example.com'));
      assert.isFalse(isStrictProxyHost('256.0.0.1'));
      assert.isFalse(isStrictProxyHost('10.0.0'));
    });
  });
});
