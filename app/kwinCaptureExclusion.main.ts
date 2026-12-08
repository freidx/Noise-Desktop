// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { app } from 'electron';
import PQueue from 'p-queue';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';

const log = createLogger('kwinCaptureExclusion');

const execFileAsync = promisify(execFile);

// Electron's setContentProtection() is a no-op on Linux. KWin (Plasma 6.6+)
// has a per-window "Hide from Screencast" flag but no client-facing API for
// it, so we load a KWin script over D-Bus that sets the flag on our windows.
const PLUGIN_NAME = 'noise-capture-exclusion';

// How often to check that nothing has unloaded the script
const POLL_INTERVAL = 5 * 1000;
const RESTART_DELAY = 10 * 1000;

// KWin scripts can't call org.freedesktop.Notifications (callDBus can't
// produce its argument types) and calls to KWin's own service never reach
// the bus. So the script reports by asking the bus daemon about one of these
// names, which we watch for with dbus-monitor. Any session client could send
// the same call; the worst it can do is show a false warning.
const OFF_NAME = `org.noise.CaptureOff.p${process.pid}`;
const RESTORED_NAME = `org.noise.CaptureRestored.p${process.pid}`;

export type CaptureAlert = 'off' | 'restored';

export type CaptureGuardOptions = Readonly<{
  /** Turn the flag back on when something clears it */
  keepOn: boolean;
}>;

const queue = new PQueue({ concurrency: 1 });
let isLoaded = false;
// What Noise wants; isLoaded is what KWin has. The poll reconciles the two.
let wantExclude = false;
let hasLoggedRetryFailure = false;
let guard: CaptureGuardOptions = { keepOn: true };
let onAlert: ((alert: CaptureAlert) => void) | undefined;
let monitor: ChildProcess | undefined;
let pollTimer: NodeJS.Timeout | undefined;
let isQuitting = false;

function callKWin(
  objectPath: string,
  method: string,
  ...args: Array<string>
): Promise<{ stdout: string }> {
  return execFileAsync('dbus-send', [
    '--session',
    '--print-reply',
    '--dest=org.kde.KWin',
    objectPath,
    method,
    ...args,
  ]);
}

function getScript(exclude: boolean): string {
  const watch = exclude
    ? `
function report(name) {
  callDBus('org.freedesktop.DBus', '/org/freedesktop/DBus',
    'org.freedesktop.DBus', 'NameHasOwner', name);
}
function watch(window) {
  if (!window.excludeFromCaptureChanged) {
    return;
  }
  window.excludeFromCaptureChanged.connect(() => {
    if (window.excludeFromCapture) {
      return;
    }
    if (${guard.keepOn}) {
      window.excludeFromCapture = true;
      report(${JSON.stringify(RESTORED_NAME)});
    } else {
      report(${JSON.stringify(OFF_NAME)});
    }
  });
}
`
    : '';
  return `
const pid = ${process.pid};
${watch}
function apply(window) {
  if (window.pid === pid) {
    window.excludeFromCapture = ${exclude};
    ${exclude ? 'watch(window);' : ''}
  }
}
workspace.windowList().forEach(apply);
${exclude ? 'workspace.windowAdded.connect(apply);' : ''}
`;
}

async function unload(): Promise<void> {
  await callKWin(
    '/Scripting',
    'org.kde.kwin.Scripting.unloadScript',
    `string:${PLUGIN_NAME}`
  );
  isLoaded = false;
}

async function isScriptLoaded(): Promise<boolean> {
  const { stdout } = await callKWin(
    '/Scripting',
    'org.kde.kwin.Scripting.isScriptLoaded',
    `string:${PLUGIN_NAME}`
  );
  return stdout.includes('boolean true');
}

async function apply(exclude: boolean): Promise<void> {
  // Always unload first: a copy left behind by a crash or a quick restart
  // makes loadScript fail. Unloading a script that isn't loaded is a no-op.
  await unload();

  const scriptPath = join(app.getPath('userData'), `${PLUGIN_NAME}.js`);
  await writeFile(scriptPath, getScript(exclude));

  const { stdout } = await callKWin(
    '/Scripting',
    'org.kde.kwin.Scripting.loadScript',
    `string:${scriptPath}`,
    `string:${PLUGIN_NAME}`
  );
  const id = stdout.match(/int32 (-?\d+)/)?.[1];
  if (id == null || id === '-1') {
    throw new Error(`loadScript failed: ${stdout.trim()}`);
  }
  isLoaded = true;

  await callKWin(`/Scripting/Script${id}`, 'org.kde.kwin.Script.run');
  log.info(`${exclude ? 'Excluded' : 'Included'} windows in screen capture`);
}

function report(alert: CaptureAlert): void {
  log.warn(
    alert === 'restored'
      ? 'Screen capture exclusion was turned off; turned it back on'
      : 'Screen capture exclusion was turned off'
  );
  onAlert?.(alert);
}

async function checkStillLoaded(): Promise<void> {
  if (!wantExclude || (isLoaded && (await isScriptLoaded()))) {
    return;
  }

  if (!isLoaded) {
    // Loading failed earlier, e.g. KWin still had the previous instance's
    // script right after a restart. Retry quietly; nothing was turned off.
    try {
      await apply(true);
      hasLoggedRetryFailure = false;
    } catch (error) {
      if (!hasLoggedRetryFailure) {
        hasLoggedRetryFailure = true;
        log.warn('Retrying KWin script failed', Errors.toLogFormat(error));
      }
    }
    return;
  }

  // Something unloaded our script
  isLoaded = false;
  if (guard.keepOn) {
    await apply(true);
    report('restored');
  } else {
    wantExclude = false;
    // Nothing left to watch until the setting is applied again
    stopWatching();
    report('off');
  }
}

function startMonitor(): void {
  const child = spawn(
    'dbus-monitor',
    [
      '--session',
      ...[OFF_NAME, RESTORED_NAME].map(
        name =>
          `type='method_call',interface='org.freedesktop.DBus',member='NameHasOwner',arg0='${name}'`
      ),
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  monitor = child;

  createInterface({ input: child.stdout }).on('line', line => {
    const name = line.trim().match(/^string "(.*)"$/)?.[1];
    if (name === OFF_NAME) {
      report('off');
    } else if (name === RESTORED_NAME) {
      report('restored');
    }
  });

  child.on('error', error => {
    log.warn('Could not start dbus-monitor', Errors.toLogFormat(error));
    monitor = undefined;
  });
  child.on('exit', code => {
    if (monitor !== child || isQuitting) {
      return;
    }
    monitor = undefined;
    log.warn(`dbus-monitor exited (${code}), restarting`);
    setTimeout(() => {
      if (!isQuitting && !monitor && wantExclude) {
        startMonitor();
      }
    }, RESTART_DELAY);
  });
}

function startWatching(): void {
  if (!monitor) {
    startMonitor();
  }
  pollTimer ??= setInterval(async () => {
    try {
      await queue.add(checkStillLoaded);
    } catch (error) {
      log.warn('Failed to check KWin script', Errors.toLogFormat(error));
    }
  }, POLL_INTERVAL);
}

function stopWatching(): void {
  clearInterval(pollTimer);
  pollTimer = undefined;
  const child = monitor;
  monitor = undefined;
  child?.kill();
}

app.once('will-quit', () => {
  isQuitting = true;
  stopWatching();
});

/** Called when screen capture exclusion is turned off from outside Noise. */
export function onKWinCaptureAlert(
  callback: (alert: CaptureAlert) => void
): void {
  onAlert = callback;
}

export async function setKWinCaptureExclusion(
  exclude: boolean,
  options: CaptureGuardOptions
): Promise<void> {
  guard = options;
  wantExclude = exclude;
  try {
    await queue.add(() => apply(exclude));
  } catch (error) {
    log.warn(
      'Failed to update KWin capture exclusion',
      Errors.toLogFormat(error)
    );
  }
  // Keep watching even if loading failed, so the poll retries it
  if (exclude) {
    startWatching();
  } else {
    stopWatching();
  }
}

export async function clearKWinCaptureExclusion(): Promise<void> {
  stopWatching();
  try {
    await queue.add(async () => {
      wantExclude = false;
      if (isLoaded) {
        await unload();
      }
    });
  } catch (error) {
    log.warn('Failed to unload KWin script', Errors.toLogFormat(error));
  }
}
