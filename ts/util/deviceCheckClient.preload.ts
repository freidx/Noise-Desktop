// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// TODO: Move these IPC calls into phase0-sandbox.sandbox.ts like upstream's
// oxlint-disable signal-desktop/enforce-file-suffix
import { ipcRenderer } from 'electron';

import type { DeviceCheckReport } from '../types/DeviceCheck.std.ts';

export const deviceCheckClient = {
  run: (): Promise<DeviceCheckReport> => ipcRenderer.invoke('device-check:run'),
};
