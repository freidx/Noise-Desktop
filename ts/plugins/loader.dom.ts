// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { toHex } from '../Bytes.std.ts';
import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { drop } from '../util/drop.std.ts';
import { BUILTIN_PLUGINS } from './builtins.dom.ts';
import { addBeforeSendHook, addCommand, addMessageHook } from './hooks.std.ts';
import { PLUGIN_GRANTS } from './types.std.ts';
import type {
  PluginAPI,
  PluginBridge,
  PluginGrant,
  PluginInfo,
  PluginManifest,
  Unsubscribe,
  UserPluginFiles,
} from './types.std.ts';

const log = createLogger('plugins');

const HEADER_START = '==NoisePlugin==';
const HEADER_END = '==/NoisePlugin==';

export function getEnabledPluginIds(): ReadonlyArray<string> {
  return itemStorage.get('noise-enabled-plugins', []);
}

function getTrustedHashes(): Readonly<Record<string, string>> {
  return itemStorage.get('noise-trusted-plugin-hashes', {});
}

async function hashCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(code)
  );
  return toHex(new Uint8Array(digest));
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
function parsePluginHeader(source: string): {
  fields: Partial<Record<string, string>>;
  grants: Array<string>;
} {
  const fields: Partial<Record<string, string>> = {};
  const grants: Array<string> = [];
  const start = source.indexOf(HEADER_START);
  const end = source.indexOf(HEADER_END);
  if (start === -1 || end === -1 || end < start) {
    return { fields, grants };
  }

  for (const line of source
    .slice(start + HEADER_START.length, end)
    .split('\n')) {
    const match = line.match(/^\s*\/\/\s*@(\w+)\s+(.+?)\s*$/);
    if (match?.[1] && match[2]) {
      // `@grant` can repeat and list several, e.g. `@grant messages send`
      if (match[1] === 'grant') {
        grants.push(...match[2].split(/[\s,]+/).filter(Boolean));
      } else {
        fields[match[1]] = match[2];
      }
    }
  }
  return { fields, grants };
}

function isPluginGrant(value: string): value is PluginGrant {
  return (PLUGIN_GRANTS as ReadonlyArray<string>).includes(value);
}

const ALL_GRANTS: ReadonlySet<PluginGrant> = new Set(PLUGIN_GRANTS);

// First failure of each plugin this session, shown on the Plugins page so a
// plugin that stopped working (say, one from before @grant) doesn't do so
// silently
const runtimeErrors = new Map<string, string>();

function noteRuntimeError(id: string, error: unknown): void {
  if (!runtimeErrors.has(id)) {
    runtimeErrors.set(
      id,
      error instanceof Error ? error.message : String(error)
    );
  }
}

type UserPlugin = PluginInfo & { source: 'user'; path: string; code?: string };

async function discoverUserPlugins(): Promise<{
  disabled: boolean;
  plugins: Array<UserPlugin>;
}> {
  const { disabled, files }: UserPluginFiles =
    await window.IPC.plugins.readUserFiles();

  const plugins = await Promise.all(
    files.map(async ({ file, path, code, error }): Promise<UserPlugin> => {
      const id = `user:${file.slice(0, -'.js'.length)}`;
      if (code == null) {
        return {
          id,
          source: 'user',
          path,
          name: file,
          description: '',
          error,
        };
      }
      const { fields, grants } = parsePluginHeader(code);
      const unknownGrants = grants.filter(grant => !isPluginGrant(grant));
      return {
        id,
        source: 'user',
        path,
        code,
        sha256: await hashCode(code),
        name: fields.name ?? file,
        description: fields.description ?? '',
        author: fields.author,
        version: fields.version,
        grants: [...new Set(grants.filter(isPluginGrant))],
        error: unknownGrants.length
          ? `Unknown @grant: ${unknownGrants.join(', ')}`
          : undefined,
      };
    })
  );
  return { disabled, plugins };
}

export async function listPlugins(): Promise<Array<PluginInfo>> {
  const builtins: Array<PluginInfo> = BUILTIN_PLUGINS.map(
    ({ start: _start, ...manifest }) => ({ ...manifest, source: 'builtin' })
  );

  const enabled = new Set(getEnabledPluginIds());
  const hashes = getTrustedHashes();
  let user: Array<PluginInfo> = [];
  try {
    const { plugins } = await discoverUserPlugins();
    user = plugins.map(({ code: _code, ...info }) => ({
      ...info,
      runtimeError: runtimeErrors.get(info.id),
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

/**
 * Everything except page access. User plugins get only this, across the
 * context bridge.
 */
function createPluginBridge(
  manifest: PluginManifest,
  disposers: Array<Unsubscribe>,
  grants: ReadonlySet<PluginGrant>
): PluginBridge {
  const { id } = manifest;
  const prefix = `[${id}]`;
  const track = (dispose: Unsubscribe): Unsubscribe => {
    disposers.push(dispose);
    return dispose;
  };
  // Checked here, outside the plugin's reach
  const requireGrant = (grant: PluginGrant): void => {
    if (!grants.has(grant)) {
      const error = new Error(`Needs "// @grant ${grant}" in its header`);
      noteRuntimeError(id, error);
      throw error;
    }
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
    onBeforeSend: hook => {
      requireGrant('send');
      return track(addBeforeSendHook(id, hook));
    },
    addCommand: command => {
      requireGrant('send');
      try {
        return track(addCommand(id, command));
      } catch (error) {
        noteRuntimeError(id, error);
        throw error;
      }
    },
    onMessage: hook => {
      requireGrant('messages');
      return track(addMessageHook(id, hook));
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
    getReduxState: () => {
      requireGrant('state');
      return window.reduxStore?.getState();
    },
  };
}

/** The full API, for built-in plugins that run alongside Noise's own code. */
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

  return {
    ...createPluginBridge(manifest, disposers, ALL_GRANTS),
    addStyle(css) {
      const style = document.createElement('style');
      style.dataset.noisePlugin = id;
      style.textContent = css;
      document.head.appendChild(style);
      return track(() => style.remove());
    },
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

let hasStartedUserPlugin = false;

/**
 * True once a user plugin has run this session. It shares the page, so
 * nothing on it (link addresses, the app's own dialogs) can be trusted to be
 * what Noise rendered.
 */
export function haveUserPluginsRun(): boolean {
  return hasStartedUserPlugin;
}

function startUserPlugin(plugin: UserPlugin, code: string): void {
  hasStartedUserPlugin = true;
  const disposers: Array<Unsubscribe> = [];
  const cleanUp = () => {
    for (const dispose of disposers) {
      dispose();
    }
  };

  drop(
    (async () => {
      try {
        await window.IPC.plugins.runInIsolatedWorld({
          id: plugin.id,
          path: plugin.path,
          code,
          bridge: createPluginBridge(plugin, disposers, new Set(plugin.grants)),
        });
        log.info(`Started ${plugin.id}`);
      } catch (error) {
        log.error(`Failed to start ${plugin.id}`, Errors.toLogFormat(error));
        noteRuntimeError(plugin.id, error);
        cleanUp();
      }
    })()
  );
}

export async function loadPlugins(): Promise<void> {
  if (enabledAtLoad) {
    return;
  }
  await migrateMovedPlugins();
  enabledAtLoad = new Set(getEnabledPluginIds());

  const enabled = enabledAtLoad;
  if (!enabled.size) {
    return;
  }

  let userPlugins: Array<UserPlugin> = [];
  let disabled = false;
  try {
    ({ disabled, plugins: userPlugins } = await discoverUserPlugins());
  } catch (error) {
    log.error('Failed to read plugins directory', Errors.toLogFormat(error));
  }
  if (disabled) {
    log.warn('NOISE_DISABLE_PLUGINS is set, not loading any plugins');
    return;
  }

  for (const plugin of BUILTIN_PLUGINS) {
    if (enabled.has(plugin.id)) {
      startPlugin(plugin, api => plugin.start(api));
    }
  }

  const hashes = getTrustedHashes();
  for (const plugin of userPlugins) {
    const { code } = plugin;
    if (!enabled.has(plugin.id) || code == null || plugin.error != null) {
      continue;
    }
    // Hash the exact string we're about to run
    // oxlint-disable-next-line no-await-in-loop
    if (hashes[plugin.id] !== (await hashCode(code))) {
      log.warn(
        `Not starting ${plugin.id}: its code changed since it was enabled`
      );
      continue;
    }
    startUserPlugin(plugin, code);
  }
}
