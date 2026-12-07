// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { BrowserWindow, Session } from 'electron';
import { app, ipcMain as ipc } from 'electron';
import got from 'got';
import { z } from 'zod';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import type { ProxyResult, ProxySettings } from '../ts/types/Proxy.std.ts';
import {
  DEFAULT_PROXY_SETTINGS,
  getProxyEndpoint,
  getProxyUrl,
  isStrictProxyHost,
  isValidProxyHost,
  proxySettingsSchema,
} from '../ts/types/Proxy.std.ts';
import { createProxyAgent } from '../ts/util/createProxyAgent.node.ts';
import {
  installSocketGuard,
  withProxiesAllowed,
} from '../ts/util/socketGuard.node.ts';
import * as ephemeralConfig from './ephemeral_config.main.ts';

const log = createLogger('proxy');

const CONFIG_KEY = 'noise-proxy';
const TEST_TIMEOUT = 20 * 1000;
// Give the settings page time to show its result before restarting
const RESTART_DELAY = 1500;

export type ProxyState = Readonly<{
  url: string | undefined;
  // Set when the proxy comes from the setting rather than HTTPS_PROXY; such a
  // proxy must never fall back to a direct connection.
  fromSetting: boolean;
  strict: boolean;
}>;

export type ProxyKeyring = Readonly<{
  isAvailable: () => boolean;
  encrypt: (plaintext: string) => string;
  decrypt: (hex: string) => string;
}>;

let keyring: ProxyKeyring | undefined;

// While the app lock is off the settings file is plaintext, so the password
// is sealed with the OS keyring instead, like the database key.
const storedSettingsSchema = proxySettingsSchema.extend({
  sealedPassword: z.string().optional(),
});

export function setProxyKeyring(value: ProxyKeyring): void {
  keyring = value;
}

export function readProxySettings(): ProxySettings {
  const result = storedSettingsSchema.safeParse(
    ephemeralConfig.get(CONFIG_KEY)
  );
  if (!result.success) {
    return DEFAULT_PROXY_SETTINGS;
  }
  const { sealedPassword, ...settings } = result.data;
  if (sealedPassword == null) {
    return settings;
  }
  try {
    if (!keyring) {
      throw new Error('No keyring');
    }
    return { ...settings, password: keyring.decrypt(sealedPassword) };
  } catch (error) {
    log.warn('Could not unseal the password', Errors.toLogFormat(error));
    return { ...settings, password: '' };
  }
}

function writeProxySettings(settings: ProxySettings): void {
  // With the app lock on, the whole settings file is already encrypted
  if (
    settings.password &&
    !ephemeralConfig.isEncrypted() &&
    keyring?.isAvailable()
  ) {
    ephemeralConfig.set(CONFIG_KEY, {
      ...settings,
      password: '',
      sealedPassword: keyring.encrypt(settings.password),
    });
    return;
  }
  ephemeralConfig.set(CONFIG_KEY, settings);
}

/**
 * Seals a password that's sitting in the plaintext settings file, such as
 * after the app lock is turned off.
 */
export function sealProxyPassword(): void {
  const result = storedSettingsSchema.safeParse(
    ephemeralConfig.get(CONFIG_KEY)
  );
  if (
    result.success &&
    result.data.password &&
    !ephemeralConfig.isEncrypted() &&
    keyring?.isAvailable()
  ) {
    writeProxySettings(readProxySettings());
    log.info('Sealed the password with the OS keyring');
  }
}

export function getProxyState(): ProxyState {
  const settings = readProxySettings();
  if (settings.enabled) {
    return {
      url: getProxyUrl(settings),
      fromSetting: true,
      strict: settings.strict,
    };
  }
  return {
    url: process.env.HTTPS_PROXY || process.env.https_proxy || undefined,
    fromSetting: false,
    strict: false,
  };
}

/**
 * Routes this process and the default session through the proxy setting.
 * Must run before anything opens a connection, and again after unlocking
 * since the setting is encrypted while the app is locked.
 */
export async function applyProxySetting(session: Session): Promise<void> {
  const settings = readProxySettings();
  if (!settings.enabled) {
    return;
  }

  const url = getProxyUrl(settings);
  const { host, port } = getProxyEndpoint(settings);

  // The updater and optional resources read these through got
  process.env.HTTPS_PROXY = url;
  process.env.https_proxy = url;

  // Chromium hands hostnames to SOCKS5 proxies, so this doesn't leak DNS.
  // No DIRECT fallback: if the proxy is down, requests fail.
  const proxyHost = host.includes(':') ? `[${host}]` : host;
  await session.setProxy({ proxyRules: `socks5://${proxyHost}:${port}` });

  if (settings.strict) {
    installSocketGuard({ host, port });
  }

  log.info(
    `Using ${settings.preset} proxy${settings.strict ? ', strict' : ''}`
  );
}

export function applyStrictToWindow(window: BrowserWindow): void {
  const settings = readProxySettings();
  if (settings.enabled && settings.strict) {
    window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  }
}

function validate(value: unknown): ProxySettings | undefined {
  const result = proxySettingsSchema.safeParse(value);
  if (!result.success) {
    return undefined;
  }
  const settings = result.data;
  if (settings.preset !== 'custom') {
    return settings;
  }
  const host = settings.host.trim();
  if (
    !isValidProxyHost(host) ||
    (settings.strict && !isStrictProxyHost(host))
  ) {
    return undefined;
  }
  return settings;
}

// Fetches the chat server through the proxy; any HTTP response means the
// proxy works, since only the connection matters here. The server's
// certificate is issued by Signal's own CA, not a public one.
async function testProxy(
  settings: ProxySettings,
  serverUrl: string,
  certificateAuthority: string
): Promise<ProxyResult> {
  try {
    // In strict mode the socket guard only lets the proxy in use through, and
    // the agent connects to the address the proxy's name resolves to
    const { host, port } = getProxyEndpoint(settings);
    const addresses = isIP(host)
      ? []
      : (await lookup(host, { all: true })).map(({ address }) => address);
    const agent = await createProxyAgent(getProxyUrl(settings));
    await withProxiesAllowed(
      [host, ...addresses].map(address => ({ host: address, port })),
      () =>
        got(serverUrl, {
          agent: { http: agent, https: agent },
          https: { certificateAuthority },
          throwHttpErrors: false,
          retry: { limit: 0 },
          timeout: { request: TEST_TIMEOUT },
        })
    );
    return { ok: true };
  } catch (error) {
    log.warn('Test failed', Errors.toLogFormat(error));
    return { ok: false, error: 'unreachable' };
  }
}

type Deps = Readonly<{
  getMainWindow: () => BrowserWindow | undefined;
  getServerUrl: () => string;
  getCertificateAuthority: () => string;
  relaunch: () => void;
}>;

export function installProxyHandlers(deps: Deps): void {
  sealProxyPassword();

  const handle = (
    channel: string,
    handler: (...args: Array<unknown>) => Promise<ProxyResult | ProxySettings>
  ) => {
    ipc.handle(channel, async (event, ...args) => {
      if (event.sender !== deps.getMainWindow()?.webContents) {
        log.warn(`${channel}: ignoring request from unexpected sender`);
        return { ok: false, error: 'invalid' };
      }
      try {
        return await handler(...args);
      } catch (error) {
        log.error(`${channel} failed`, Errors.toLogFormat(error));
        return { ok: false, error: 'failed' };
      }
    });
  };

  handle('proxy:get-settings', async () => readProxySettings());

  handle('proxy:test', async value => {
    const settings = validate(value);
    if (!settings) {
      return { ok: false, error: 'invalid' };
    }
    return testProxy(
      settings,
      deps.getServerUrl(),
      deps.getCertificateAuthority()
    );
  });

  handle('proxy:save', async value => {
    const settings = validate(value);
    if (!settings) {
      return { ok: false, error: 'invalid' };
    }
    writeProxySettings(settings);
    log.info('Settings changed, restarting to apply');
    setTimeout(() => {
      deps.relaunch();
      app.quit();
    }, RESTART_DELAY);
    return { ok: true, restarting: true };
  });
}
