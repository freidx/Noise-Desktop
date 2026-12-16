// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// TODO: Move these IPC calls into phase0-sandbox.sandbox.ts like upstream's
// oxlint-disable signal-desktop/enforce-file-suffix
import { ipcRenderer } from 'electron';

import type {
  AppLockOptions,
  AppLockResult,
  AppLockStatus,
  RemotePhraseKind,
} from '../types/AppLock.std.ts';

export const appLockClient = {
  getStatus: (): Promise<AppLockStatus> =>
    ipcRenderer.invoke('app-lock:get-status'),
  enable: (secret: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:enable', secret),
  change: (current: string, secret: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:change', current, secret),
  disable: (current: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:disable', current),
  /**
   * Pass `null` to remove the duress secret. With `chats`, it deletes them
   * and unlocks instead of erasing everything.
   */
  setDuress: (
    current: string,
    duress: string | null,
    chats?: ReadonlyArray<string>
  ): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-duress', current, duress, chats),
  /** Chats to delete after a selective duress unlock; empty otherwise. */
  getDuressChats: (): Promise<ReadonlyArray<string>> =>
    ipcRenderer.invoke('app-lock:duress-chats'),
  setWipeAfter: (current: string, attempts: number): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-wipe-after', current, attempts),
  setWipeBackups: (current: string, enabled: boolean): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-wipe-backups', current, enabled),
  /** Pass `null` to remove the phrase. */
  setRemotePhrase: (
    current: string,
    kind: RemotePhraseKind,
    phrase: string | null
  ): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-remote-phrase', current, kind, phrase),
  /** Locks or wipes if `text` is a remote phrase. */
  runRemotePhrase: (text: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:remote-phrase', text),
  /** Pass `null` when local backups are turned off. */
  setBackupFolder: (folder: string | null): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-backup-folder', folder),
  setOptions: (options: AppLockOptions): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-options', options),
  verify: (current: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:verify', current),
  lockNow: (): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:lock-now'),
  onLocking: (handler: () => void): void => {
    ipcRenderer.on('app-lock:locking', handler);
  },
  /** Main asks for this before a remote erase and waits for the reply. */
  onUnlinkRequest: (handler: () => Promise<void>): void => {
    ipcRenderer.on('app-lock:unlink', async () => {
      try {
        await handler();
      } finally {
        ipcRenderer.send('app-lock:unlinked');
      }
    });
  },
};
