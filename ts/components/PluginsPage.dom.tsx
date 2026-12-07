// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type { PluginInfo } from '../plugins/types.std.ts';
import { AxoClickableItem } from '../../packages/axo/src/items/AxoClickableItem.dom.tsx';
import { AxoList } from '../../packages/axo/src/items/AxoList.dom.tsx';
import { AxoSwitchItem } from '../../packages/axo/src/items/AxoSwitchItem.dom.tsx';
import { PreferencesList } from './preferences/PreferencesList.dom.tsx';

export type PropsType = {
  i18n: LocalizerType;
  plugins: ReadonlyArray<PluginInfo> | undefined;
  enabledIds: ReadonlySet<string>;
  needsRestart: boolean;
  onToggle: (id: string, enabled: boolean) => void;
  onOpenFolder: () => void;
  onReload: () => void;
  onRestart: () => void;
};

function PluginItem({
  plugin,
  checked,
  changedText,
  onToggle,
}: {
  plugin: PluginInfo;
  checked: boolean;
  changedText: string;
  onToggle: (id: string, enabled: boolean) => void;
}): JSX.Element {
  const meta = [plugin.version && `v${plugin.version}`, plugin.author]
    .filter(Boolean)
    .join(' · ');
  let description: string;
  if (plugin.error != null) {
    ({ error: description } = plugin);
  } else if (plugin.changed) {
    description = changedText;
  } else {
    description = [plugin.description, meta].filter(Boolean).join(' — ');
  }
  return (
    <AxoSwitchItem.Root
      label={plugin.name}
      description={description}
      disabled={plugin.error != null}
      // A changed plugin isn't loaded; turning it on trusts the new code
      checked={checked && !plugin.changed}
      onCheckedChange={value => onToggle(plugin.id, value)}
    />
  );
}

export function PluginsPage({
  i18n,
  plugins,
  enabledIds,
  needsRestart,
  onToggle,
  onOpenFolder,
  onReload,
  onRestart,
}: PropsType): JSX.Element | null {
  if (!plugins) {
    return null;
  }

  const builtins = plugins.filter(plugin => plugin.source === 'builtin');
  const userPlugins = plugins.filter(plugin => plugin.source === 'user');

  return (
    <AxoList.Group>
      {needsRestart && (
        <PreferencesList>
          <AxoClickableItem.Root
            symbol="rotate"
            label={i18n('icu:PluginsPage__restart')}
            description={i18n('icu:PluginsPage__restart--description')}
            onClick={onRestart}
          />
        </PreferencesList>
      )}
      <PreferencesList label={i18n('icu:PluginsPage__builtin')}>
        {builtins.map(plugin => (
          <PluginItem
            key={plugin.id}
            plugin={plugin}
            checked={enabledIds.has(plugin.id)}
            changedText={i18n('icu:PluginsPage__changed')}
            onToggle={onToggle}
          />
        ))}
      </PreferencesList>
      <PreferencesList
        label={i18n('icu:PluginsPage__user')}
        footerDescription={i18n('icu:PluginsPage__user--warning')}
      >
        {userPlugins.map(plugin => (
          <PluginItem
            key={plugin.id}
            plugin={plugin}
            checked={enabledIds.has(plugin.id)}
            changedText={i18n('icu:PluginsPage__changed')}
            onToggle={onToggle}
          />
        ))}
        <AxoClickableItem.Root
          symbol="folder"
          label={i18n('icu:PluginsPage__open-folder')}
          description={
            userPlugins.length === 0
              ? i18n('icu:PluginsPage__empty')
              : undefined
          }
          arrow="external-link"
          onClick={onOpenFolder}
        />
        <AxoClickableItem.Root
          symbol="rotate"
          label={i18n('icu:PluginsPage__reload')}
          onClick={onReload}
        />
      </PreferencesList>
    </AxoList.Group>
  );
}
