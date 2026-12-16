// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useState } from 'react';
import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type { PluginGrant, PluginInfo } from '../plugins/types.std.ts';
import { AxoConfirmDialog } from '../axo/dialogs/AxoConfirmDialog.dom.tsx';
import { AxoClickableItem } from '../axo/items/AxoClickableItem.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoSwitchItem } from '../axo/items/AxoSwitchItem.dom.tsx';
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

function getGrantText(i18n: LocalizerType, grant: PluginGrant): string {
  switch (grant) {
    case 'messages':
      return i18n('icu:PluginsPage__grant--messages');
    case 'send':
      return i18n('icu:PluginsPage__grant--send');
    case 'state':
      return i18n('icu:PluginsPage__grant--state');
    default:
      throw new Error(`Unknown plugin grant: ${grant satisfies never}`);
  }
}

function getGrantsText(
  i18n: LocalizerType,
  grants: ReadonlyArray<PluginGrant> | undefined
): string | undefined {
  if (!grants?.length) {
    return undefined;
  }
  const list = new Intl.ListFormat(i18n.getLocale(), {
    type: 'conjunction',
  });
  return i18n('icu:PluginsPage__grants', {
    permissions: list.format(grants.map(grant => getGrantText(i18n, grant))),
  });
}

function ConfirmUserPluginDialog({
  i18n,
  plugin,
  onConfirm,
  onClose,
}: {
  i18n: LocalizerType;
  plugin: PluginInfo;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element {
  const grants = plugin.grants ?? [];
  return (
    <AxoConfirmDialog.Root
      open
      onOpenChange={open => {
        if (!open) {
          onClose();
        }
      }}
      title={i18n('icu:PluginsPage__confirm--title', { name: plugin.name })}
      description={
        <>
          <p>{i18n('icu:PluginsPage__confirm--body')}</p>
          {grants.length > 0 && (
            <>
              <p>{i18n('icu:PluginsPage__confirm--grants')}</p>
              <ul>
                {grants.map(grant => (
                  <li key={grant}>{getGrantText(i18n, grant)}</li>
                ))}
              </ul>
            </>
          )}
          {grants.includes('send') && (
            <p>{i18n('icu:PluginsPage__confirm--send-warning')}</p>
          )}
          <p>{i18n('icu:PluginsPage__confirm--trust')}</p>
        </>
      }
    >
      <AxoConfirmDialog.Cancel />
      <AxoConfirmDialog.Action variant="strong-destructive" onClick={onConfirm}>
        {i18n('icu:PluginsPage__confirm--action')}
      </AxoConfirmDialog.Action>
    </AxoConfirmDialog.Root>
  );
}

function PluginItem({
  i18n,
  plugin,
  checked,
  onToggle,
}: {
  i18n: LocalizerType;
  plugin: PluginInfo;
  checked: boolean;
  onToggle: (id: string, enabled: boolean) => void;
}): JSX.Element {
  const meta = [plugin.version && `v${plugin.version}`, plugin.author]
    .filter(Boolean)
    .join(' · ');
  let description: string;
  if (plugin.error != null) {
    ({ error: description } = plugin);
  } else if (plugin.changed) {
    description = i18n('icu:PluginsPage__changed');
  } else if (plugin.runtimeError != null && checked) {
    description = i18n('icu:PluginsPage__runtime-error', {
      error: plugin.runtimeError,
    });
  } else {
    description = [plugin.description, meta, getGrantsText(i18n, plugin.grants)]
      .filter(Boolean)
      .join(' — ');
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
  const [pendingPlugin, setPendingPlugin] = useState<PluginInfo>();

  if (!plugins) {
    return null;
  }

  // Turning on a user plugin (or trusting its changed code) asks first
  const onUserToggle = (id: string, enabled: boolean) => {
    const plugin = plugins.find(item => item.id === id);
    if (enabled && plugin) {
      setPendingPlugin(plugin);
    } else {
      onToggle(id, enabled);
    }
  };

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
            i18n={i18n}
            plugin={plugin}
            checked={enabledIds.has(plugin.id)}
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
            i18n={i18n}
            plugin={plugin}
            checked={enabledIds.has(plugin.id)}
            onToggle={onUserToggle}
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
      {pendingPlugin && (
        <ConfirmUserPluginDialog
          i18n={i18n}
          plugin={pendingPlugin}
          onConfirm={() => {
            onToggle(pendingPlugin.id, true);
            setPendingPlugin(undefined);
          }}
          onClose={() => setPendingPlugin(undefined)}
        />
      )}
    </AxoList.Group>
  );
}
