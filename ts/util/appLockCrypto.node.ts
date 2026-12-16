// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';

import {
  MAX_DURESS_CHATS,
  MAX_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '../types/AppLock.std.ts';

// Molly uses Argon2id, but Electron's BoringSSL doesn't provide it, so we use
// scrypt, which is also memory-hard. N=2^17, r=8 needs 128 MiB and takes
// roughly 0.7 seconds, which is fine for an unlock that happens at startup.
const DEFAULT_KDF = {
  algorithm: 'scrypt',
  N: 2 ** 17,
  r: 8,
  p: 1,
} as const;

const hexSchema = z.string().regex(/^[0-9a-f]*$/);

export const wrappedKeySchema = z.object({
  version: z.literal(1),
  // Part of the authenticated data. New keys are always 'password'; 'pin' is
  // only read so locks set up before PINs were removed still open.
  mode: z.enum(['password', 'pin']),
  kdf: z.object({
    algorithm: z.literal('scrypt'),
    N: z
      .number()
      .int()
      .min(2 ** 14),
    r: z.number().int().min(1).max(32),
    p: z.number().int().min(1).max(16),
    salt: hexSchema,
  }),
  cipher: z.literal('aes-256-gcm'),
  iv: hexSchema,
  tag: hexSchema,
  data: hexSchema,
});

export type WrappedKey = z.infer<typeof wrappedKeySchema>;

const kdfSchema = wrappedKeySchema.shape.kdf;

export const verifierSchema = z.object({
  kdf: kdfSchema,
  hash: hexSchema,
});

/** A hash that can check a secret without being able to decrypt anything. */
export type Verifier = z.infer<typeof verifierSchema>;

export class WrongSecretError extends Error {
  override name = 'WrongSecretError';
}

export function validateSecret(
  secret: string
): 'ok' | 'too-short' | 'too-long' {
  if (secret.length > MAX_SECRET_LENGTH) {
    return 'too-long';
  }
  return secret.length >= MIN_PASSWORD_LENGTH ? 'ok' : 'too-short';
}

function deriveKey(
  secret: string,
  kdf: WrappedKey['kdf']
): Promise<Buffer<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    scrypt(
      Buffer.from(secret.normalize('NFKC'), 'utf8'),
      Buffer.from(kdf.salt, 'hex'),
      32,
      {
        N: kdf.N,
        r: kdf.r,
        p: kdf.p,
        // scrypt needs 128 * N * r * p bytes, plus some headroom
        maxmem: 256 * kdf.N * kdf.r * kdf.p,
      },
      (error, derived) => {
        if (error) {
          reject(error);
        } else {
          resolve(derived);
        }
      }
    );
  });
}

// Binds the KDF parameters and mode to the ciphertext so they can't be
// weakened by editing config.json.
function getAdditionalData(wrapped: Omit<WrappedKey, 'iv' | 'tag' | 'data'>) {
  return Buffer.from(
    JSON.stringify([wrapped.version, wrapped.mode, wrapped.kdf]),
    'utf8'
  );
}

export async function wrapKey(
  secret: string,
  plaintextKey: string
): Promise<WrappedKey> {
  const header = {
    version: 1 as const,
    mode: 'password' as const,
    kdf: newKdf(),
    cipher: 'aes-256-gcm' as const,
  };

  const key = await deriveKey(secret, header.kdf);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(getAdditionalData(header));
  const data = Buffer.concat([
    cipher.update(plaintextKey, 'utf8'),
    cipher.final(),
  ]);
  key.fill(0);

  return {
    ...header,
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    data: data.toString('hex'),
  };
}

export async function unwrapKey(
  secret: string,
  wrapped: WrappedKey
): Promise<string> {
  const key = await deriveKey(secret, wrapped.kdf);
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(wrapped.iv, 'hex')
    );
    decipher.setAAD(getAdditionalData(wrapped));
    decipher.setAuthTag(Buffer.from(wrapped.tag, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(wrapped.data, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new WrongSecretError('Wrong password');
  } finally {
    key.fill(0);
  }
}

function newKdf(): WrappedKey['kdf'] {
  return { ...DEFAULT_KDF, salt: randomBytes(16).toString('hex') };
}

export async function createVerifier(secret: string): Promise<Verifier> {
  const kdf = newKdf();
  const hash = await deriveKey(secret, kdf);
  return { kdf, hash: hash.toString('hex') };
}

export async function checkVerifier(
  secret: string,
  verifier: Verifier
): Promise<boolean> {
  const hash = await deriveKey(secret, verifier.kdf);
  const expected = Buffer.from(verifier.hash, 'hex');
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}

/**
 * Runs the KDF once and throws the result away, so a wrong guess takes the
 * same time whether or not a duress secret is configured.
 */
export async function burnKdfTime(secret: string): Promise<void> {
  await deriveKey(secret, newKdf());
}

/** Key for encrypting settings files, derived from the SQL key. */
export function deriveSettingsKey(sqlKey: string): Buffer<ArrayBuffer> {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(sqlKey, 'hex'),
      Buffer.alloc(0),
      'noise-settings-v1',
      32
    )
  );
}

const sealedSchema = z.object({
  iv: hexSchema,
  tag: hexSchema,
  data: hexSchema,
});

/** AES-256-GCM under a key we already have, no KDF. */
export type Sealed = z.infer<typeof sealedSchema>;

export function sealWithKey(
  key: Buffer<ArrayBuffer>,
  plaintext: string
): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return {
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    data: data.toString('hex'),
  };
}

function unsealWithKey(key: Buffer<ArrayBuffer>, sealed: Sealed): string {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(sealed.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(sealed.tag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(sealed.data, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * Key that seals the selective duress key under the SQL key, so a rekey
 * with the real password can re-encrypt the new SQL key for it.
 */
function deriveDuressSealKey(sqlKey: string): Buffer<ArrayBuffer> {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(sqlKey, 'hex'),
      Buffer.alloc(0),
      'noise-duress-v1',
      32
    )
  );
}

// Selective duress: the duress password deletes `chats` and then unlocks
// like the real one. It unwraps a random duress key, which holds a copy of
// the SQL key. The duress key is also sealed under the SQL key, so a rekey
// (which only the real password starts) can re-encrypt the new SQL key for
// it.
export const duressUnlockSchema = z.object({
  wrapped: wrappedKeySchema,
  sealedDuressKey: sealedSchema,
  sqlKey: sealedSchema,
  // Set while a database rekey is in progress: the new SQL key
  next: sealedSchema.optional(),
  chats: z.array(z.string().min(1).max(100)).min(1).max(MAX_DURESS_CHATS),
});

export type DuressUnlock = z.infer<typeof duressUnlockSchema>;

export function getDuressKey(
  duress: DuressUnlock,
  sqlKey: string
): Buffer<ArrayBuffer> {
  return Buffer.from(
    unsealWithKey(deriveDuressSealKey(sqlKey), duress.sealedDuressKey),
    'hex'
  );
}

export function createDuressUnlock(
  wrapped: DuressUnlock['wrapped'],
  duressKey: Buffer<ArrayBuffer>,
  sqlKey: string,
  chats: DuressUnlock['chats']
): DuressUnlock {
  return {
    wrapped,
    sealedDuressKey: sealWithKey(
      deriveDuressSealKey(sqlKey),
      duressKey.toString('hex')
    ),
    sqlKey: sealWithKey(duressKey, sqlKey),
    chats,
  };
}

/**
 * The SQL keys the duress password holds (the current one and, during a
 * rekey, the next), or undefined if `secret` isn't the duress password.
 */
export async function openDuressKeys(
  secret: string,
  duress: DuressUnlock
): Promise<ReadonlyArray<string> | undefined> {
  let duressKey: Buffer<ArrayBuffer>;
  try {
    duressKey = Buffer.from(await unwrapKey(secret, duress.wrapped), 'hex');
  } catch (error) {
    if (error instanceof WrongSecretError) {
      return undefined;
    }
    throw error;
  }
  const keys = [duress.sqlKey, duress.next]
    .filter(sealed => sealed != null)
    .map(sealed => unsealWithKey(duressKey, sealed));
  duressKey.fill(0);
  return keys;
}

export async function isDuressSecret(
  secret: string,
  duress: DuressUnlock
): Promise<boolean> {
  try {
    await unwrapKey(secret, duress.wrapped);
    return true;
  } catch (error) {
    if (error instanceof WrongSecretError) {
      return false;
    }
    throw error;
  }
}

/** Moves the duress copy from `oldKey` to `newKey` once a rekey is done. */
export function rekeyDuress(
  duress: DuressUnlock,
  oldKey: string,
  newKey: string
): DuressUnlock {
  return createDuressUnlock(
    duress.wrapped,
    getDuressKey(duress, oldKey),
    newKey,
    duress.chats
  );
}
