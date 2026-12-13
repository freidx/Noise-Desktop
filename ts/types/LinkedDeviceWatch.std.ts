// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

export type WatchedDevice = Readonly<{
  id: number;
  /** `${id}.${registrationId}`, so a re-link under the same id is new */
  key: string;
  name: string | null;
  createdAt: number | null;
  lastSeenAt: number;
  isPhone: boolean;
  isThisDevice: boolean;
  /** Seen and confirmed by the user before */
  isKnown: boolean;
}>;
