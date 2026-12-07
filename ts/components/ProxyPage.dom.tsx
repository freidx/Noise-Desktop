// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useId, useState } from 'react';
import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type {
  ProxyPreset,
  ProxyResult,
  ProxySettings,
} from '../types/Proxy.std.ts';
import {
  MAX_PROXY_FIELD_LENGTH,
  PROXY_PRESETS,
  getProxyEndpoint,
  isStrictProxyHost,
  isValidProxyHost,
} from '../types/Proxy.std.ts';
import { tw } from '../axo/tw.dom.tsx';
import { AxoButton } from '../axo/AxoButton.dom.tsx';
import { AxoPasswordField } from '../axo/fields/AxoPasswordField.dom.tsx';
import { AxoTextField } from '../axo/fields/AxoTextField.dom.tsx';
import { AxoFieldList } from '../axo/items/AxoFieldList.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoRadioGroupList } from '../axo/items/AxoRadioGroupList.dom.tsx';
import { AxoSwitchItem } from '../axo/items/AxoSwitchItem.dom.tsx';
import { PreferencesList } from './preferences/PreferencesList.dom.tsx';
import { drop } from '../util/drop.std.ts';

export type PropsType = {
  i18n: LocalizerType;
  savedSettings: ProxySettings;
  onTest: (settings: ProxySettings) => Promise<ProxyResult>;
  /** Restarts the app on success */
  onSave: (settings: ProxySettings) => Promise<ProxyResult>;
};

type Status =
  | { kind: 'idle' }
  | { kind: 'testing' }
  | { kind: 'saving' }
  | { kind: 'restarting' }
  | { kind: 'test-ok' }
  | { kind: 'error'; message: string };

function getPresetLabel(i18n: LocalizerType, preset: ProxyPreset): string {
  switch (preset) {
    case 'tor':
      return i18n('icu:ProxyPage__preset--tor');
    case 'torBrowser':
      return i18n('icu:ProxyPage__preset--tor-browser');
    default:
      return i18n('icu:ProxyPage__preset--custom');
  }
}

function resultToError(
  i18n: LocalizerType,
  result: ProxyResult
): string | undefined {
  if (result.ok) {
    return undefined;
  }
  switch (result.error) {
    case 'invalid':
      return i18n('icu:ProxyPage__error--invalid');
    case 'unreachable':
      return i18n('icu:ProxyPage__error--unreachable');
    default:
      return i18n('icu:ProxyPage__error--failed');
  }
}

function TextInput({
  label,
  value,
  onChange,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: 'numeric';
}): JSX.Element {
  const id = useId();
  return (
    <AxoFieldList.Item>
      <label htmlFor={id} className={tw('sr-only')}>
        {label}
      </label>
      <AxoTextField.Root
        id={id}
        value={value}
        onValueChange={onChange}
        maxGraphemes={MAX_PROXY_FIELD_LENGTH}
        maxBytes={MAX_PROXY_FIELD_LENGTH * 4}
      >
        <AxoTextField.Input
          placeholder={label}
          inputMode={inputMode}
          spellCheck={false}
          autoComplete="off"
        />
      </AxoTextField.Root>
    </AxoFieldList.Item>
  );
}

export function ProxyPage({
  i18n,
  savedSettings,
  onTest,
  onSave,
}: PropsType): JSX.Element {
  const [draft, setDraft] = useState<ProxySettings>(savedSettings);
  const [portText, setPortText] = useState(String(savedSettings.port));
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const passwordId = useId();

  if (status.kind === 'restarting') {
    return (
      <p className={tw('p-4 type-body-medium text-secondary')}>
        {i18n('icu:ProxyPage__restarting')}
      </p>
    );
  }

  const update = (changes: Partial<ProxySettings>) => {
    setDraft({ ...draft, ...changes });
    setStatus({ kind: 'idle' });
  };

  // Returns the draft with the typed port, or undefined with an error shown
  const getValidDraft = (): ProxySettings | undefined => {
    if (draft.preset !== 'custom') {
      return draft;
    }
    const port = Number(portText);
    if (
      !isValidProxyHost(draft.host.trim()) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      setStatus({
        kind: 'error',
        message: i18n('icu:ProxyPage__error--invalid'),
      });
      return undefined;
    }
    if (draft.strict && !isStrictProxyHost(draft.host)) {
      setStatus({
        kind: 'error',
        message: i18n('icu:ProxyPage__error--strict-host'),
      });
      return undefined;
    }
    return { ...draft, host: draft.host.trim(), port };
  };

  const test = async () => {
    const settings = getValidDraft();
    if (!settings) {
      return;
    }
    setStatus({ kind: 'testing' });
    let result: ProxyResult;
    try {
      result = await onTest(settings);
    } catch {
      result = { ok: false, error: 'failed' };
    }
    const message = resultToError(i18n, result);
    setStatus(message ? { kind: 'error', message } : { kind: 'test-ok' });
  };

  const save = async () => {
    const settings = draft.enabled ? getValidDraft() : draft;
    if (!settings) {
      return;
    }
    setStatus({ kind: 'saving' });
    let result: ProxyResult;
    try {
      result = await onSave(settings);
    } catch {
      result = { ok: false, error: 'failed' };
    }
    const message = resultToError(i18n, result);
    setStatus(message ? { kind: 'error', message } : { kind: 'restarting' });
  };

  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(savedSettings) ||
    (draft.preset === 'custom' && portText !== String(savedSettings.port));

  let statusText: string | undefined;
  if (status.kind === 'test-ok') {
    statusText = i18n('icu:ProxyPage__test-ok');
  } else if (status.kind === 'error') {
    statusText = status.message;
  }

  return (
    <AxoList.Group>
      <p className={tw('px-4 type-body-small text-secondary')}>
        {i18n('icu:ProxyPage__description')}
      </p>
      <PreferencesList>
        <AxoSwitchItem.Root
          label={i18n('icu:ProxyPage__enable')}
          checked={draft.enabled}
          onCheckedChange={enabled =>
            // Turning the proxy on starts with strict mode on
            update(
              enabled && !savedSettings.enabled
                ? { enabled, strict: true }
                : { enabled }
            )
          }
        />
      </PreferencesList>
      {draft.enabled && (
        <>
          <AxoRadioGroupList.Root
            title={i18n('icu:ProxyPage__preset')}
            value={draft.preset}
            onValueChange={value => {
              const preset = PROXY_PRESETS.find(item => item === value);
              if (preset) {
                update({ preset });
              }
            }}
          >
            {PROXY_PRESETS.map(preset => {
              const { host, port } = getProxyEndpoint({ ...draft, preset });
              return (
                <AxoRadioGroupList.Item key={preset} value={preset}>
                  <AxoRadioGroupList.Label>
                    {getPresetLabel(i18n, preset)}
                  </AxoRadioGroupList.Label>
                  {preset !== 'custom' && (
                    <AxoRadioGroupList.Description>
                      {`${host}:${port}`}
                    </AxoRadioGroupList.Description>
                  )}
                </AxoRadioGroupList.Item>
              );
            })}
          </AxoRadioGroupList.Root>
          {draft.preset === 'custom' && (
            <AxoFieldList.Root
              footerDescription={i18n('icu:ProxyPage__custom--footer')}
            >
              <TextInput
                label={i18n('icu:ProxyPage__host')}
                value={draft.host}
                onChange={host => update({ host })}
              />
              <TextInput
                label={i18n('icu:ProxyPage__port')}
                value={portText}
                inputMode="numeric"
                onChange={value => {
                  setPortText(value.replace(/\D/g, ''));
                  setStatus({ kind: 'idle' });
                }}
              />
              <TextInput
                label={i18n('icu:ProxyPage__username')}
                value={draft.username}
                onChange={username => update({ username })}
              />
              <AxoFieldList.Item>
                <label htmlFor={passwordId} className={tw('sr-only')}>
                  {i18n('icu:ProxyPage__password')}
                </label>
                <AxoPasswordField.Root
                  id={passwordId}
                  value={draft.password}
                  onValueChange={password => update({ password })}
                  maxGraphemes={MAX_PROXY_FIELD_LENGTH}
                  maxBytes={MAX_PROXY_FIELD_LENGTH * 4}
                >
                  <AxoPasswordField.Input
                    placeholder={i18n('icu:ProxyPage__password')}
                    autoComplete="new-password"
                  />
                  <AxoPasswordField.Reveal />
                </AxoPasswordField.Root>
              </AxoFieldList.Item>
            </AxoFieldList.Root>
          )}
          <PreferencesList
            footerDescription={i18n('icu:ProxyPage__strict--footer')}
          >
            <AxoSwitchItem.Root
              label={i18n('icu:ProxyPage__strict')}
              checked={draft.strict}
              onCheckedChange={strict => update({ strict })}
            />
          </PreferencesList>
        </>
      )}
      <div className={tw('flex flex-col gap-4 px-4')}>
        <div
          className={tw(
            'min-h-4.5 type-body-small',
            status.kind === 'error' ? 'text-destructive' : 'text-secondary'
          )}
          role="alert"
        >
          {statusText}
        </div>
        <div className={tw('flex justify-end gap-2')}>
          {draft.enabled && (
            <AxoButton.Root
              variant="subtle-secondary"
              size="md"
              pending={status.kind === 'testing'}
              onClick={() => drop(test())}
            >
              {i18n('icu:ProxyPage__test')}
            </AxoButton.Root>
          )}
          <AxoButton.Root
            variant="strong-primary"
            size="md"
            disabled={!isDirty}
            pending={status.kind === 'saving'}
            onClick={() => drop(save())}
          >
            {i18n('icu:ProxyPage__save')}
          </AxoButton.Root>
        </div>
      </div>
    </AxoList.Group>
  );
}
