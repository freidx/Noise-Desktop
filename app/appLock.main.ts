// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { app, ipcMain as ipc, powerMonitor } from 'electron';
import PQueue from 'p-queue';
import { z } from 'zod';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import { explodePromise } from '../ts/util/explodePromise.std.ts';
import {
  burnKdfTime,
  checkVerifier,
  createVerifier,
  unwrapKey,
  validateSecret,
  verifierSchema,
  wrapKey,
  wrappedKeySchema,
  WrongSecretError,
} from '../ts/util/appLockCrypto.node.ts';
import { isDatabaseKey, rekeyDatabase } from '../ts/sql/rekey.node.ts';
import type {
  AppLockMode,
  AppLockOptions,
  AppLockResult,
  AppLockStatus,
} from '../ts/types/AppLock.std.ts';
import {
  AUTO_LOCK_MINUTES_OPTIONS,
  WIPE_AFTER_ATTEMPTS_OPTIONS,
} from '../ts/types/AppLock.std.ts';
import * as userConfig from './user_config.main.ts';
import {
  decryptSettings,
  encryptSettings,
  unlockSettings,
} from './ephemeral_config.main.ts';

const log = createLogger('appLock');

const CONFIG_KEY = 'noiseAppLock';
const AUTO_LOCK_CHECK_INTERVAL = 10 * 1000;
const FREE_ATTEMPTS = 3;
const MAX_RETRY_DELAY = 30 * 1000;
// Give the settings page time to show its result before restarting
const RESTART_DELAY = 1500;

// Everything an attacker could use is in the payload, which is sealed with the
// OS keyring when one is available, so they need both the keyring and the
// password/PIN. This also hides whether a duress secret or wipe is set up.
const payloadSchema = z.object({
  wrapped: wrappedKeySchema,
  // Set while a database rekey is in progress: the new key, wrapped
  next: wrappedKeySchema.optional(),
  rekeyPending: z.boolean().default(false),
  duress: verifierSchema.optional(),
  wipeAfterAttempts: z.number().int().min(0).default(0),
});

type Payload = z.infer<typeof payloadSchema>;

const storedConfigSchema = z.object({
  mode: z.enum(['password', 'pin']),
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
  createUnlockWindow: (mode: AppLockMode) => Promise<BrowserWindow>;
  getMainWindow: () => BrowserWindow | undefined;
  isCallActive: () => boolean;
  relaunch: () => void;
  /** Deletes all local data and restarts as a fresh install. */
  wipeAllData: () => Promise<void>;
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

function isMode(value: unknown): value is AppLockMode {
  return value === 'password' || value === 'pin';
}

export class AppLock {
  readonly #deps: AppLockDependencies;
  #unlockWindow: BrowserWindow | undefined;
  #pendingUnlock: ((key: string) => void) | undefined;
  // Unlock attempts run one at a time so concurrent calls can't each read
  // the same failedAttempts and lose increments
  readonly #unlockQueue = new PQueue({ concurrency: 1 });
  // Settings calls that check the current secret get their own backoff
  #settingsFailures = 0;
  #settingsRetryAt = 0;
  #autoLockTimer: NodeJS.Timeout | undefined;
  #isLocking = false;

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
    this.#handleFromMainWindow('app-lock:enable', (mode, secret) =>
      this.#enable(mode, secret)
    );
    this.#handleFromMainWindow(
      'app-lock:change',
      (current, mode, secret) => this.#change(current, mode, secret),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:disable',
      current => this.#disable(current),
      { checksSecret: true }
    );
    this.#handleFromMainWindow(
      'app-lock:set-duress',
      (current, duress) => this.#setDuress(current, duress),
      { checksSecret: true }
    );
    this.#handleFromMainWindow('app-lock:set-options', options =>
      this.#setOptions(options)
    );
    this.#handleFromMainWindow('app-lock:lock-now', async () => {
      this.lockNow('user request');
      return { ok: true } as const;
    });

    powerMonitor.on('lock-screen', () => this.#onSystemLock('lock-screen'));
    powerMonitor.on('suspend', () => this.#onSystemLock('suspend'));
  }

  /**
   * Shows the unlock window and resolves with the SQL key once the user enters
   * the right password or PIN. Quits the app if the window is closed.
   */
  async promptForSQLKey(): Promise<string> {
    const config = readConfig();
    if (!config) {
      throw new Error('appLock: promptForSQLKey called while disabled');
    }

    const { promise, resolve } = explodePromise<string>();
    this.#pendingUnlock = resolve;

    const window = await this.#deps.createUnlockWindow(config.mode);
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

  lockNow(reason: string): void {
    if (this.#isLocking || !this.isEnabled()) {
      return;
    }
    this.#isLocking = true;
    log.info(`Locking (${reason}), restarting to clear decrypted data`);
    this.#deps.relaunch();
    app.quit();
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
    const config = this.#safeReadConfig();
    if (!config || config.autoLockMinutes <= 0 || this.#deps.isCallActive()) {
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
    if (config?.lockOnScreenLock && !this.#deps.isCallActive()) {
      this.lockNow(reason);
    }
  }

  #handleFromMainWindow<Args extends Array<unknown>>(
    channel: string,
    handler: (...args: Args) => Promise<AppLockResult | AppLockStatus>,
    { checksSecret = false }: { checksSecret?: boolean } = {}
  ): void {
    ipc.handle(channel, async (event, ...args) => {
      if (event.sender !== this.#deps.getMainWindow()?.webContents) {
        log.warn(`${channel}: ignoring request from unexpected sender`);
        return { ok: false, error: 'invalid' };
      }
      const now = Date.now();
      if (checksSecret && now < this.#settingsRetryAt) {
        return {
          ok: false,
          error: 'rate-limited',
          retryAfterMs: this.#settingsRetryAt - now,
        };
      }
      try {
        const result = await handler(...(args as Args));
        if (checksSecret && 'ok' in result && result.ok) {
          this.#settingsFailures = 0;
        }
        return result;
      } catch (error) {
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

    const now = Date.now();
    if (now < config.lockedUntil) {
      return {
        ok: false,
        error: 'rate-limited',
        retryAfterMs: config.lockedUntil - now,
      };
    }

    let sqlKey: string;
    try {
      sqlKey = await unwrapKey(secret, payload.wrapped);
    } catch (error) {
      if (!(error instanceof WrongSecretError)) {
        log.error('Unlock failed', Errors.toLogFormat(error));
        return { ok: false, error: 'failed' };
      }
      return this.#onWrongSecret(secret, config, payload);
    }

    try {
      const finalKey = await this.#finishPendingRekey(secret, sqlKey);
      unlockSettings([finalKey, sqlKey]);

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
        await this.#wipe('duress secret');
        return { ok: false, error: 'failed' };
      }
    } else {
      // Same timing as checking a duress secret, so its presence doesn't leak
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
    log.warn(`Wrong password or PIN (attempt ${failedAttempts})`);

    const { wipeAfterAttempts } = payload;
    if (wipeAfterAttempts > 0 && failedAttempts >= wipeAfterAttempts) {
      await this.#wipe(`${failedAttempts} failed attempts`);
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

  async #wipe(reason: string): Promise<void> {
    log.warn(`Wiping all local data (${reason})`);
    this.#pendingUnlock = undefined;
    await this.#deps.wipeAllData();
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
        }));
      } else {
        this.#updatePayload(config, p => ({ ...p, next: undefined }));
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
    const next = await wrapKey(secret, config.mode, newKey);

    // Save the new key before touching the database, so a crash mid-rekey
    // is recoverable (see above)
    this.#updatePayload(config, p => ({ ...p, next }));
    rekeyDatabase(dbPath, key, newKey);
    config = readConfig() ?? config;
    this.#updatePayload(config, p => ({
      ...p,
      wrapped: next,
      next: undefined,
      rekeyPending: false,
    }));
    log.info('Rekeyed database');
    return newKey;
  }

  // Settings page

  async #getStatus(): Promise<AppLockStatus> {
    const config = readConfig();
    const payload = config ? this.#readPayload(config) : undefined;
    return {
      enabled: config != null,
      mode: config?.mode,
      autoLockMinutes: config?.autoLockMinutes ?? 0,
      lockOnScreenLock: config?.lockOnScreenLock ?? true,
      wipeAfterAttempts: payload?.wipeAfterAttempts ?? 0,
      hasDuress: payload?.duress != null,
      isKeyringSealed: config?.sealed != null,
      isKeyringAvailable: this.#deps.keyring.isAvailable(),
    };
  }

  #restartSoon(reason: string): void {
    setTimeout(() => this.lockNow(reason), RESTART_DELAY);
  }

  async #enable(mode: unknown, secret: unknown): Promise<AppLockResult> {
    if (!isMode(mode) || typeof secret !== 'string') {
      return { ok: false, error: 'invalid' };
    }
    if (validateSecret(mode, secret) !== 'ok' || readConfig()) {
      return { ok: false, error: 'invalid' };
    }

    const sqlKey = this.#deps.readStoredSQLKey();
    const wrapped = await wrapKey(secret, mode, sqlKey);
    if ((await unwrapKey(secret, wrapped)) !== sqlKey) {
      throw new Error('appLock: wrapped key did not round-trip');
    }

    this.#writePayload(
      {
        mode,
        autoLockMinutes: 5,
        lockOnScreenLock: true,
        failedAttempts: 0,
        lockedUntil: 0,
      },
      { wrapped, rekeyPending: true, wipeAfterAttempts: 0 },
      this.#deps.keyring.isAvailable()
    );
    this.#deps.clearStoredSQLKey();
    encryptSettings(sqlKey);
    log.info(`Enabled with ${mode}, restarting to rekey`);

    this.#restartSoon('rekey after enabling');
    return { ok: true, restarting: true };
  }

  async #change(
    current: unknown,
    mode: unknown,
    secret: unknown
  ): Promise<AppLockResult> {
    if (
      typeof current !== 'string' ||
      !isMode(mode) ||
      typeof secret !== 'string' ||
      validateSecret(mode, secret) !== 'ok'
    ) {
      return { ok: false, error: 'invalid' };
    }
    const config = readConfig();
    if (!config) {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    const sqlKey = await unwrapKey(current, payload.wrapped);

    if (payload.duress && (await checkVerifier(secret, payload.duress))) {
      return { ok: false, error: 'same-as-duress' };
    }

    const wrapped = await wrapKey(secret, mode, sqlKey);
    this.#updatePayload({ ...config, mode }, p => ({
      ...p,
      wrapped,
      next: undefined,
      rekeyPending: true,
      // A duress PIN can't be typed into a password field and vice versa
      duress: mode === config.mode ? p.duress : undefined,
    }));
    log.info(`Changed to ${mode}, restarting to rekey`);

    this.#restartSoon('rekey after change');
    return { ok: true, restarting: true };
  }

  async #disable(current: unknown): Promise<AppLockResult> {
    const config = readConfig();
    if (typeof current !== 'string' || !config) {
      return { ok: false, error: 'invalid' };
    }

    const sqlKey = await unwrapKey(current, this.#readPayload(config).wrapped);
    this.#deps.storeSQLKey(sqlKey);
    writeConfig(undefined);
    if (this.#deps.readStoredSQLKey() !== sqlKey) {
      writeConfig(config);
      throw new Error('appLock: restored key did not round-trip');
    }
    decryptSettings();
    log.info('Disabled');
    return { ok: true };
  }

  async #setDuress(current: unknown, duress: unknown): Promise<AppLockResult> {
    const config = readConfig();
    if (
      typeof current !== 'string' ||
      (duress != null && typeof duress !== 'string') ||
      !config
    ) {
      return { ok: false, error: 'invalid' };
    }
    const payload = this.#readPayload(config);
    await unwrapKey(current, payload.wrapped);

    if (duress == null) {
      this.#updatePayload(config, p => ({ ...p, duress: undefined }));
      log.info('Removed duress secret');
      return { ok: true };
    }

    if (validateSecret(config.mode, duress) !== 'ok') {
      return { ok: false, error: 'invalid' };
    }
    if (duress === current) {
      return { ok: false, error: 'same-as-real' };
    }

    const verifier = await createVerifier(duress);
    this.#updatePayload(config, p => ({ ...p, duress: verifier }));
    log.info('Set duress secret');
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
        wipeAfterAttempts: z
          .number()
          .refine(value => WIPE_AFTER_ATTEMPTS_OPTIONS.includes(value))
          .optional(),
      })
      .safeParse(options);
    const config = readConfig();
    if (!parsed.success || !config) {
      return { ok: false, error: 'invalid' };
    }

    const { wipeAfterAttempts, ...plain }: AppLockOptions = parsed.data;
    const next = { ...config, ...plain };
    if (wipeAfterAttempts === undefined) {
      writeConfig(next);
    } else {
      this.#updatePayload(next, p => ({ ...p, wipeAfterAttempts }));
    }
    return { ok: true };
  }
}
