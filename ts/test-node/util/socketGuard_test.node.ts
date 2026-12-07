// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { isAllowedTarget } from '../../util/socketGuard.node.ts';

describe('socketGuard', () => {
  const tor = { host: '127.0.0.1', port: 9050 };

  it('allows the proxy itself', () => {
    assert.isTrue(isAllowedTarget({ host: '127.0.0.1', port: 9050 }, tor));
    assert.isTrue(isAllowedTarget({ host: 'localhost', port: 9050 }, tor));
    assert.isTrue(isAllowedTarget({ host: '::1', port: 9050 }, tor));
  });

  it('allows local IPC', () => {
    assert.isTrue(isAllowedTarget({ path: '/tmp/socket' }, tor));
  });

  it('blocks everything else', () => {
    assert.isFalse(
      isAllowedTarget({ host: 'chat.signal.org', port: 443 }, tor)
    );
    assert.isFalse(isAllowedTarget({ host: '127.0.0.1', port: 443 }, tor));
    assert.isFalse(isAllowedTarget({ host: '1.1.1.1', port: 9050 }, tor));
    assert.isFalse(isAllowedTarget(undefined, tor));
  });

  it('matches a remote proxy by host only', () => {
    const remote = { host: 'proxy.example.com', port: 1080 };
    assert.isTrue(
      isAllowedTarget({ host: 'proxy.example.com', port: 1080 }, remote)
    );
    assert.isFalse(isAllowedTarget({ host: '127.0.0.1', port: 1080 }, remote));
  });
});
