// Copyright 2018 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import { app } from 'electron';
import lodash from 'lodash';
import lodashFp from 'lodash/fp.js';
import { sync as writeFileSync } from 'write-file-atomic';

import type { ConfigType } from './base_config.node.ts';
import { start } from './base_config.node.ts';
import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import { deriveSettingsKey } from '../ts/util/appLockCrypto.node.ts';
import * as userConfig from './user_config.main.ts';

const log = createLogger('ephemeral_config');

const userDataPath = app.getPath('userData');
const targetPath = join(userDataPath, 'ephemeral.json');
// Used instead of ephemeral.json while the app lock is enabled, so settings
// like custom CSS, theme and locale can't be read (or used to fingerprint the
// user) without the password.
const encryptedPath = join(userDataPath, 'ephemeral.enc');

const plainConfig = start({
  name: 'ephemeral',
  targetPath,
  throwOnFilesystemErrors: false,
});

type Values = Record<string, unknown>;

type EncryptedState = { key: Buffer<ArrayBuffer>; values: Values };

let encrypted: EncryptedState | undefined;
// Writes made before unlocking (mostly defaults); dropped on unlock. Locked
// mode follows the app lock config, not whether ephemeral.enc exists, so
// deleting that file can't make us fall back to a planted ephemeral.json.
// With the lock off, a leftover ephemeral.enc is moved back by
// recoverEncryptedSettings.
let lockedValues: Values | undefined =
  userConfig.get('noiseAppLock') != null ? Object.create(null) : undefined;

function encrypt(key: Buffer<ArrayBuffer>, values: Values): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(values), 'utf8'),
    cipher.final(),
  ]);
  return JSON.stringify({
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    data: data.toString('hex'),
  });
}

function decrypt(key: Buffer<ArrayBuffer>, file: string): Values {
  const { iv, tag, data } = JSON.parse(file);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(String(iv), 'hex')
  );
  decipher.setAuthTag(Buffer.from(String(tag), 'hex'));
  return JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(String(data), 'hex')),
      decipher.final(),
    ]).toString('utf8')
  );
}

function writeEncrypted(state: EncryptedState): void {
  try {
    writeFileSync(encryptedPath, encrypt(state.key, state.values), 'utf8');
  } catch (error) {
    log.warn('Failed to save encrypted settings', Errors.toLogFormat(error));
  }
}

function removeFile(path: string): void {
  try {
    unlinkSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      log.warn(`Failed to remove ${path}`, Errors.toLogFormat(error));
    }
  }
}

function currentValues(): Values {
  if (encrypted) {
    return encrypted.values;
  }
  if (lockedValues) {
    return lockedValues;
  }
  return { ...plainConfig._getCachedValue() };
}

export const ephemeralConfig: ConfigType = {
  get(keyPath) {
    return lodash.get(currentValues(), keyPath);
  },
  set(keyPath, value) {
    if (encrypted) {
      encrypted.values = lodashFp.set(keyPath, value, encrypted.values);
      writeEncrypted(encrypted);
    } else if (lockedValues) {
      lockedValues = lodashFp.set(keyPath, value, lockedValues);
    } else {
      plainConfig.set(keyPath, value);
    }
  },
  remove() {
    plainConfig.remove();
    removeFile(encryptedPath);
    encrypted = undefined;
    lockedValues = undefined;
  },
  _getCachedValue: () => currentValues(),
};

export function isEncrypted(): boolean {
  return encrypted != null || lockedValues != null;
}

/**
 * Decrypts the settings after unlocking. Tries each key in order, since a
 * crash during a database rekey can leave the file under the previous key.
 */
export function unlockSettings(sqlKeys: ReadonlyArray<string>): void {
  if (!lockedValues) {
    return;
  }
  let file: string;
  try {
    file = readFileSync(encryptedPath, 'utf8');
  } catch (error) {
    log.warn('Encrypted settings missing', Errors.toLogFormat(error));
    file = '';
  }

  const [currentKey] = sqlKeys;
  if (currentKey == null) {
    throw new Error('unlockSettings: no keys');
  }

  let values: Values | undefined;
  for (const sqlKey of sqlKeys) {
    try {
      values = decrypt(deriveSettingsKey(sqlKey), file);
      break;
    } catch {
      // Try the next key
    }
  }
  if (!values) {
    log.warn('Could not decrypt settings, starting with defaults');
  }

  lockedValues = undefined;
  encrypted = {
    key: deriveSettingsKey(currentKey),
    values: values ?? Object.create(null),
  };
  // Re-save so the file is under the current key
  writeEncrypted(encrypted);
  // Never used while locked, so anything here is stale or was planted
  if (existsSync(targetPath)) {
    plainConfig.remove();
  }
}

/** Moves the plaintext settings into the encrypted file. */
export function encryptSettings(sqlKey: string): void {
  const values = currentValues();
  encrypted = { key: deriveSettingsKey(sqlKey), values };
  lockedValues = undefined;
  writeEncrypted(encrypted);
  plainConfig.remove();
}

export function hasEncryptedSettings(): boolean {
  return existsSync(encryptedPath);
}

/**
 * Moves settings left in ephemeral.enc back into ephemeral.json, such as after
 * a crash while turning the app lock off. Only for when the lock is off.
 */
export function recoverEncryptedSettings(sqlKey: string): void {
  if (lockedValues || encrypted) {
    return;
  }
  const key = deriveSettingsKey(sqlKey);
  encrypted = {
    key,
    values: decrypt(key, readFileSync(encryptedPath, 'utf8')),
  };
  decryptSettings();
}

/**
 * Drops settings encrypted under a key that no longer exists, such as after
 * deleting all data from the database error dialog.
 */
export function removeEncryptedSettings(): void {
  removeFile(encryptedPath);
  encrypted = undefined;
}

/** Moves the encrypted settings back into ephemeral.json. */
export function decryptSettings(): void {
  if (!encrypted) {
    return;
  }
  const { values } = encrypted;
  encrypted = undefined;
  // Drop anything loaded from a stale ephemeral.json at startup
  for (const key of Object.keys(plainConfig._getCachedValue() ?? {})) {
    if (!Object.hasOwn(values, key)) {
      plainConfig.set(key, undefined);
    }
  }
  for (const [key, value] of Object.entries(values)) {
    plainConfig.set(key, value);
  }
  removeFile(encryptedPath);
}

export const get = ephemeralConfig.get.bind(ephemeralConfig);
export const remove = ephemeralConfig.remove.bind(ephemeralConfig);
export const set = ephemeralConfig.set.bind(ephemeralConfig);
