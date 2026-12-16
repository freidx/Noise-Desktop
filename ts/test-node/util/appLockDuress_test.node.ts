// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { randomBytes } from 'node:crypto';
import { assert } from 'chai';

import {
  createDuressUnlock,
  openDuressKeys,
  rekeyDuress,
  wrapKey,
} from '../../util/appLockCrypto.node.ts';

const DURESS = 'duress password';
const OLD_KEY = 'a'.repeat(64);
const NEW_KEY = 'b'.repeat(64);

async function setUp() {
  const duressKey = randomBytes(32);
  const wrapped = await wrapKey(DURESS, duressKey.toString('hex'));
  return createDuressUnlock(wrapped, duressKey, OLD_KEY, ['chat-1']);
}

describe('appLockCrypto selective duress', () => {
  it('opens the SQL key with the duress password only', async () => {
    const duress = await setUp();
    assert.deepEqual(await openDuressKeys(DURESS, duress), [OLD_KEY]);
    assert.isUndefined(await openDuressKeys('real password', duress));
    assert.notInclude(JSON.stringify(duress), OLD_KEY);
  });

  it('follows a rekey without the duress password', async () => {
    const rekeyed = rekeyDuress(await setUp(), OLD_KEY, NEW_KEY);
    assert.deepEqual(await openDuressKeys(DURESS, rekeyed), [NEW_KEY]);
    assert.deepEqual(rekeyed.chats, ['chat-1']);
    // Rekeying again needs the new key, not the old one
    assert.throws(() => rekeyDuress(rekeyed, OLD_KEY, 'c'.repeat(64)));
  });
});
