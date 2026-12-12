// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ipcMain as ipc, shell } from 'electron';
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import type {
  UserPluginFile,
  UserPluginFiles,
} from '../ts/plugins/types.std.ts';

const log = createLogger('plugins');

// Plugins are small scripts; anything this big isn't one
const MAX_PLUGIN_SIZE = 1024 * 1024;

async function readPluginFile(
  dir: string,
  file: string
): Promise<UserPluginFile> {
  const path = join(dir, file);
  try {
    const { size } = await stat(path);
    if (size > MAX_PLUGIN_SIZE) {
      return { file, path, error: `Larger than ${MAX_PLUGIN_SIZE} bytes` };
    }
    return { file, path, code: await readFile(path, 'utf8') };
  } catch (error) {
    return { file, path, error: Errors.toLogFormat(error) };
  }
}

/**
 * The renderer reads user plugins through here, so the plugin loader needs no
 * file system access of its own.
 */
export function installPluginHandlers(
  deps: Readonly<{
    getMainWindow: () => BrowserWindow | undefined;
    userDataPath: string;
  }>
): void {
  const dir = join(deps.userDataPath, 'plugins');
  const isMainWindow = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    event.sender === deps.getMainWindow()?.webContents;

  ipc.handle(
    'plugins:read-user-files',
    async (event): Promise<UserPluginFiles> => {
      if (!isMainWindow(event)) {
        log.warn('plugins:read-user-files: ignoring unexpected sender');
        return { disabled: true, files: [] };
      }
      if (process.env.NOISE_DISABLE_PLUGINS) {
        return { disabled: true, files: [] };
      }

      await mkdir(dir, { recursive: true });
      const entries = await readdir(dir, { withFileTypes: true });
      const files = entries
        .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
        .map(entry => entry.name)
        .sort();
      return {
        disabled: false,
        files: await Promise.all(files.map(file => readPluginFile(dir, file))),
      };
    }
  );

  ipc.on('plugins:open-folder', async event => {
    if (!isMainWindow(event)) {
      log.warn('plugins:open-folder: ignoring unexpected sender');
      return;
    }
    await mkdir(dir, { recursive: true });
    const error = await shell.openPath(dir);
    if (error) {
      log.warn(`plugins:open-folder: ${error}`);
    }
  });
}
