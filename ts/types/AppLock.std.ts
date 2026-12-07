// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

export type AppLockMode = 'password' | 'pin';

export const MIN_PASSWORD_LENGTH = 8;
export const MIN_PIN_LENGTH = 6;
export const MAX_SECRET_LENGTH = 1024;

/** 0 means never */
export const AUTO_LOCK_MINUTES_OPTIONS: ReadonlyArray<number> = [
  0, 1, 5, 15, 30, 60, 240,
];

/** 0 means never */
export const WIPE_AFTER_ATTEMPTS_OPTIONS: ReadonlyArray<number> = [
  0, 5, 10, 15, 20, 30,
];

export type AppLockStatus = Readonly<{
  enabled: boolean;
  mode: AppLockMode | undefined;
  autoLockMinutes: number;
  lockOnScreenLock: boolean;
  wipeAfterAttempts: number;
  hasDuress: boolean;
  isKeyringSealed: boolean;
  isKeyringAvailable: boolean;
}>;

export type AppLockOptions = Readonly<{
  autoLockMinutes?: number;
  lockOnScreenLock?: boolean;
  wipeAfterAttempts?: number;
}>;

export type AppLockError =
  | 'wrong-secret'
  | 'rate-limited'
  | 'same-as-duress'
  | 'same-as-real'
  | 'invalid'
  | 'failed';

export type AppLockResult =
  | Readonly<{ ok: true; restarting?: boolean }>
  | Readonly<{
      ok: false;
      error: AppLockError;
      retryAfterMs?: number;
      /** Set when wipe-after-attempts is on */
      attemptsRemaining?: number;
    }>;
