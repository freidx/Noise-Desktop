// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
// Plugins run with full preload privileges by design (see PLUGINS.md)
// oxlint-disable-next-line signal-desktop/enforce-file-suffix
import vm from 'node:vm';

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { drop } from '../util/drop.std.ts';
import { BUILTIN_PLUGINS } from './builtins.dom.ts';
import { addBeforeSendHook, addCommand, addMessageHook } from './hooks.std.ts';
import type {
  PluginAPI,
  PluginInfo,
  PluginManifest,
  Unsubscribe,
} from './types.std.ts';

const log = createLogger('plugins');

const HEADER_START = '==NoisePlugin==';
const HEADER_END = '==/NoisePlugin==';

export function getPluginsDirectory(): string {
  return join(window.SignalContext.config.userDataPath, 'plugins');
}

export function getEnabledPluginIds(): ReadonlyArray<string> {
  return itemStorage.get('noise-enabled-plugins', []);
}

function getTrustedHashes(): Readonly<Record<string, string>> {
  return itemStorage.get('noise-trusted-plugin-hashes', {});
}

function hashCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

/**
 * Enables or disables a plugin. User plugins are pinned to the SHA-256 of the
 * code the user saw when enabling them, so a file swapped on disk (say, while
 * the app is locked) won't run until it's enabled again.
 */
export async function setPluginEnabled(
  id: string,
  enabled: boolean,
  sha256?: string
): Promise<void> {
  const current = new Set(getEnabledPluginIds());
  const hashes = { ...getTrustedHashes() };
  if (enabled) {
    current.add(id);
    if (sha256 != null) {
      hashes[id] = sha256;
    }
  } else {
    current.delete(id);
    delete hashes[id];
  }
  await itemStorage.put('noise-trusted-plugin-hashes', hashes);
  await itemStorage.put('noise-enabled-plugins', [...current]);
}

/**
 * Parses a userscript-style header:
 *
 *   // ==NoisePlugin==
 *   // @name        Keyword alerts
 *   // @description Notify on keywords
 *   // ==/NoisePlugin==
 */
export function parsePluginHeader(
  source: string
): Partial<Record<string, string>> {
  const start = source.indexOf(HEADER_START);
  const end = source.indexOf(HEADER_END);
  if (start === -1 || end === -1 || end < start) {
    return {};
  }

  const result: Partial<Record<string, string>> = {};
  for (const line of source
    .slice(start + HEADER_START.length, end)
    .split('\n')) {
    const match = line.match(/^\s*\/\/\s*@(\w+)\s+(.+?)\s*$/);
    if (match?.[1] && match[2]) {
      result[match[1]] = match[2];
    }
  }
  return result;
}

type UserPlugin = PluginInfo & { source: 'user'; path: string; code?: string };

async function discoverUserPlugins(): Promise<Array<UserPlugin>> {
  const dir = getPluginsDirectory();
  await mkdir(dir, { recursive: true });

  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => entry.name)
    .sort();

  return Promise.all(
    files.map(async (file): Promise<UserPlugin> => {
      const path = join(dir, file);
      const id = `user:${file.slice(0, -'.js'.length)}`;
      try {
        const code = await readFile(path, 'utf8');
        const header = parsePluginHeader(code);
        return {
          id,
          source: 'user',
          path,
          code,
          sha256: hashCode(code),
          name: header.name ?? file,
          description: header.description ?? '',
          author: header.author,
          version: header.version,
        };
      } catch (error) {
        return {
          id,
          source: 'user',
          path,
          name: file,
          description: '',
          error: Errors.toLogFormat(error),
        };
      }
    })
  );
}

export async function listPlugins(): Promise<Array<PluginInfo>> {
  const builtins: Array<PluginInfo> = BUILTIN_PLUGINS.map(
    ({ start: _start, ...manifest }) => ({ ...manifest, source: 'builtin' })
  );

  const enabled = new Set(getEnabledPluginIds());
  const hashes = getTrustedHashes();
  let user: Array<PluginInfo> = [];
  try {
    user = (await discoverUserPlugins()).map(({ code: _code, ...info }) => ({
      ...info,
      changed:
        enabled.has(info.id) &&
        info.sha256 != null &&
        hashes[info.id] !== info.sha256,
    }));
  } catch (error) {
    log.error('Failed to read plugins directory', Errors.toLogFormat(error));
  }

  return [...builtins, ...user];
}

function createPluginAPI(
  manifest: PluginManifest,
  disposers: Array<Unsubscribe>
): PluginAPI {
  const { id } = manifest;
  const prefix = `[${id}]`;
  const track = (dispose: Unsubscribe): Unsubscribe => {
    disposers.push(dispose);
    return dispose;
  };
  // Kept in the encrypted database, not localStorage, so it's covered by
  // SQLCipher and the app lock
  const getOwnStorage = () =>
    itemStorage.get('noise-plugin-storage', {})[id] ?? {};
  const putOwnStorage = (values: Readonly<Record<string, unknown>>) => {
    drop(
      itemStorage.put('noise-plugin-storage', {
        ...itemStorage.get('noise-plugin-storage', {}),
        [id]: values,
      })
    );
  };

  return {
    id,
    log: {
      info: (...args) => log.info(prefix, ...args),
      warn: (...args) => log.warn(prefix, ...args),
      error: (...args) => log.error(prefix, ...args),
    },
    addStyle(css) {
      const style = document.createElement('style');
      style.dataset.noisePlugin = id;
      style.textContent = css;
      document.head.appendChild(style);
      return track(() => style.remove());
    },
    onBeforeSend: hook => track(addBeforeSendHook(id, hook)),
    addCommand: command => track(addCommand(id, command)),
    onMessage: hook => track(addMessageHook(id, hook)),
    observe(selector, callback) {
      const seen = new WeakSet<Element>();
      const scan = () => {
        for (const element of document.querySelectorAll(selector)) {
          if (!seen.has(element)) {
            seen.add(element);
            try {
              callback(element);
            } catch (error) {
              log.error(
                prefix,
                'observe callback threw',
                Errors.toLogFormat(error)
              );
            }
          }
        }
      };
      const observer = new MutationObserver(scan);
      observer.observe(document.body, { childList: true, subtree: true });
      scan();
      return track(() => observer.disconnect());
    },
    notify(title, body) {
      new Notification(title, { body, silent: false });
    },
    storage: {
      get<T>(key: string): T | undefined {
        return getOwnStorage()[key] as T | undefined;
      },
      set(key, value) {
        // Round-trip through JSON so stored values match what comes back
        // after a restart
        putOwnStorage({
          ...getOwnStorage(),
          [key]: JSON.parse(JSON.stringify(value ?? null)),
        });
      },
      remove(key) {
        const rest = { ...getOwnStorage() };
        delete rest[key];
        putOwnStorage(rest);
      },
    },
    getReduxState: () => window.reduxStore?.getState(),
  };
}

function startPlugin(
  manifest: PluginManifest,
  run: (api: PluginAPI) => unknown
): void {
  const disposers: Array<Unsubscribe> = [];
  try {
    const result = run(createPluginAPI(manifest, disposers));
    if (typeof result === 'function') {
      disposers.push(result as Unsubscribe);
    }
    log.info(`Started ${manifest.id}`);
  } catch (error) {
    log.error(`Failed to start ${manifest.id}`, Errors.toLogFormat(error));
    for (const dispose of disposers) {
      dispose();
    }
  }
}

let enabledAtLoad: ReadonlySet<string> | undefined;

/** Plugins only (un)load on restart, so settings compare against this set. */
export function getPluginIdsEnabledAtLoad(): ReadonlySet<string> {
  return enabledAtLoad ?? new Set(getEnabledPluginIds());
}

// Built-in plugins that became settings, with the setting each one turns on
const MOVED_TO_SETTINGS: ReadonlyMap<
  string,
  | 'noise-blur-media'
  | 'noise-privacy-screen'
  | 'noise-confirm-links'
  | 'noise-slash-commands'
> = new Map([
  ['builtin:blur-media', 'noise-blur-media'],
  ['builtin:privacy-screen', 'noise-privacy-screen'],
  ['builtin:confirm-links', 'noise-confirm-links'],
  ['builtin:text-shortcuts', 'noise-slash-commands'],
  ['builtin:encoding', 'noise-slash-commands'],
]);

async function migrateMovedPlugins(): Promise<void> {
  const enabled = getEnabledPluginIds();
  if (!enabled.some(id => MOVED_TO_SETTINGS.has(id))) {
    return;
  }
  for (const id of enabled) {
    const setting = MOVED_TO_SETTINGS.get(id);
    if (setting) {
      // oxlint-disable-next-line no-await-in-loop
      await itemStorage.put(setting, true);
    }
  }
  await itemStorage.put(
    'noise-enabled-plugins',
    enabled.filter(id => !MOVED_TO_SETTINGS.has(id))
  );
}

export async function loadPlugins(): Promise<void> {
  if (enabledAtLoad) {
    return;
  }
  await migrateMovedPlugins();
  enabledAtLoad = new Set(getEnabledPluginIds());

  if (process.env.NOISE_DISABLE_PLUGINS) {
    log.warn('NOISE_DISABLE_PLUGINS is set, not loading any plugins');
    return;
  }

  const enabled = enabledAtLoad;
  if (!enabled.size) {
    return;
  }

  for (const plugin of BUILTIN_PLUGINS) {
    if (enabled.has(plugin.id)) {
      startPlugin(plugin, api => plugin.start(api));
    }
  }

  let userPlugins: Array<UserPlugin> = [];
  try {
    userPlugins = await discoverUserPlugins();
  } catch (error) {
    log.error('Failed to read plugins directory', Errors.toLogFormat(error));
  }

  const hashes = getTrustedHashes();
  for (const plugin of userPlugins) {
    const { code } = plugin;
    if (!enabled.has(plugin.id) || code == null) {
      continue;
    }
    // Hash the exact string we're about to run
    if (hashes[plugin.id] !== hashCode(code)) {
      log.warn(
        `Not starting ${plugin.id}: its code changed since it was enabled`
      );
      continue;
    }
    startPlugin(plugin, api => {
      // Compiled with node:vm so the page's Content-Security-Policy doesn't
      // block it. The plugin gets `noise` (the plugin API) as its only argument.
      const fn = vm.runInThisContext(
        `(function (noise) {"use strict";\n${code}\n})`,
        { filename: plugin.path }
      ) as (api: PluginAPI) => unknown;
      return fn(api);
    });
  }
}
