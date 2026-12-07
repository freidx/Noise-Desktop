// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { ipcRenderer } from 'electron';

import type {
  AppLockMode,
  AppLockOptions,
  AppLockResult,
  AppLockStatus,
} from '../types/AppLock.std.ts';

export const appLockClient = {
  getStatus: (): Promise<AppLockStatus> =>
    ipcRenderer.invoke('app-lock:get-status'),
  enable: (mode: AppLockMode, secret: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:enable', mode, secret),
  change: (
    current: string,
    mode: AppLockMode,
    secret: string
  ): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:change', current, mode, secret),
  disable: (current: string): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:disable', current),
  /** Pass `null` to remove the duress secret. */
  setDuress: (current: string, duress: string | null): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-duress', current, duress),
  setOptions: (options: AppLockOptions): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:set-options', options),
  lockNow: (): Promise<AppLockResult> =>
    ipcRenderer.invoke('app-lock:lock-now'),
};
