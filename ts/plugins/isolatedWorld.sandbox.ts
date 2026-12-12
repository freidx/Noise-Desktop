// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { contextBridge, ipcRenderer, webFrame } from 'electron';

import type { PluginBridge, UserPluginFiles } from './types.std.ts';

// 0 is the page and 999 is Electron's preload world
const FIRST_WORLD_ID = 1000;
let nextWorldId = FIRST_WORLD_ID;

// Plugins can style and read the page, but can't load or send anything
// themselves: no fetch, no eval, no remote scripts or images
const WORLD_CSP = "default-src 'none'; style-src 'unsafe-inline'";

const BRIDGE_KEY = '__noisePluginBridge';

// Runs in the plugin's world. `addStyle` and `observe` hand out page elements,
// which shouldn't cross the bridge, so they're defined here.
const PRELUDE = `(() => {
  'use strict';
  const bridge = globalThis.${BRIDGE_KEY};
  const addStyle = css => {
    const style = document.createElement('style');
    style.dataset.noisePlugin = bridge.id;
    style.textContent = String(css);
    document.head.appendChild(style);
    return () => style.remove();
  };
  const observe = (selector, callback) => {
    const seen = new WeakSet();
    const scan = () => {
      for (const element of document.querySelectorAll(selector)) {
        if (!seen.has(element)) {
          seen.add(element);
          try {
            callback(element);
          } catch (error) {
            bridge.log.error('observe callback threw', error);
          }
        }
      }
    };
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
    return () => observer.disconnect();
  };
  return Object.freeze({ ...bridge, addStyle, observe });
})()`;

export function readUserPluginFiles(): Promise<UserPluginFiles> {
  return ipcRenderer.invoke('plugins:read-user-files');
}

export function openPluginsFolder(): void {
  ipcRenderer.send('plugins:open-folder');
}

/**
 * Runs a user plugin in its own isolated world: it shares the page's DOM but
 * not its JavaScript, and has no Node.js, IPC or preload globals. Its only way
 * into the app is `bridge`.
 */
export async function runPluginInIsolatedWorld({
  id,
  path,
  code,
  bridge,
}: Readonly<{
  id: string;
  path: string;
  code: string;
  bridge: PluginBridge;
}>): Promise<void> {
  const worldId = nextWorldId;
  nextWorldId += 1;

  webFrame.setIsolatedWorldInfo(worldId, {
    name: `Noise plugin ${id}`,
    securityOrigin: window.location.origin,
    csp: WORLD_CSP,
  });
  contextBridge.exposeInIsolatedWorld(worldId, BRIDGE_KEY, bridge);

  // Electron only reports that the script failed, so the plugin's own error is
  // logged from inside the world. Plugins only unload on restart, so a
  // returned cleanup function isn't needed, and couldn't cross back anyway.
  await webFrame.executeJavaScriptInIsolatedWorld(worldId, [
    {
      code: `try {
  (function (noise) {"use strict";\n${code}\n})(${PRELUDE});
} catch (error) {
  globalThis.${BRIDGE_KEY}.log.error('Failed to start:', error);
  throw error;
}
undefined;`,
      url: `file://${encodeURI(path)}`,
    },
  ]);
}
