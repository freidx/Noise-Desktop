// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import SQL from '@signalapp/sqlcipher';

const HEX_KEY = /^[0-9a-f]{64}$/i;

function open(filePath: string, key: string): SQL {
  if (!HEX_KEY.test(key)) {
    throw new Error('rekey: invalid key');
  }
  const db = new SQL(filePath);
  try {
    // https://www.zetetic.net/sqlcipher/sqlcipher-api/#key
    db.pragma(`key = "x'${key}'"`);
    // Reading the schema fails if the key is wrong
    db.pragma('schema_version', { simple: true });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Returns true if `key` opens the database at `filePath`. */
export function isDatabaseKey(filePath: string, key: string): boolean {
  try {
    open(filePath, key).close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-encrypts the database with `newKey`. Must only be called while no other
 * connection has the database open.
 */
export function rekeyDatabase(
  filePath: string,
  oldKey: string,
  newKey: string
): void {
  if (!HEX_KEY.test(newKey)) {
    throw new Error('rekey: invalid new key');
  }

  const db = open(filePath, oldKey);
  try {
    // Fold the WAL into the main file and leave WAL mode, so the rekey covers
    // every page; the app switches back to WAL when it opens the database.
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.pragma('journal_mode = DELETE');
    // https://www.zetetic.net/sqlcipher/sqlcipher-api/#rekey
    db.pragma(`rekey = "x'${newKey}'"`);
  } finally {
    db.close();
  }

  if (!isDatabaseKey(filePath, newKey)) {
    throw new Error('rekey: database does not open with the new key');
  }
}
