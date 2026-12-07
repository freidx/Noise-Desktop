// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useId, useState } from 'react';
import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type {
  AppLockMode,
  AppLockResult,
  AppLockStatus,
} from '../types/AppLock.std.ts';
import {
  AUTO_LOCK_MINUTES_OPTIONS,
  MAX_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
  MIN_PIN_LENGTH,
  WIPE_AFTER_ATTEMPTS_OPTIONS,
} from '../types/AppLock.std.ts';
import type { AppLockOptions } from '../types/AppLock.std.ts';
import { tw } from '../../packages/axo/src/tw.dom.tsx';
import { AxoButton } from '../../packages/axo/src/AxoButton.dom.tsx';
import { AxoPasswordField } from '../../packages/axo/src/fields/AxoPasswordField.dom.tsx';
import { AxoClickableItem } from '../../packages/axo/src/items/AxoClickableItem.dom.tsx';
import { AxoFieldList } from '../../packages/axo/src/items/AxoFieldList.dom.tsx';
import { AxoList } from '../../packages/axo/src/items/AxoList.dom.tsx';
import { AxoRadioGroupList } from '../../packages/axo/src/items/AxoRadioGroupList.dom.tsx';
import { AxoSelectItem } from '../../packages/axo/src/items/AxoSelectItem.dom.tsx';
import { AxoSwitchItem } from '../../packages/axo/src/items/AxoSwitchItem.dom.tsx';
import { PreferencesList } from './preferences/PreferencesList.dom.tsx';
import { drop } from '../util/drop.std.ts';

export type PropsType = {
  i18n: LocalizerType;
  status: AppLockStatus | undefined;
  onEnable: (mode: AppLockMode, secret: string) => Promise<AppLockResult>;
  onChange: (
    current: string,
    mode: AppLockMode,
    secret: string
  ) => Promise<AppLockResult>;
  onDisable: (current: string) => Promise<AppLockResult>;
  onSetDuress: (
    current: string,
    duress: string | null
  ) => Promise<AppLockResult>;
  onSetOptions: (options: AppLockOptions) => Promise<AppLockResult>;
  onLockNow: () => void;
};

type View =
  | 'overview'
  | 'setup'
  | 'change'
  | 'disable'
  | 'duress-set'
  | 'duress-remove';

function getSecretProblem(
  i18n: LocalizerType,
  mode: AppLockMode,
  secret: string,
  confirm: string
): string | undefined {
  if (mode === 'pin' && !/^[0-9]*$/.test(secret)) {
    return i18n('icu:AppLockPage__error--pin-digits');
  }
  if (mode === 'pin' && secret.length < MIN_PIN_LENGTH) {
    return i18n('icu:AppLockPage__error--pin-short', { min: MIN_PIN_LENGTH });
  }
  if (mode === 'password' && secret.length < MIN_PASSWORD_LENGTH) {
    return i18n('icu:AppLockPage__error--password-short', {
      min: MIN_PASSWORD_LENGTH,
    });
  }
  if (secret !== confirm) {
    return i18n('icu:AppLockPage__error--mismatch');
  }
  return undefined;
}

function resultToError(
  i18n: LocalizerType,
  result: AppLockResult
): string | undefined {
  if (result.ok) {
    return undefined;
  }
  switch (result.error) {
    case 'wrong-secret':
      return i18n('icu:AppLockPage__error--wrong');
    case 'same-as-duress':
      return i18n('icu:AppLockPage__error--same-as-duress');
    case 'same-as-real':
      return i18n('icu:AppLockPage__error--same-as-real');
    case 'rate-limited':
      return i18n('icu:AppLockPage__error--rate-limited');
    default:
      return i18n('icu:AppLockPage__error--failed');
  }
}

function SecretInput({
  label,
  mode,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  mode: AppLockMode;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}): JSX.Element {
  const id = useId();
  return (
    <AxoFieldList.Item>
      <label htmlFor={id} className={tw('sr-only')}>
        {label}
      </label>
      <AxoPasswordField.Root
        id={id}
        value={value}
        onValueChange={newValue =>
          onChange(mode === 'pin' ? newValue.replace(/\D/g, '') : newValue)
        }
        maxGraphemes={MAX_SECRET_LENGTH}
        maxBytes={MAX_SECRET_LENGTH * 4}
      >
        <AxoPasswordField.Input
          placeholder={label}
          autoComplete="new-password"
          autoFocus={autoFocus}
        />
        <AxoPasswordField.Reveal />
      </AxoPasswordField.Root>
    </AxoFieldList.Item>
  );
}

function SecretForm({
  i18n,
  view,
  status,
  onCancel,
  onSubmit,
}: {
  i18n: LocalizerType;
  view: Exclude<View, 'overview'>;
  status: AppLockStatus;
  onCancel: () => void;
  onSubmit: (values: {
    current: string;
    mode: AppLockMode;
    secret: string;
  }) => Promise<string | undefined>;
}): JSX.Element {
  const [mode, setMode] = useState<AppLockMode>(status.mode ?? 'password');
  const [current, setCurrent] = useState('');
  const [secret, setSecret] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);

  const needsCurrent = view !== 'setup';
  const needsNew = view !== 'disable' && view !== 'duress-remove';
  const canChooseMode = view === 'setup' || view === 'change';
  const isDuress = view === 'duress-set' || view === 'duress-remove';
  const isDestructive = view === 'disable' || view === 'duress-remove';

  const submit = async () => {
    if (needsNew) {
      const problem = getSecretProblem(i18n, mode, secret, confirm);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setIsBusy(true);
    setError(undefined);
    let nextError: string | undefined;
    try {
      nextError = await onSubmit({ current, mode, secret });
    } catch {
      nextError = i18n('icu:AppLockPage__error--failed');
    }
    setIsBusy(false);
    if (nextError) {
      setError(nextError);
    }
  };

  let title: string;
  if (view === 'setup') {
    title = i18n('icu:AppLockPage__setup');
  } else if (view === 'change') {
    title = i18n('icu:AppLockPage__change');
  } else if (view === 'duress-set') {
    title = i18n('icu:AppLockPage__duress-set');
  } else if (view === 'duress-remove') {
    title = i18n('icu:AppLockPage__duress-remove');
  } else {
    title = i18n('icu:AppLockPage__disable');
  }

  return (
    <form
      className={tw('flex flex-col gap-4 p-4')}
      onSubmit={event => {
        event.preventDefault();
        drop(submit());
      }}
    >
      <h2 className={tw('type-title-small')}>{title}</h2>
      {needsCurrent && (
        <AxoFieldList.Root>
          <SecretInput
            label={i18n(
              status.mode === 'pin'
                ? 'icu:AppLockPage__current-pin'
                : 'icu:AppLockPage__current-password'
            )}
            mode={status.mode ?? 'password'}
            value={current}
            onChange={setCurrent}
            autoFocus
          />
        </AxoFieldList.Root>
      )}
      {needsNew && canChooseMode && (
        <AxoRadioGroupList.Root
          title={i18n('icu:AppLockPage__type')}
          value={mode}
          onValueChange={value => {
            setMode(value === 'pin' ? 'pin' : 'password');
            setSecret('');
            setConfirm('');
          }}
          help={
            mode === 'pin' && !status.isKeyringAvailable
              ? i18n('icu:AppLockPage__pin-without-keyring')
              : undefined
          }
        >
          {(['password', 'pin'] as const).map(value => (
            <AxoRadioGroupList.Item key={value} value={value}>
              <AxoRadioGroupList.Label>
                {i18n(
                  value === 'pin'
                    ? 'icu:AppLockPage__type--pin'
                    : 'icu:AppLockPage__type--password'
                )}
              </AxoRadioGroupList.Label>
            </AxoRadioGroupList.Item>
          ))}
        </AxoRadioGroupList.Root>
      )}
      {needsNew && (
        <AxoFieldList.Root
          footerDescription={
            isDuress ? i18n('icu:AppLockPage__duress-explanation') : undefined
          }
        >
          <SecretInput
            label={i18n(
              // oxlint-disable-next-line no-nested-ternary
              isDuress
                ? 'icu:AppLockPage__duress-new'
                : mode === 'pin'
                  ? 'icu:AppLockPage__new-pin'
                  : 'icu:AppLockPage__new-password'
            )}
            mode={mode}
            value={secret}
            onChange={setSecret}
            autoFocus={!needsCurrent}
          />
          <SecretInput
            label={i18n(
              mode === 'pin'
                ? 'icu:AppLockPage__confirm-pin'
                : 'icu:AppLockPage__confirm-password'
            )}
            mode={mode}
            value={confirm}
            onChange={setConfirm}
          />
        </AxoFieldList.Root>
      )}
      {view === 'setup' && (
        <p className={tw('type-body-small text-warning')}>
          {i18n('icu:AppLockPage__forget-warning')}
        </p>
      )}
      {canChooseMode && (
        <p className={tw('type-body-small text-secondary')}>
          {i18n('icu:AppLockPage__restart-note')}
        </p>
      )}
      <div
        className={tw('min-h-4.5 type-body-small text-destructive')}
        role="alert"
      >
        {error}
      </div>
      <div className={tw('flex justify-end gap-2')}>
        <AxoButton.Root variant="subtle-secondary" size="md" onClick={onCancel}>
          {i18n('icu:cancel')}
        </AxoButton.Root>
        <AxoButton.Root
          variant={isDestructive ? 'strong-destructive' : 'strong-primary'}
          size="md"
          pending={isBusy}
          onClick={() => drop(submit())}
        >
          {isDestructive ? title : i18n('icu:save')}
        </AxoButton.Root>
      </div>
    </form>
  );
}

export function AppLockPage({
  i18n,
  status,
  onEnable,
  onChange,
  onDisable,
  onSetDuress,
  onSetOptions,
  onLockNow,
}: PropsType): JSX.Element | null {
  const [view, setView] = useState<View>('overview');
  const [isRestarting, setIsRestarting] = useState(false);

  if (!status) {
    return null;
  }

  if (isRestarting) {
    return (
      <p className={tw('p-4 type-body-medium text-secondary')}>
        {i18n('icu:AppLockPage__restarting')}
      </p>
    );
  }

  if (view !== 'overview') {
    return (
      <SecretForm
        i18n={i18n}
        view={view}
        status={status}
        onCancel={() => setView('overview')}
        onSubmit={async ({ current, mode, secret }) => {
          let result: AppLockResult;
          if (view === 'setup') {
            result = await onEnable(mode, secret);
          } else if (view === 'change') {
            result = await onChange(current, mode, secret);
          } else if (view === 'duress-set') {
            result = await onSetDuress(current, secret);
          } else if (view === 'duress-remove') {
            result = await onSetDuress(current, null);
          } else {
            result = await onDisable(current);
          }
          if (result.ok) {
            setView('overview');
            setIsRestarting(result.restarting ?? false);
          }
          return resultToError(i18n, result);
        }}
      />
    );
  }

  return (
    <AxoList.Group>
      <p className={tw('px-4 type-body-small text-secondary')}>
        {i18n('icu:AppLockPage__description')}
      </p>
      {!status.enabled ? (
        <PreferencesList>
          <AxoClickableItem.Root
            symbol="lock"
            label={i18n('icu:AppLockPage__setup')}
            arrow="next"
            onClick={() => setView('setup')}
          />
        </PreferencesList>
      ) : (
        <>
          <PreferencesList
            label={i18n('icu:AppLockPage__automatic')}
            footerDescription={i18n('icu:AppLockPage__automatic--footer')}
          >
            <AxoSelectItem.Root
              label={i18n('icu:AppLockPage__auto-lock')}
              placeholder=""
              value={String(status.autoLockMinutes)}
              onValueChange={value =>
                drop(onSetOptions({ autoLockMinutes: Number(value) }))
              }
              options={AUTO_LOCK_MINUTES_OPTIONS.map(minutes => ({
                value: String(minutes),
                label:
                  minutes === 0
                    ? i18n('icu:AppLockPage__auto-lock--never')
                    : i18n('icu:AppLockPage__auto-lock--minutes', { minutes }),
              }))}
            />
            <AxoSwitchItem.Root
              label={i18n('icu:AppLockPage__lock-on-screen-lock')}
              checked={status.lockOnScreenLock}
              onCheckedChange={value =>
                drop(onSetOptions({ lockOnScreenLock: value }))
              }
            />
          </PreferencesList>
          <PreferencesList
            label={i18n('icu:AppLockPage__emergency')}
            footerDescription={i18n('icu:AppLockPage__emergency--footer')}
          >
            <AxoSelectItem.Root
              label={i18n('icu:AppLockPage__wipe-after')}
              placeholder=""
              value={String(status.wipeAfterAttempts)}
              onValueChange={value =>
                drop(onSetOptions({ wipeAfterAttempts: Number(value) }))
              }
              options={WIPE_AFTER_ATTEMPTS_OPTIONS.map(attempts => ({
                value: String(attempts),
                label:
                  attempts === 0
                    ? i18n('icu:AppLockPage__auto-lock--never')
                    : i18n('icu:AppLockPage__wipe-after--attempts', {
                        attempts,
                      }),
              }))}
            />
            {status.hasDuress ? (
              <AxoClickableItem.Root
                variant="destructive"
                symbol="shield"
                label={i18n('icu:AppLockPage__duress-remove')}
                arrow="next"
                onClick={() => setView('duress-remove')}
              />
            ) : (
              <AxoClickableItem.Root
                symbol="shield"
                label={i18n('icu:AppLockPage__duress-set')}
                description={i18n('icu:AppLockPage__duress-description')}
                arrow="next"
                onClick={() => setView('duress-set')}
              />
            )}
          </PreferencesList>
          <PreferencesList
            footerDescription={
              status.isKeyringSealed
                ? i18n('icu:AppLockPage__keyring--sealed')
                : i18n('icu:AppLockPage__keyring--not-sealed')
            }
          >
            <AxoClickableItem.Root
              symbol="lock"
              label={i18n('icu:AppLockPage__lock-now')}
              onClick={onLockNow}
            />
            <AxoClickableItem.Root
              symbol="key"
              label={i18n('icu:AppLockPage__change')}
              arrow="next"
              onClick={() => setView('change')}
            />
            <AxoClickableItem.Root
              variant="destructive"
              symbol="lock-open"
              label={i18n('icu:AppLockPage__disable')}
              arrow="next"
              onClick={() => setView('disable')}
            />
          </PreferencesList>
        </>
      )}
    </AxoList.Group>
  );
}
