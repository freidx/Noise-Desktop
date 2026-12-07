// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { contextBridge, ipcRenderer } from 'electron';
import { MinimalSignalContext } from '../minimalContext.sandbox.ts';
import { drop } from '../../util/drop.std.ts';
import type { AppLockResult } from '../../types/AppLock.std.ts';

const params = new URLSearchParams(document.location.search);
const mode = params.get('mode') === 'pin' ? 'pin' : 'password';

const Signal = {
  UnlockWindowProps: {
    mode,
    unlock: (secret: string): Promise<AppLockResult> =>
      ipcRenderer.invoke('app-lock:unlock', secret),
    // Closing the unlock window quits the app
    quit: () => drop(MinimalSignalContext.executeMenuRole('close')),
  },
};
contextBridge.exposeInMainWorld('Signal', Signal);
contextBridge.exposeInMainWorld('SignalContext', MinimalSignalContext);
