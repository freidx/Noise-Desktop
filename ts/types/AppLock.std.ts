// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_SECRET_LENGTH = 1024;

/** 0 means never */
export const AUTO_LOCK_MINUTES_OPTIONS: ReadonlyArray<number> = [
  0, 1, 5, 15, 30, 60, 240,
];

/** Chats a selective duress password can delete */
export const MAX_DURESS_CHATS = 500;

/** 0 means never */
export const WIPE_AFTER_ATTEMPTS_OPTIONS: ReadonlyArray<number> = [
  0, 5, 10, 15, 20, 30,
];

export type AppLockStatus = Readonly<{
  enabled: boolean;
  autoLockMinutes: number;
  lockOnScreenLock: boolean;
  wipeAfterAttempts: number;
  hasDuress: boolean;
  /** The duress password deletes chosen chats and unlocks */
  duressDeletesChats: boolean;
  hasRemoteLock: boolean;
  hasRemoteWipe: boolean;
  wipeBackups: boolean;
  isKeyringSealed: boolean;
  isKeyringAvailable: boolean;
  /** This unlock's rekey failed, so the previous database key still works */
  rekeyFailed: boolean;
}>;

export type RemotePhraseKind = 'lock' | 'wipe';

/**
 * Phrases sent to Note to Self from a phone, where keyboards capitalize and
 * add spaces on their own, so case and spacing are ignored.
 */
export function normalizeRemotePhrase(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export type AppLockOptions = Readonly<{
  autoLockMinutes?: number;
  lockOnScreenLock?: boolean;
}>;

export type AppLockError =
  | 'wrong-secret'
  | 'rate-limited'
  | 'same-as-duress'
  | 'same-as-real'
  | 'same-as-other-phrase'
  | 'same-as-phrase'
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
