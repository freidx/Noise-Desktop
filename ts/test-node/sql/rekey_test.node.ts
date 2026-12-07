// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert } from 'chai';
import SQL from '@signalapp/sqlcipher';

import { isDatabaseKey, rekeyDatabase } from '../../sql/rekey.node.ts';

const OLD_KEY = 'a'.repeat(64);
const NEW_KEY = 'b'.repeat(64);

describe('sql/rekey', () => {
  let dir: string;
  let filePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'noise-rekey-'));
    filePath = join(dir, 'db.sqlite');

    const db = new SQL(filePath);
    db.pragma(`key = "x'${OLD_KEY}'"`);
    db.pragma('journal_mode = WAL');
    db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('hello');");
    db.close();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('re-encrypts the database with the new key', () => {
    assert.isTrue(isDatabaseKey(filePath, OLD_KEY));

    rekeyDatabase(filePath, OLD_KEY, NEW_KEY);

    assert.isFalse(isDatabaseKey(filePath, OLD_KEY));
    assert.isTrue(isDatabaseKey(filePath, NEW_KEY));

    const db = new SQL(filePath);
    db.pragma(`key = "x'${NEW_KEY}'"`);
    const value = db.prepare('SELECT v FROM t', { pluck: true }).get();
    db.close();
    assert.strictEqual(value, 'hello');
  });

  it('throws on the wrong old key and leaves the database alone', () => {
    assert.throws(() => rekeyDatabase(filePath, NEW_KEY, NEW_KEY));
    assert.isTrue(isDatabaseKey(filePath, OLD_KEY));
  });
});
