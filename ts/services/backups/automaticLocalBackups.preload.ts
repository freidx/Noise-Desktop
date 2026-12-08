// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../../logging/log.std.ts';
import * as Errors from '../../types/errors.std.ts';
import { STORAGE_KEY_DEFAULTS } from '../../types/StorageKeys.std.ts';
import { DAY, HOUR, MINUTE } from '../../util/durations/constants.std.ts';
import { drop } from '../../util/drop.std.ts';
import { itemStorage } from '../../textsecure/Storage.preload.ts';
import { backupsService } from './index.preload.ts';

const log = createLogger('automaticLocalBackups');

// Let startup (message processing, attachment downloads) settle first
const FIRST_CHECK_DELAY = 5 * MINUTE;
const CHECK_INTERVAL = HOUR;
// A daily backup shouldn't drift by up to an hour every day
const SCHEDULE_SLACK = CHECK_INTERVAL;
const RETRY_DELAY = 6 * HOUR;

let isStarted = false;
let isRunning = false;
let lastFailureAt = 0;

/** Exports a local backup in the background whenever the interval is up. */
export function startAutomaticLocalBackups(): void {
  if (isStarted) {
    return;
  }
  isStarted = true;
  setTimeout(() => {
    drop(check());
    setInterval(() => drop(check()), CHECK_INTERVAL);
  }, FIRST_CHECK_DELAY);
}

async function check(): Promise<void> {
  const intervalDays = itemStorage.get(
    'noise-local-backup-interval-days',
    STORAGE_KEY_DEFAULTS['noise-local-backup-interval-days']
  );
  const backupsBaseDir = itemStorage.get('localBackupFolder');
  // Set once the recovery key was confirmed, which finishes setup
  const isSetUp = itemStorage.get('backupKeyViewedHash') != null;
  if (intervalDays <= 0 || !backupsBaseDir || !isSetUp || isRunning) {
    return;
  }

  const now = Date.now();
  const lastBackupAt = itemStorage.get('lastLocalBackup')?.timestamp ?? 0;
  if (
    now - lastBackupAt < intervalDays * DAY - SCHEDULE_SLACK ||
    now - lastFailureAt < RETRY_DELAY
  ) {
    return;
  }

  isRunning = true;
  log.info('starting');
  try {
    const { snapshotDir } = await backupsService.exportLocalBackup({
      backupsBaseDir,
      abortSignal: new AbortController().signal,
      onProgress: () => undefined,
    });
    // The folder may have changed or been turned off while exporting
    if (itemStorage.get('localBackupFolder') === backupsBaseDir) {
      await itemStorage.put('lastLocalBackup', {
        timestamp: Date.now(),
        backupsFolder: backupsBaseDir,
        snapshotDir,
      });
    }
    lastFailureAt = 0;
    log.info('done');
  } catch (error) {
    lastFailureAt = Date.now();
    log.warn('failed', Errors.toLogFormat(error));
  } finally {
    isRunning = false;
  }
}
