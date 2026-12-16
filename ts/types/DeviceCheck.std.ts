// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

export type DeviceCheckId =
  | 'appLock'
  | 'keyring'
  | 'diskEncryption'
  | 'swap'
  | 'hibernation'
  | 'coreDumps'
  | 'displayServer'
  | 'sandbox'
  | 'ptrace'
  | 'autoLogin'
  | 'screenLock'
  | 'clipboardHistory'
  | 'fileIndexing'
  | 'thumbnails'
  | 'recentFiles';

export type DeviceCheckStatus = 'ok' | 'warning' | 'unknown';

/**
 * `reason` picks the explanation shown under each check, e.g.
 * `icu:DeviceCheck__swap--zram`.
 */
export type DeviceCheckResult = Readonly<{
  id: DeviceCheckId;
  status: DeviceCheckStatus;
  reason: string;
}>;

export type DeviceCheckReport =
  | Readonly<{ supported: false }>
  | Readonly<{ supported: true; results: ReadonlyArray<DeviceCheckResult> }>;
