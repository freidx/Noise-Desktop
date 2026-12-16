// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments, max-classes-per-file */

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { app, ipcMain as ipc, powerMonitor } from 'electron';
import PQueue from 'p-queue';
import { z } from 'zod';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import { explodePromise } from '../ts/util/explodePromise.std.ts';
import {
  burnKdfTime,
  checkVerifier,
  createDuressUnlock,
  createVerifier,
  duressUnlockSchema,
  getDuressKey,
  isDuressSecret,
  openDuressKeys,
  rekeyDuress,
  sealWithKey,
  unwrapKey,
  validateSecret,
  verifierSchema,
  wrapKey,
  wrappedKeySchema,
  WrongSecretError,
} from '../ts/util/appLockCrypto.node.ts';
import type { DuressUnlock } from '../ts/util/appLockCrypto.node.ts';
import { isDatabaseKey, rekeyDatabase } from '../ts/sql/rekey.node.ts';
import { LOCAL_BACKUP_DIR_NAME } from '../ts/services/backups/util/localBackup.node.ts';
import type {
  AppLockOptions,
  AppLockResult,
  AppLockStatus,
  RemotePhraseKind,
} from '../ts/types/AppLock.std.ts';
import {
  AUTO_LOCK_MINUTES_OPTIONS,
  normalizeRemotePhrase,
  WIPE_AFTER_ATTEMPTS_OPTIONS,
} from '../ts/types/AppLock.std.ts';
import * as userConfig from './user_config.main.ts';
import { watchLinuxScreenLock } from './linuxScreenLock.main.ts';
import { sealProxyPassword } from './proxy.main.ts';
import {
  decryptSettings,
  encryptSettings,
  hasEncryptedSettings,
  recoverEncryptedSettings,
  unlockSettings,
} from './ephemeral_config.main.ts';

const log = createLogger('appLock');

// The duress password was used for a password-gated setting after a
// selective duress unlock. Reported as a plain failure, not a wrong password.
class DuressSessionError extends Error {}

const CONFIG_KEY = 'noiseAppLock';
const AUTO_LOCK_CHECK_INTERVAL = 10 * 1000;
const FREE_ATTEMPTS = 3;
const MAX_RETRY_DELAY = 30 * 1000;
// Give the settings page time to show its result before restarting
const RESTART_DELAY = 1500;
// How long a remote erase waits for the device to be unlinked
const UNLINK_TIMEOUT = 15 * 1000;

// Everything an attacker could use is in the payload, which is sealed with the
// OS keyring when one is available, so they need both the keyring and the
// password. This also hides whether a duress secret or wipe is set up.
const payloadSchema = z.object({
  wrapped: wrappedKeySchema,
  // Set while a database rekey is in progress: the new key, wrapped
  next: wrappedKeySchema.optional(),
  rekeyPending: z.boolean().default(false),
  // Erases everything. Only one of `duress` and `duressUnlock` is set.
  duress: verifierSchema.optional(),
  duressUnlock: duressUnlockSchema.optional(),
  // Phrases that lock or wipe when sent to Note to Self from another device
  remoteLock: verifierSchema.optional(),
  remoteWipe: verifierSchema.optional(),
  wipeAfterAttempts: z.number().int().min(0).default(0),
  wipeBackups: z.boolean().default(false),
  // Kept here because the database (where the app keeps it) can't be read
  // while locked
  backupFolder: z.string().optional(),
});

type Payload = z.infer<typeof payloadSchema>;

const storedConfigSchema = z.object({
  sealed: z.string().optional(),
  payload: payloadSchema.optional(),
  autoLockMinutes: z.number().int().min(0).default(0),
  lockOnScreenLock: z.boolean().default(true),
  // Persisted so restarting the app doesn't reset the count
  failedAttempts: z.number().int().min(0).default(0),
  // Persisted so restarting the app doesn't skip the delay. Like the count,
  // this only slows down guessing in the unlock window: someone who can edit
  // config.json can reset both.
  lockedUntil: z.number().int().min(0).default(0),
});

type StoredConfig = z.infer<typeof storedConfigSchema>;

export type AppLockDependencies = Readonly<{
  /** Reads the SQL key from the regular (non app lock) storage. */
  readStoredSQLKey: () => string;
  /** Writes the SQL key back to the regular storage. */
  storeSQLKey: (key: string) => void;
  /** Removes the SQL key from the regular storage. */
  clearStoredSQLKey: () => void;
  keyring: Readonly<{
    isAvailable: () => boolean;
    encrypt: (plaintext: string) => string;
    decrypt: (hex: string) => string;
  }>;
  getDatabasePath: () => string;
  createUnlockWindow: () => Promise<BrowserWindow>;
  getMainWindow: () => BrowserWindow | undefined;
  isCallActive: () => boolean;
  relaunch: () => void;
  /**
   * Deletes all local data and restarts as a fresh install. `afterKeyGone`
   * runs once the windows are closed and userData (with the key) is deleted.
   */
  wipeAllData: (afterKeyGone?: () => Promise<void>) => Promise<void>;
}>;

function readConfig(): StoredConfig | undefined {
  const raw = userConfig.get(CONFIG_KEY);
  if (raw == null) {
    return undefined;
  }
  const parsed = storedConfigSchema.safeParse(raw);
  if (!parsed.success) {
    // Don't silently treat a broken config as "no lock": the SQL key has been
    // removed from the regular storage, so the user needs to know.
    throw new Error(`appLock: invalid ${CONFIG_KEY} in config.json`);
  }
  return parsed.data;
}

function isBackupFolder(folder: string): boolean {
  return isAbsolute(folder) && basename(folder) === LOCAL_BACKUP_DIR_NAME;
}

// Deadlines are wall-clock times, so a clock set back (NTP, dual boot) could
// stretch one into hours. No wait is ever longer than the longest delay.
function getRemainingWait(until: number): number {
  return Math.min(until - Date.now(), MAX_RETRY_DELAY);
}

function writeConfig(config: StoredConfig | undefined): void {
  userConfig.set(CONFIG_KEY, config);
}

/** Exponential backoff after the first few attempts, capped. */
function getRetryDelay(failedAttempts: number): number | undefined {
  if (failedAttempts < FREE_ATTEMPTS) {
    return undefined;
  }
  return Math.min(
    MAX_RETRY_DELAY,
    1000 * 2 ** (failedAttempts - FREE_ATTEMPTS)
  );
}

export class AppLock {
  readonly #deps: AppLockDependencies;
  #unlockWindow: BrowserWindow | undefined;
  #pendingUnlock: ((key: string) => void) | undefined;
  // Unlock attempts run one at a time so concurrent calls can't each read
  // the same failedAttempts and lose increments
  readonly #unlockQueue = new PQueue({ concurrency: 1 });
  // Same for settings calls, so parallel calls can't all get past the backoff
  // or overwrite each other's config changes
  readonly #settingsQueue = new PQueue({ concurrency: 1 });
  // Note to Self phrase checks run a KDF each and can come in bursts after
  // reconnecting, so they don't hold up settings or "Lock now"
  readonly #phraseQueue = new PQueue({ concurrency: 1 });
  // Settings calls that check the current secret get their own backoff
  #settingsFailures = 0;
  #settingsRetryAt = 0;
  #autoLockTimer: NodeJS.Timeout | undefined;
  #isLocking = false;
  // The screen was locked during a call; lock once it ends
  #isLockAfterCall = false;
  // Locking from a Note to Self phrase, which nobody at the computer can cancel
  #isForcedLock = false;
  // Unlocked with a selective duress password: these chats get deleted, and
  // the settings page must not give the duress password away
  #duressChats: ReadonlyArray<string> | undefined;
  // The rekey on this unlock failed and the old key was kept
  #rekeyFailed = false;

  constructor(deps: AppLockDependencies) {
    this.#deps = deps;
  }

  isEnabled(): boolean {
    return readConfig() != null;
  }

  /** Brings the unlock window forward; returns false if the app isn't locked. */
  focusUnlockWindow(): boolean {
    if (!this.#unlockWindow) {
      return false;
    }
    if (this.#unlockWindow.isMinimized()) {
      this.#unlockWindow.restore();
    }
    this.#unlockWindow.show();
    this.#unlockWindow.focus();
    return true;
  }

  install(): void {
    ipc.handle('app-lock:unlock', (event, secret: unknown) =>
      this.#unlockQueue.add(() => this.#handleUnlock(event, secret))
    );

    this.#handleFromMainWindow('app-lock:get-status', () => this.#getStatus());
    this.#handleFromMainWindow('app-lock:enable', secret =>
      this.#enable(secret)
    );
    this.#handleFromMainWindow(
      'app-lock:change',
      (current, secret) => this.#change(current, secret),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:disable',
      current => this.#disable(current),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:set-duress',
      (current, duress, chats) => this.#setDuress(current, duress, chats),
      { checksSecret: true }
    );
    this.#handleFromMainWindow('app-lock:duress-chats', async () => [
      ...(this.#duressChats ?? []),
    ]);
    this.#handleFromMainWindow(
      'app-lock:set-wipe-after',
      (current, attempts) => this.#setWipeAfter(current, attempts),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:set-wipe-backups',
      (current, enabled) => this.#setWipeBackups(current, enabled),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:set-remote-phrase',
      (current, kind, phrase) => this.#setRemotePhrase(current, kind, phrase),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:remote-phrase',
      text => this.#onRemotePhrase(text),
      { queue: this.#phraseQueue }
    );
    this.#handleFromMainWindow(
      'app-lock:verify',
      current => this.#verify(current),
      { checksSecret: true }
    );
    this.#handleFromMainWindow('app-lock:set-backup-folder', folder =>
      this.#setBackupFolder(folder)
    );
    this.#handleFromMainWindow('app-lock:set-options', options =>
      this.#setOptions(options)
    );
    this.#handleFromMainWindow('app-lock:lock-now', async () => {
      this.lockNow('user request');
      return { ok: true } as const;
    });

    powerMonitor.on('lock-screen', () => this.#onSystemLock('lock-screen'));
    // Enabling the lock restarts the app, so this is enough
    if (this.#safeReadConfig()) {
      watchLinuxScreenLock(() => this.#onSystemLock('lock-screen'));
    }
    powerMonitor.on('suspend', () => this.#onSystemLock('suspend'));
    // Relaunching only once the quit is certain: app.relaunch() can't be
    // undone, so calling it up front would restart the app on some later
    // quit if this one is canceled.
    app.on('will-quit', () => {
      if (this.#isLocking) {
        this.#deps.relaunch();
      }
    });
  }

  /**
   * Shows the unlock window and resolves with the SQL key once the user enters
   * the right password. Quits the app if the window is closed.
   */
  async promptForSQLKey(): Promise<string> {
    const config = readConfig();
    if (!config) {
      throw new Error('appLock: promptForSQLKey called while disabled');
    }

    const { promise, resolve } = explodePromise<string>();
    this.#pendingUnlock = resolve;

    const window = await this.#deps.createUnlockWindow();
    this.#unlockWindow = window;
    window.on('closed', () => {
      this.#unlockWindow = undefined;
      if (this.#pendingUnlock) {
        log.info('Unlock window closed while locked, quitting');
        this.#pendingUnlock = undefined;
        app.quit();
      }
    });

    const key = await promise;
    this.startAutoLock();
    return key;
  }

  /**
   * Finishes turning the lock off if that was interrupted after the lock
   * config was removed but before the settings were moved back to
   * ephemeral.json. They'd be ignored otherwise, the proxy included.
   */
  recoverSettings(): void {
    if (userConfig.get(CONFIG_KEY) != null || !hasEncryptedSettings()) {
      return;
    }
    try {
      recoverEncryptedSettings(this.#deps.readStoredSQLKey());
      log.info('Recovered settings left encrypted');
    } catch (error) {
      log.error('Could not recover settings', Errors.toLogFormat(error));
    }
  }

  lockNow(reason: string, { force = false }: { force?: boolean } = {}): void {
    if (!this.isEnabled()) {
      return;
    }
    if (this.#isLocking) {
      // An ordinary lock may be waiting on the close confirmation in a call,
      // which could still be canceled. Quit again without asking.
      if (force && !this.#isForcedLock) {
        log.info(`Locking (${reason}) without confirmation`);
        this.#isForcedLock = true;
        app.quit();
      }
      return;
    }
    this.#isLocking = true;
    this.#isForcedLock = force;
    this.#isLockAfterCall = false;
    log.info(`Locking (${reason}), restarting to clear decrypted data`);
    // Closing the notification on unload races the renderer's teardown, so
    // it can stay in the desktop's notification history
    this.#deps.getMainWindow()?.webContents.send('app-lock:locking');
    app.quit();
  }

  /** True when quitting to lock must not ask for confirmation, even in a call. */
  isForcedLock(): boolean {
    return this.#isLocking && this.#isForcedLock;
  }

  /**
   * Called when the user cancels quitting, such as to stay in a call. Without
   * this every later lock would be ignored for the rest of the session.
   */
  onQuitCanceled(): void {
    // A forced lock may have taken over a canceled one; it carries on
    if (this.#isLocking && !this.#isForcedLock) {
      log.info('Quit canceled, staying unlocked');
      this.#isLocking = false;
    }
  }

  startAutoLock(): void {
    if (this.#autoLockTimer) {
      return;
    }
    this.#autoLockTimer = setInterval(
      () => this.#checkIdle(),
      AUTO_LOCK_CHECK_INTERVAL
    );
  }

  #safeReadConfig(): StoredConfig | undefined {
    try {
      return readConfig();
    } catch {
      return undefined;
    }
  }

  #checkIdle(): void {
    if (this.#deps.isCallActive()) {
      return;
    }
    if (this.#isLockAfterCall) {
      this.lockNow('screen was locked during a call');
      return;
    }
    const config = this.#safeReadConfig();
    if (!config || config.autoLockMinutes <= 0) {
      return;
    }
    const idleSeconds = powerMonitor.getSystemIdleTime();
    if (idleSeconds >= config.autoLockMinutes * 60) {
      this.lockNow(`idle for ${idleSeconds}s`);
    }
  }

  #onSystemLock(reason: string): void {
    if (this.#pendingUnlock) {
      return;
    }
    const config = this.#safeReadConfig();
    if (!config?.lockOnScreenLock) {
      return;
    }
    if (this.#deps.isCallActive()) {
      log.info(`${reason} during a call, locking when it ends`);
      this.#isLockAfterCall = true;
      return;
    }
    this.lockNow(reason);
  }

  #handleFromMainWindow<Args extends Array<unknown>>(
    channel: string,
    handler: (
      ...args: Args
    ) => Promise<AppLockResult | AppLockStatus | ReadonlyArray<string>>,
    {
      checksSecret = false,
      queue = this.#settingsQueue,
    }: { checksSecret?: boolean; queue?: PQueue } = {}
  ): void {
    ipc.handle(channel, async (event, ...args) => {
      if (event.sender !== this.#deps.getMainWindow()?.webContents) {
        log.warn(`${channel}: ignoring request from unexpected sender`);
        return { ok: false, error: 'invalid' };
      }
      return queue.add(async () => {
        const wait = getRemainingWait(this.#settingsRetryAt);
        if (checksSecret && wait > 0) {
          return { ok: false, error: 'rate-limited', retryAfterMs: wait };
        }
        try {
          const result = await handler(...(args as Args));
          if (checksSecret && 'ok' in result && result.ok) {
            this.#settingsFailures = 0;
          }
          return result;
        } catch (error) {
          if (error instanceof DuressSessionError) {
            log.error(`${channel} failed`);
            return { ok: false, error: 'failed' };
          }
          if (error instanceof WrongSecretError) {
            this.#settingsFailures += 1;
            const retryAfterMs = getRetryDelay(this.#settingsFailures);
            if (retryAfterMs != null) {
              this.#settingsRetryAt = Date.now() + retryAfterMs;
            }
            return { ok: false, error: 'wrong-secret', retryAfterMs };
          }
          log.error(`${channel} failed`, Errors.toLogFormat(error));
          return { ok: false, error: 'failed' };
        }
      });
    });
  }

  // Payload storage

  #readPayload(config: StoredConfig): Payload {
    if (config.payload) {
      return config.payload;
    }
    if (config.sealed == null) {
      throw new Error('appLock: config has no key');
    }
    if (!this.#deps.keyring.isAvailable()) {
      throw new Error(
        'appLock: key is sealed with the OS keyring, but it is not available'
      );
    }
    return payloadSchema.parse(
      JSON.parse(this.#deps.keyring.decrypt(config.sealed))
    );
  }

  /** Writes `payload`, sealing it if `seal` is true, and verifies it reads back. */
  #writePayload(
    config: Omit<StoredConfig, 'sealed' | 'payload'>,
    payload: Payload,
    seal: boolean
  ): void {
    const next: StoredConfig = seal
      ? {
          ...config,
          sealed: this.#deps.keyring.encrypt(JSON.stringify(payload)),
        }
      : { ...config, payload };

    // Never overwrite the stored key with something we can't read back
    const roundTrip = this.#readPayload(next);
    if (
      JSON.stringify(payloadSchema.parse(roundTrip)) !==
      JSON.stringify(payloadSchema.parse(payload))
    ) {
      throw new Error('appLock: payload did not round-trip');
    }

    writeConfig(next);
  }

  #updatePayload(
    config: StoredConfig,
    update: (payload: Payload) => Payload
  ): void {
    const current = this.#readPayload(config);
    const { sealed, ...rest } = config;
    delete rest.payload;
    this.#writePayload(rest, update(current), sealed != null);
  }

  // Unlocking

  async #handleUnlock(
    event: IpcMainInvokeEvent,
    secret: unknown
  ): Promise<AppLockResult> {
    if (
      !this.#unlockWindow ||
      event.sender !== this.#unlockWindow.webContents ||
      !this.#pendingUnlock
    ) {
      return { ok: false, error: 'invalid' };
    }
    if (typeof secret !== 'string') {
      return { ok: false, error: 'invalid' };
    }

    let config: StoredConfig;
    let payload: Payload;
    try {
      const maybeConfig = readConfig();
      if (!maybeConfig) {
        return { ok: false, error: 'invalid' };
      }
      config = maybeConfig;
      payload = this.#readPayload(config);
    } catch (error) {
      log.error('Unlock failed', Errors.toLogFormat(error));
      return { ok: false, error: 'failed' };
    }

    const wait = getRemainingWait(config.lockedUntil);
    if (wait > 0) {
      return { ok: false, error: 'rate-limited', retryAfterMs: wait };
    }

    let sqlKey: string;
    // Set when the selective duress password was used: the keys that may
    // open the database, the one that does first
    let duressKeys: ReadonlyArray<string> | undefined;
    try {
      sqlKey = await unwrapKey(secret, payload.wrapped);
    } catch (error) {
      if (!(error instanceof WrongSecretError)) {
        log.error('Unlock failed', Errors.toLogFormat(error));
        return { ok: false, error: 'failed' };
      }
      try {
        duressKeys = payload.duressUnlock
          ? await this.#openDuress(secret, payload.duressUnlock)
          : undefined;
      } catch (duressError) {
        log.error('Unlock failed', Errors.toLogFormat(duressError));
        return { ok: false, error: 'failed' };
      }
      if (!duressKeys?.[0]) {
        return this.#onWrongSecret(secret, config, payload);
      }
      [sqlKey] = duressKeys;
    }

    try {
      // A pending rekey waits for the real password, which can save the new
      // key for itself
      const finalKey = duressKeys
        ? sqlKey
        : await this.#finishPendingRekey(secret, sqlKey);
      unlockSettings(duressKeys ?? [finalKey, sqlKey]);
      // Logged and handled the same as a normal unlock from here on
      this.#duressChats = duressKeys ? payload.duressUnlock?.chats : undefined;

      const latest = readConfig();
      if (latest && (latest.failedAttempts !== 0 || latest.lockedUntil !== 0)) {
        writeConfig({ ...latest, failedAttempts: 0, lockedUntil: 0 });
      }

      log.info('Unlocked');
      const resolve = this.#pendingUnlock;
      this.#pendingUnlock = undefined;
      resolve?.(finalKey);
      this.#unlockWindow?.close();
      return { ok: true };
    } catch (error) {
      log.error(
        'Unlock failed after decrypting key',
        Errors.toLogFormat(error)
      );
      return { ok: false, error: 'failed' };
    }
  }

  async #onWrongSecret(
    secret: string,
    config: StoredConfig,
    payload: Payload
  ): Promise<AppLockResult> {
    if (payload.duress) {
      if (await checkVerifier(secret, payload.duress)) {
        await this.#wipe('duress secret', payload);
        return { ok: false, error: 'failed' };
      }
    } else if (!payload.duressUnlock) {
      // Same timing as checking a duress secret, so its presence doesn't leak.
      // A selective duress secret was already tried by unwrapping its key.
      await burnKdfTime(secret);
    }

    // Re-read: the KDF took a while
    const latest = readConfig() ?? config;
    const failedAttempts = latest.failedAttempts + 1;
    const retryAfterMs = getRetryDelay(failedAttempts);
    writeConfig({
      ...latest,
      failedAttempts,
      lockedUntil: retryAfterMs == null ? 0 : Date.now() + retryAfterMs,
    });
    log.warn(`Wrong password (attempt ${failedAttempts})`);

    const { wipeAfterAttempts } = payload;
    if (wipeAfterAttempts > 0 && failedAttempts >= wipeAfterAttempts) {
      await this.#wipe(`${failedAttempts} failed attempts`, payload);
      return { ok: false, error: 'failed' };
    }

    return {
      ok: false,
      error: 'wrong-secret',
      retryAfterMs,
      attemptsRemaining:
        wipeAfterAttempts > 0 ? wipeAfterAttempts - failedAttempts : undefined,
    };
  }

  async #wipe(reason: string, payload: Payload): Promise<void> {
    log.warn(`Wiping all local data (${reason})`);
    this.#pendingUnlock = undefined;
    const { wipeBackups, backupFolder } = payload;
    // Backups go last: a large folder or a slow drive mustn't keep the window
    // open or the key on disk
    const deleteBackups =
      wipeBackups && backupFolder && isBackupFolder(backupFolder)
        ? async () => {
            try {
              await rm(backupFolder, {
                force: true,
                recursive: true,
                maxRetries: 10,
              });
              log.warn('Deleted local backups');
            } catch (error) {
              log.error(
                'Failed to delete local backups',
                Errors.toLogFormat(error)
              );
            }
          }
        : undefined;
    await this.#deps.wipeAllData(deleteBackups);
  }

  /**
   * Returns the keys that may open the database if `secret` is the selective
   * duress password, the one that does first, or undefined if it isn't.
   */
  async #openDuress(
    secret: string,
    duress: DuressUnlock
  ): Promise<ReadonlyArray<string> | undefined> {
    const keys = await openDuressKeys(secret, duress);
    if (!keys) {
      return undefined;
    }

    // After a crash in the middle of a rekey the database may already be
    // under the new key
    const dbPath = this.#deps.getDatabasePath();
    const working = existsSync(dbPath)
      ? keys.find(key => isDatabaseKey(dbPath, key))
      : undefined;
    return working ? [working, ...keys.filter(key => key !== working)] : keys;
  }

  /**
   * Asks the main window to unlink this device, like upstream's "Delete all
   * data" does, so the phone's device list confirms the erase and copies of
   * the data can't receive or send as us. Only for the Note to Self phrase:
   * the other wipes happen while locked, when nothing is connected. Gives up
   * after a while so a dead window or network can't hold up the wipe.
   */
  async #unlinkDevice(): Promise<void> {
    const window = this.#deps.getMainWindow();
    if (!window) {
      return;
    }
    const { promise, resolve } = explodePromise<void>();
    const onUnlinked = (event: IpcMainEvent) => {
      if (event.sender === window.webContents) {
        resolve();
      }
    };
    const timeout = setTimeout(() => {
      log.warn('Unlinking timed out');
      resolve();
    }, UNLINK_TIMEOUT);
    ipc.on('app-lock:unlinked', onUnlinked);
    try {
      window.webContents.send('app-lock:unlink');
      await promise;
    } finally {
      clearTimeout(timeout);
      ipc.off('app-lock:unlinked', onUnlinked);
    }
  }

  /**
   * Re-encrypts the database with a fresh key after the lock was set up or
   * changed, so copies of the old key (in old config files, backups or the
   * keyring) can't open it. Returns the key to open the database with.
   */
  async #finishPendingRekey(secret: string, sqlKey: string): Promise<string> {
    let config = readConfig();
    if (!config) {
      throw new Error('appLock: disabled during unlock');
    }
    let payload = this.#readPayload(config);
    const dbPath = this.#deps.getDatabasePath();
    const hasDatabase = existsSync(dbPath);
    let key = sqlKey;

    // Recover from a crash in the middle of a previous rekey
    if (payload.next) {
      const nextKey = await unwrapKey(secret, payload.next);
      const { next } = payload;
      if (hasDatabase && isDatabaseKey(dbPath, nextKey)) {
        log.info('Completing interrupted rekey');
        key = nextKey;
        this.#updatePayload(config, p => ({
          ...p,
          wrapped: next,
          next: undefined,
          rekeyPending: false,
          duressUnlock:
            p.duressUnlock && rekeyDuress(p.duressUnlock, sqlKey, nextKey),
        }));
      } else {
        this.#updatePayload(config, p => ({
          ...p,
          next: undefined,
          duressUnlock: p.duressUnlock && {
            ...p.duressUnlock,
            next: undefined,
          },
        }));
      }
      config = readConfig() ?? config;
      payload = this.#readPayload(config);
    }

    if (!payload.rekeyPending) {
      return key;
    }
    if (!hasDatabase) {
      this.#updatePayload(config, p => ({ ...p, rekeyPending: false }));
      return key;
    }

    log.info('Rekeying database');
    const newKey = randomBytes(32).toString('hex');
    const next = await wrapKey(secret, newKey);

    // Save the new key before touching the database, so a crash mid-rekey
    // is recoverable (see above)
    this.#updatePayload(config, p => ({
      ...p,
      next,
      duressUnlock: p.duressUnlock && {
        ...p.duressUnlock,
        next: sealWithKey(getDuressKey(p.duressUnlock, key), newKey),
      },
    }));
    try {
      rekeyDatabase(dbPath, key, newKey);
    } catch (error) {
      // Best effort: a failed rekey (full disk, a bad page) mustn't lock the
      // user out. Whichever key opens the database is the one to use, and
      // `rekeyPending` stays set so the next unlock tries again.
      if (!isDatabaseKey(dbPath, newKey)) {
        log.error(
          'Rekey failed, keeping the old key',
          Errors.toLogFormat(error)
        );
        this.#rekeyFailed = true;
        this.#updatePayload(readConfig() ?? config, p => ({
          ...p,
          next: undefined,
          duressUnlock: p.duressUnlock && {
            ...p.duressUnlock,
            next: undefined,
          },
        }));
        return key;
      }
      log.warn('Rekey reported an error, but the new key works');
    }
    // Move the settings to the new key before committing it: once `wrapped`
    // is the new key, the old one is gone and settings still under it (such
    // as the proxy) would be lost after a crash here.
    unlockSettings([newKey, key]);
    config = readConfig() ?? config;
    this.#updatePayload(config, p => ({
      ...p,
      wrapped: next,
      next: undefined,
      rekeyPending: false,
      duressUnlock: p.duressUnlock && rekeyDuress(p.duressUnlock, key, newKey),
    }));
    log.info('Rekeyed database');
    return newKey;
  }

  // Settings page

  /**
   * Unwraps with the real password for a password-gated setting. After a
   * selective duress unlock the duress password is what the person at the
   * computer knows, so it must not come back as a wrong password.
   */
  async #unwrapForSettings(current: string, payload: Payload): Promise<string> {
    try {
      return await unwrapKey(current, payload.wrapped);
    } catch (error) {
      if (
        error instanceof WrongSecretError &&
        this.#duressChats != null &&
        payload.duressUnlock &&
        (await isDuressSecret(current, payload.duressUnlock))
      ) {
        throw new DuressSessionError();
      }
      throw error;
    }
  }

  async #getStatus(): Promise<AppLockStatus> {
    const config = readConfig();
    const payload = config ? this.#readPayload(config) : undefined;
    return {
      enabled: config != null,
      autoLockMinutes: config?.autoLockMinutes ?? 0,
      lockOnScreenLock: config?.lockOnScreenLock ?? true,
      wipeAfterAttempts: payload?.wipeAfterAttempts ?? 0,
      // Someone who was given the duress password mustn't see that one exists
      hasDuress:
        payload?.duress != null ||
        (payload?.duressUnlock != null && this.#duressChats == null),
      duressDeletesChats:
        payload?.duressUnlock != null && this.#duressChats == null,
      hasRemoteLock: payload?.remoteLock != null,
      hasRemoteWipe: payload?.remoteWipe != null,
      wipeBackups: payload?.wipeBackups ?? false,
      isKeyringSealed: config?.sealed != null,
      isKeyringAvailable: this.#deps.keyring.isAvailable(),
      rekeyFailed: this.#rekeyFailed,
    };
  }

  #restartSoon(reason: string): void {
    setTimeout(() => this.lockNow(reason), RESTART_DELAY);
  }

  async #enable(secret: unknown): Promise<AppLockResult> {
    if (typeof secret !== 'string') {
      return { ok: false, error: 'invalid' };
    }
    if (validateSecret(secret) !== 'ok' || readConfig()) {
      return { ok: false, error: 'invalid' };
    }

    const sqlKey = this.#deps.readStoredSQLKey();
    const wrapped = await wrapKey(secret, sqlKey);
    if ((await unwrapKey(secret, wrapped)) !== sqlKey) {
      throw new Error('appLock: wrapped key did not round-trip');
    }

    this.#writePayload(
      {
        autoLockMinutes: 5,
        lockOnScreenLock: true,
        failedAttempts: 0,
        lockedUntil: 0,
      },
      { wrapped, rekeyPending: true, wipeAfterAttempts: 0, wipeBackups: false },
      this.#deps.keyring.isAvailable()
    );
    this.#deps.clearStoredSQLKey();
    encryptSettings(sqlKey);
    log.info('Enabled, restarting to rekey');

    this.#restartSoon('rekey after enabling');
    return { ok: true, restarting: true };
  }

  async #change(current: unknown, secret: unknown): Promise<AppLockResult> {
    if (
      typeof current !== 'string' ||
      typeof secret !== 'string' ||
      validateSecret(secret) !== 'ok'
    ) {
      return { ok: false, error: 'invalid' };
    }
    const config = readConfig();
    if (!config) {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    const sqlKey = await this.#unwrapForSettings(current, payload);

    if (payload.duress && (await checkVerifier(secret, payload.duress))) {
      return { ok: false, error: 'same-as-duress' };
    }
    if (
      payload.duressUnlock &&
      (await isDuressSecret(secret, payload.duressUnlock))
    ) {
      return { ok: false, error: 'same-as-duress' };
    }
    // Phrases are sent as messages, so the password can't be one of them
    const asPhrase = normalizeRemotePhrase(secret);
    for (const phrase of [payload.remoteLock, payload.remoteWipe]) {
      // oxlint-disable-next-line no-await-in-loop
      if (phrase && (await checkVerifier(asPhrase, phrase))) {
        return { ok: false, error: 'same-as-phrase' };
      }
    }

    const wrapped = await wrapKey(secret, sqlKey);
    this.#updatePayload(config, p => ({
      ...p,
      wrapped,
      next: undefined,
      rekeyPending: true,
    }));
    log.info('Changed, restarting to rekey');

    this.#restartSoon('rekey after change');
    return { ok: true, restarting: true };
  }

  async #disable(current: unknown): Promise<AppLockResult> {
    const config = readConfig();
    if (typeof current !== 'string' || !config) {
      return { ok: false, error: 'invalid' };
    }

    const sqlKey = await this.#unwrapForSettings(
      current,
      this.#readPayload(config)
    );
    this.#deps.storeSQLKey(sqlKey);
    writeConfig(undefined);
    if (this.#deps.readStoredSQLKey() !== sqlKey) {
      writeConfig(config);
      throw new Error('appLock: restored key did not round-trip');
    }
    decryptSettings();
    // The settings file is plaintext again
    sealProxyPassword();
    log.info('Disabled');
    return { ok: true };
  }

  // `chats` set means selective duress: delete those chats and unlock
  async #setDuress(
    current: unknown,
    duress: unknown,
    chats: unknown
  ): Promise<AppLockResult> {
    const config = readConfig();
    const parsedChats = duressUnlockSchema.shape.chats
      .optional()
      .safeParse(chats ?? undefined);
    if (
      typeof current !== 'string' ||
      (duress != null && typeof duress !== 'string') ||
      !parsedChats.success ||
      !config
    ) {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    const sqlKey = await this.#unwrapForSettings(current, payload);

    if (duress == null) {
      this.#updatePayload(config, p => ({
        ...p,
        duress: undefined,
        duressUnlock: undefined,
      }));
      log.info('Removed duress secret');
      return { ok: true };
    }

    if (validateSecret(duress) !== 'ok') {
      return { ok: false, error: 'invalid' };
    }
    // The KDF normalizes, so compare the same way
    if (duress.normalize('NFKC') === current.normalize('NFKC')) {
      return { ok: false, error: 'same-as-real' };
    }

    if (parsedChats.data == null) {
      const verifier = await createVerifier(duress);
      this.#updatePayload(config, p => ({
        ...p,
        duress: verifier,
        duressUnlock: undefined,
      }));
      log.info('Set duress secret');
      return { ok: true };
    }

    const duressKey = randomBytes(32);
    const duressUnlock = createDuressUnlock(
      await wrapKey(duress, duressKey.toString('hex')),
      duressKey,
      sqlKey,
      parsedChats.data
    );
    duressKey.fill(0);
    this.#updatePayload(config, p => ({
      ...p,
      duress: undefined,
      duressUnlock,
    }));
    // Same as the plain duress secret: whoever unlocks can read the log
    log.info('Set duress secret');
    return { ok: true };
  }

  // Needs the password like the duress secret, so someone at the unlocked
  // app can't quietly turn it off
  async #setWipeAfter(
    current: unknown,
    attempts: unknown
  ): Promise<AppLockResult> {
    const config = readConfig();
    if (
      typeof current !== 'string' ||
      typeof attempts !== 'number' ||
      !WIPE_AFTER_ATTEMPTS_OPTIONS.includes(attempts) ||
      !config
    ) {
      return { ok: false, error: 'invalid' };
    }
    await this.#unwrapForSettings(current, this.#readPayload(config));

    this.#updatePayload(config, p => ({ ...p, wipeAfterAttempts: attempts }));
    log.info(`Set wipe after ${attempts} attempts`);
    return { ok: true };
  }

  async #setWipeBackups(
    current: unknown,
    enabled: unknown
  ): Promise<AppLockResult> {
    const config = readConfig();
    if (
      typeof current !== 'string' ||
      typeof enabled !== 'boolean' ||
      !config
    ) {
      return { ok: false, error: 'invalid' };
    }
    await this.#unwrapForSettings(current, this.#readPayload(config));

    this.#updatePayload(config, p => ({ ...p, wipeBackups: enabled }));
    log.info(`Set wipe backups to ${enabled}`);
    return { ok: true };
  }

  async #setRemotePhrase(
    current: unknown,
    kind: unknown,
    phrase: unknown
  ): Promise<AppLockResult> {
    const config = readConfig();
    if (
      typeof current !== 'string' ||
      (kind !== 'lock' && kind !== 'wipe') ||
      (phrase != null && typeof phrase !== 'string') ||
      !config
    ) {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    await this.#unwrapForSettings(current, payload);
    const field = kind === 'lock' ? 'remoteLock' : 'remoteWipe';

    if (phrase == null) {
      this.#updatePayload(config, p => ({ ...p, [field]: undefined }));
      log.info(`Removed remote ${kind} phrase`);
      return { ok: true };
    }

    const normalized = normalizeRemotePhrase(phrase);
    if (validateSecret(normalized) !== 'ok') {
      return { ok: false, error: 'invalid' };
    }
    // The phrase is sent as a message, so it must not give the password away
    if (normalized === normalizeRemotePhrase(current)) {
      return { ok: false, error: 'same-as-real' };
    }
    const other = kind === 'lock' ? payload.remoteWipe : payload.remoteLock;
    if (other && (await checkVerifier(normalized, other))) {
      return { ok: false, error: 'same-as-other-phrase' };
    }

    const verifier = await createVerifier(normalized);
    this.#updatePayload(config, p => ({ ...p, [field]: verifier }));
    log.info(`Set remote ${kind} phrase`);
    return { ok: true };
  }

  // No password: the main window sends the text of Note to Self messages
  // synced from another device, once it has checked they weren't deleted.
  // Main still checks the text itself, so the renderer can't trigger a wipe
  // without the phrase.
  async #onRemotePhrase(text: unknown): Promise<AppLockResult> {
    const config = readConfig();
    if (typeof text !== 'string' || !config) {
      return { ok: false, error: 'invalid' };
    }
    const normalized = normalizeRemotePhrase(text);
    if (validateSecret(normalized) !== 'ok') {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    let match: RemotePhraseKind | undefined;
    if (
      payload.remoteWipe &&
      (await checkVerifier(normalized, payload.remoteWipe))
    ) {
      match = 'wipe';
    } else if (
      payload.remoteLock &&
      (await checkVerifier(normalized, payload.remoteLock))
    ) {
      match = 'lock';
    }

    if (match === 'wipe') {
      await this.#unlinkDevice();
      await this.#wipe('remote wipe phrase', payload);
    } else if (match === 'lock') {
      this.lockNow('remote lock phrase', { force: true });
    } else {
      return { ok: false, error: 'invalid' };
    }
    return { ok: true };
  }

  // Only checks the password, for actions like exporting a chat that
  // should need it while the app is unlocked
  async #verify(current: unknown): Promise<AppLockResult> {
    const config = readConfig();
    if (typeof current !== 'string' || !config) {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    try {
      await unwrapKey(current, payload.wrapped);
    } catch (error) {
      // After a selective duress unlock, the duress password is the one the
      // person at the computer knows
      if (
        !(error instanceof WrongSecretError) ||
        this.#duressChats == null ||
        !payload.duressUnlock ||
        !(await isDuressSecret(current, payload.duressUnlock))
      ) {
        throw error;
      }
    }
    return { ok: true };
  }

  // No password: the main window reports the folder whenever it changes. Only
  // folders local backups create can be stored, so this can't be pointed at
  // anything else to delete.
  async #setBackupFolder(folder: unknown): Promise<AppLockResult> {
    const config = readConfig();
    if (
      (folder != null &&
        (typeof folder !== 'string' || !isBackupFolder(folder))) ||
      !config
    ) {
      return { ok: false, error: 'invalid' };
    }
    const backupFolder = folder ?? undefined;
    if (this.#readPayload(config).backupFolder !== backupFolder) {
      this.#updatePayload(config, p => ({ ...p, backupFolder }));
    }
    return { ok: true };
  }

  async #setOptions(options: unknown): Promise<AppLockResult> {
    const parsed = z
      .object({
        autoLockMinutes: z
          .number()
          .refine(value => AUTO_LOCK_MINUTES_OPTIONS.includes(value))
          .optional(),
        lockOnScreenLock: z.boolean().optional(),
      })
      .safeParse(options);
    const config = readConfig();
    if (!parsed.success || !config) {
      return { ok: false, error: 'invalid' };
    }

    const changes: AppLockOptions = parsed.data;
    writeConfig({ ...config, ...changes });
    return { ok: true };
  }
}
