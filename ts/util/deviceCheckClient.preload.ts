// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { ipcRenderer } from 'electron';

import type { DeviceCheckReport } from '../types/DeviceCheck.std.ts';

export const deviceCheckClient = {
  run: (): Promise<DeviceCheckReport> => ipcRenderer.invoke('device-check:run'),
};
