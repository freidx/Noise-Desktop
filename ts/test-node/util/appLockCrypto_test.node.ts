// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  checkVerifier,
  createVerifier,
  deriveSettingsKey,
  unwrapKey,
  validateSecret,
  wrapKey,
  wrappedKeySchema,
  WrongSecretError,
} from '../../util/appLockCrypto.node.ts';

const SQL_KEY = 'a'.repeat(64);

describe('appLockCrypto', () => {
  it('round-trips a key with the right secret', async () => {
    const wrapped = await wrapKey('correct horse battery', SQL_KEY);
    assert.isTrue(wrappedKeySchema.safeParse(wrapped).success);
    assert.notInclude(JSON.stringify(wrapped), SQL_KEY);
    assert.strictEqual(
      await unwrapKey('correct horse battery', wrapped),
      SQL_KEY
    );
  });

  it('rejects the wrong secret', async () => {
    const wrapped = await wrapKey('long enough', SQL_KEY);
    try {
      await unwrapKey('long enougH', wrapped);
      assert.fail('should have thrown');
    } catch (error) {
      assert.instanceOf(error, WrongSecretError);
    }
  });

  it('rejects weakened KDF parameters', async () => {
    const wrapped = await wrapKey('long enough', SQL_KEY);
    const tampered = {
      ...wrapped,
      kdf: { ...wrapped.kdf, N: 2 ** 14 },
    };
    try {
      await unwrapKey('long enough', tampered);
      assert.fail('should have thrown');
    } catch (error) {
      assert.instanceOf(error, WrongSecretError);
    }
  });

  it('rejects a changed mode', async () => {
    const wrapped = await wrapKey('long enough', SQL_KEY);
    assert.strictEqual(wrapped.mode, 'password');
    try {
      await unwrapKey('long enough', { ...wrapped, mode: 'pin' });
      assert.fail('should have thrown');
    } catch (error) {
      assert.instanceOf(error, WrongSecretError);
    }
  });

  it('validates secrets', () => {
    assert.strictEqual(validateSecret('short'), 'too-short');
    assert.strictEqual(validateSecret('123456'), 'too-short');
    assert.strictEqual(validateSecret('long enough'), 'ok');
    assert.strictEqual(validateSecret('x'.repeat(1025)), 'too-long');
  });

  it('checks verifiers', async () => {
    const verifier = await createVerifier('654321');
    assert.isTrue(await checkVerifier('654321', verifier));
    assert.isFalse(await checkVerifier('123456', verifier));
  });

  it('derives a stable settings key', () => {
    assert.deepEqual(deriveSettingsKey(SQL_KEY), deriveSettingsKey(SQL_KEY));
    assert.notDeepEqual(
      deriveSettingsKey(SQL_KEY),
      deriveSettingsKey('b'.repeat(64))
    );
  });
});
