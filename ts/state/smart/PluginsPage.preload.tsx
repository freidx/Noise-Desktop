// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// TODO: Move these IPC calls into phase0-sandbox.sandbox.ts like upstream's
// oxlint-disable signal-desktop/enforce-file-suffix
import { ipcRenderer } from 'electron';
import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { useSelector } from 'react-redux';

import { PluginsPage } from '../../components/PluginsPage.dom.tsx';
import type { PluginInfo } from '../../plugins/types.std.ts';
import {
  getEnabledPluginIds,
  getPluginIdsEnabledAtLoad,
  listPlugins,
  setPluginEnabled,
} from '../../plugins/loader.preload.ts';
import { drop } from '../../util/drop.std.ts';
import { getIntl } from '../selectors/user.std.ts';

export function SmartPluginsPage(): JSX.Element {
  const i18n = useSelector(getIntl);
  const [plugins, setPlugins] = useState<ReadonlyArray<PluginInfo>>();
  const [enabledIds, setEnabledIds] = useState<ReadonlySet<string>>(
    () => new Set(getEnabledPluginIds())
  );
  // Re-trusting a changed plugin doesn't change the enabled set, but still
  // needs a restart to load the new code
  const [hasRetrusted, setHasRetrusted] = useState(false);

  const reload = useCallback(async () => {
    setPlugins(await listPlugins());
  }, []);

  useEffect(() => {
    let canceled = false;
    const load = async () => {
      const value = await listPlugins();
      if (!canceled) {
        setPlugins(value);
      }
    };
    drop(load());
    return () => {
      canceled = true;
    };
  }, []);

  const enabledAtStartup = getPluginIdsEnabledAtLoad();
  const needsRestart =
    hasRetrusted ||
    enabledIds.size !== enabledAtStartup.size ||
    [...enabledIds].some(id => !enabledAtStartup.has(id));

  return (
    <PluginsPage
      i18n={i18n}
      plugins={plugins}
      enabledIds={enabledIds}
      needsRestart={needsRestart}
      onToggle={(id, enabled) => {
        const plugin = plugins?.find(item => item.id === id);
        const next = new Set(enabledIds);
        if (enabled) {
          next.add(id);
        } else {
          next.delete(id);
        }
        if (enabled && plugin?.changed) {
          setHasRetrusted(true);
        }
        setEnabledIds(next);
        drop(
          (async () => {
            await setPluginEnabled(id, enabled, plugin?.sha256);
            await reload();
          })()
        );
      }}
      onOpenFolder={() => ipcRenderer.send('open-plugins-folder')}
      onReload={() => drop(reload())}
      onRestart={() => window.SignalContext.restartApp()}
    />
  );
}
