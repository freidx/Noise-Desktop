// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import net from 'node:net';

import { createLogger } from '../logging/log.std.ts';

const log = createLogger('socketGuard');

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

type Endpoint = Readonly<{ host: string; port: number }>;
type Target = Endpoint | Readonly<{ path: string }>;

function normalizeHost(host: string): string {
  return host.replace(/^\[|\]$/g, '').toLowerCase();
}

function isLoopback(host: string): boolean {
  return LOOPBACK_HOSTS.has(host) || host.startsWith('127.');
}

// Mirrors the argument forms Socket#connect accepts: (options), (port, host),
// (path), and the pre-normalized array that net.connect() passes along.
function getTarget(args: ReadonlyArray<unknown>): Target | undefined {
  let [first] = args;
  if (Array.isArray(first)) {
    [first] = first;
  }
  if (typeof first === 'number') {
    const host = typeof args[1] === 'string' ? args[1] : 'localhost';
    return { host: normalizeHost(host), port: first };
  }
  if (typeof first === 'string') {
    const port = Number(first);
    return Number.isInteger(port)
      ? { host: 'localhost', port }
      : { path: first };
  }
  if (first && typeof first === 'object') {
    const options = first as { path?: unknown; host?: unknown; port?: unknown };
    if (typeof options.path === 'string') {
      return { path: options.path };
    }
    const host = typeof options.host === 'string' ? options.host : 'localhost';
    return { host: normalizeHost(host), port: Number(options.port) };
  }
  return undefined;
}

export function isAllowedTarget(
  target: Target | undefined,
  proxy: Endpoint
): boolean {
  if (!target) {
    return false;
  }
  // Unix sockets and named pipes are local IPC
  if ('path' in target) {
    return true;
  }
  if (target.port !== proxy.port) {
    return false;
  }
  const proxyHost = normalizeHost(proxy.host);
  if (target.host === proxyHost) {
    return true;
  }
  // The proxy agent connects to the resolved address of the proxy host
  return isLoopback(proxyHost) && isLoopback(target.host);
}

let installed = false;
// The proxy in use, plus any being tested
const allowedProxies = new Set<Endpoint>();

/**
 * Makes every Node socket in this process fail unless it goes to the proxy.
 * TLS, HTTP and WebSocket clients all connect through Socket#connect, so
 * this covers them. Native code (libsignal, RingRTC) is not affected.
 */
export function installSocketGuard(proxy: Endpoint): void {
  if (installed) {
    return;
  }
  installed = true;
  allowedProxies.add(proxy);

  const { connect } = net.Socket.prototype;
  net.Socket.prototype.connect = function guardedConnect(
    this: net.Socket,
    ...args: Array<unknown>
  ) {
    const target = getTarget(args);
    const allowed = Array.from(allowedProxies);
    if (allowed.some(endpoint => isAllowedTarget(target, endpoint))) {
      return Reflect.apply(connect, this, args);
    }
    const where =
      target && 'host' in target ? `${target.host}:${target.port}` : 'unknown';
    log.warn(`Blocked connection outside the proxy to ${where}`);
    process.nextTick(() =>
      this.destroy(new Error('Connection blocked: not through the proxy'))
    );
    return this;
  } as typeof connect;

  log.info('Installed');
}

/** True in strict proxy mode, once nothing may connect outside the proxy. */
export function isSocketGuardInstalled(): boolean {
  return installed;
}

/**
 * Lets connections to `proxies` through while `fn` runs, such as to test a
 * proxy before switching to it.
 */
export async function withProxiesAllowed<T>(
  proxies: ReadonlyArray<Endpoint>,
  fn: () => Promise<T>
): Promise<T> {
  const entries = proxies.map(proxy => ({ ...proxy }));
  for (const entry of entries) {
    allowedProxies.add(entry);
  }
  try {
    return await fn();
  } finally {
    for (const entry of entries) {
      allowedProxies.delete(entry);
    }
  }
}
