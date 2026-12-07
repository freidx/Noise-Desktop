// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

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
