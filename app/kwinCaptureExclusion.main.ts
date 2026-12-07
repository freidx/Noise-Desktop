// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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

const queue = new PQueue({ concurrency: 1 });
let isLoaded = false;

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
  return `
const pid = ${process.pid};
function apply(window) {
  if (window.pid === pid) {
    window.excludeFromCapture = ${exclude};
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

export async function setKWinCaptureExclusion(exclude: boolean): Promise<void> {
  try {
    await queue.add(() => apply(exclude));
  } catch (error) {
    log.warn(
      'Failed to update KWin capture exclusion',
      Errors.toLogFormat(error)
    );
  }
}

export async function clearKWinCaptureExclusion(): Promise<void> {
  try {
    await queue.add(async () => {
      if (isLoaded) {
        await unload();
      }
    });
  } catch (error) {
    log.warn('Failed to unload KWin script', Errors.toLogFormat(error));
  }
}
