// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { z } from 'zod';

export type ProxyPreset = 'tor' | 'torBrowser' | 'custom';

export const PROXY_PRESETS: ReadonlyArray<ProxyPreset> = [
  'tor',
  'torBrowser',
  'custom',
];

const PRESET_ENDPOINTS = {
  tor: { host: '127.0.0.1', port: 9050 },
  torBrowser: { host: '127.0.0.1', port: 9150 },
} as const;

export const MAX_PROXY_FIELD_LENGTH = 255;

export const proxySettingsSchema = z.object({
  enabled: z.boolean(),
  preset: z.enum(['tor', 'torBrowser', 'custom']),
  host: z.string().max(MAX_PROXY_FIELD_LENGTH),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(MAX_PROXY_FIELD_LENGTH),
  password: z.string().max(MAX_PROXY_FIELD_LENGTH),
  strict: z.boolean(),
});

export type ProxySettings = z.infer<typeof proxySettingsSchema>;

export const DEFAULT_PROXY_SETTINGS: ProxySettings = {
  enabled: false,
  preset: 'tor',
  host: '',
  port: 1080,
  username: '',
  password: '',
  strict: true,
};

export type ProxyResult =
  | Readonly<{ ok: true; restarting?: boolean }>
  | Readonly<{ ok: false; error: 'invalid' | 'unreachable' | 'failed' }>;

export function getProxyEndpoint(
  settings: ProxySettings
): Readonly<{ host: string; port: number }> {
  if (settings.preset === 'custom') {
    return { host: settings.host.trim(), port: settings.port };
  }
  return PRESET_ENDPOINTS[settings.preset];
}

export function isValidProxyHost(host: string): boolean {
  if (!host) {
    return false;
  }
  try {
    // Brackets let URL accept IPv6 literals
    const hostname = host.includes(':') ? `[${host}]` : host;
    const parsed = new URL(`socks5h://${hostname}:1`).hostname;
    // Anything that spills into the path or userinfo changes the hostname
    return parsed.toLowerCase() === hostname.toLowerCase();
  } catch {
    return false;
  }
}

const IPV4_PATTERN =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/**
 * Whether "Block connections outside the proxy" can work with this host. The
 * proxy agent connects to the address a name resolves to, which the socket
 * guard can't match back to the name, so only addresses and localhost work.
 */
export function isStrictProxyHost(host: string): boolean {
  const hostname = host.trim().toLowerCase();
  return (
    hostname === 'localhost' ||
    hostname.includes(':') ||
    IPV4_PATTERN.test(hostname)
  );
}

// Always socks5h so the proxy resolves hostnames; plain socks5 would look
// them up locally and leak which servers we talk to.
export function getProxyUrl(settings: ProxySettings): string {
  const { host, port } = getProxyEndpoint(settings);
  const url = new URL('socks5h://placeholder');
  url.hostname = host.includes(':') ? `[${host}]` : host;
  url.port = String(port);
  if (settings.username) {
    url.username = encodeURIComponent(settings.username);
    url.password = encodeURIComponent(settings.password);
  }
  return url.toString().replace(/\/$/, '');
}
