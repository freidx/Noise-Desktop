// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// TODO: Move these IPC calls into phase0-sandbox.sandbox.ts like upstream's
// oxlint-disable signal-desktop/enforce-file-suffix
import { ipcRenderer } from 'electron';

import type { ProxyResult, ProxySettings } from '../types/Proxy.std.ts';

export const proxyClient = {
  getSettings: (): Promise<ProxySettings> =>
    ipcRenderer.invoke('proxy:get-settings'),
  test: (settings: ProxySettings): Promise<ProxyResult> =>
    ipcRenderer.invoke('proxy:test', settings),
  /** Restarts the app on success */
  save: (settings: ProxySettings): Promise<ProxyResult> =>
    ipcRenderer.invoke('proxy:save', settings),
};
