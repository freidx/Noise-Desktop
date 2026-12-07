// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { BrowserWindow, Session } from 'electron';
import { app, ipcMain as ipc } from 'electron';
import got from 'got';

import { createLogger } from '../ts/logging/log.std.ts';
import * as Errors from '../ts/types/errors.std.ts';
import type { ProxyResult, ProxySettings } from '../ts/types/Proxy.std.ts';
import {
  DEFAULT_PROXY_SETTINGS,
  getProxyEndpoint,
  getProxyUrl,
  isValidProxyHost,
  proxySettingsSchema,
} from '../ts/types/Proxy.std.ts';
import { createProxyAgent } from '../ts/util/createProxyAgent.node.ts';
import { installSocketGuard } from '../ts/util/socketGuard.node.ts';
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

export function readProxySettings(): ProxySettings {
  const result = proxySettingsSchema.safeParse(ephemeralConfig.get(CONFIG_KEY));
  return result.success ? result.data : DEFAULT_PROXY_SETTINGS;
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
  if (settings.preset === 'custom' && !isValidProxyHost(settings.host.trim())) {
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
    const agent = await createProxyAgent(getProxyUrl(settings));
    await got(serverUrl, {
      agent: { http: agent, https: agent },
      https: { certificateAuthority },
      throwHttpErrors: false,
      retry: { limit: 0 },
      timeout: { request: TEST_TIMEOUT },
    });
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
    ephemeralConfig.set(CONFIG_KEY, settings);
    log.info('Settings changed, restarting to apply');
    setTimeout(() => {
      deps.relaunch();
      app.quit();
    }, RESTART_DELAY);
    return { ok: true, restarting: true };
  });
}
