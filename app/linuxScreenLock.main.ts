// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { app } from 'electron';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import {
  createScreenSaverParser,
  getScreenSaverMatchRules,
} from '../ts/util/screenSaverSignal.std.ts';

const log = createLogger('linuxScreenLock');

const RESTART_DELAY = 10 * 1000;

let child: ChildProcess | undefined;
let isQuitting = false;

function start(onLock: () => void): void {
  const monitor = spawn(
    'dbus-monitor',
    ['--session', ...getScreenSaverMatchRules()],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  child = monitor;

  const parse = createScreenSaverParser(() => {
    log.info('Screen locked');
    onLock();
  });
  createInterface({ input: monitor.stdout }).on('line', parse);

  monitor.on('error', error => {
    // Most likely dbus-monitor isn't installed; nothing to retry
    log.warn('Could not start dbus-monitor', Errors.toLogFormat(error));
    child = undefined;
  });
  monitor.on('exit', code => {
    if (child !== monitor || isQuitting) {
      return;
    }
    child = undefined;
    log.warn(`dbus-monitor exited (${code}), restarting`);
    setTimeout(() => {
      if (!isQuitting && !child) {
        start(onLock);
      }
    }, RESTART_DELAY);
  });
}

/**
 * Electron's powerMonitor never emits 'lock-screen' on Linux, so watch the
 * desktop's screen saver over D-Bus instead.
 */
export function watchLinuxScreenLock(onLock: () => void): void {
  if (process.platform !== 'linux' || child) {
    return;
  }
  app.once('will-quit', () => {
    isQuitting = true;
    child?.kill();
    child = undefined;
  });
  start(onLock);
}
