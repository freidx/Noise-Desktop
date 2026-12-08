// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useId, useState } from 'react';
import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type { AppLockResult, AppLockStatus } from '../types/AppLock.std.ts';
import {
  AUTO_LOCK_MINUTES_OPTIONS,
  MAX_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
  WIPE_AFTER_ATTEMPTS_OPTIONS,
} from '../types/AppLock.std.ts';
import type { AppLockOptions } from '../types/AppLock.std.ts';
import { tw } from '../axo/tw.dom.tsx';
import { AxoButton } from '../axo/AxoButton.dom.tsx';
import { AxoPasswordField } from '../axo/fields/AxoPasswordField.dom.tsx';
import { AxoClickableItem } from '../axo/items/AxoClickableItem.dom.tsx';
import { AxoFieldList } from '../axo/items/AxoFieldList.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoSelectItem } from '../axo/items/AxoSelectItem.dom.tsx';
import { AxoSwitchItem } from '../axo/items/AxoSwitchItem.dom.tsx';
import { PreferencesList } from './preferences/PreferencesList.dom.tsx';
import { drop } from '../util/drop.std.ts';

export type PropsType = {
  i18n: LocalizerType;
  status: AppLockStatus | undefined;
  onEnable: (secret: string) => Promise<AppLockResult>;
  onChange: (current: string, secret: string) => Promise<AppLockResult>;
  onDisable: (current: string) => Promise<AppLockResult>;
  onSetDuress: (
    current: string,
    duress: string | null
  ) => Promise<AppLockResult>;
  onSetWipeAfter: (current: string, attempts: number) => Promise<AppLockResult>;
  onSetWipeBackups: (
    current: string,
    enabled: boolean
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
  | 'duress-remove'
  | 'wipe-after'
  | 'wipe-backups';

function getSecretProblem(
  i18n: LocalizerType,
  secret: string,
  confirm: string
): string | undefined {
  if (secret.length < MIN_PASSWORD_LENGTH) {
    return i18n('icu:AppLockPage__error--password-short', {
      min: MIN_PASSWORD_LENGTH,
    });
  }
  if (secret !== confirm) {
    return i18n('icu:AppLockPage__error--mismatch');
  }
  return undefined;
}

function getWipeAfterLabel(i18n: LocalizerType, attempts: number): string {
  return attempts === 0
    ? i18n('icu:AppLockPage__auto-lock--never')
    : i18n('icu:AppLockPage__wipe-after--attempts', { attempts });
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
  value,
  onChange,
  autoFocus,
}: {
  label: string;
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
        onValueChange={onChange}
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
  detail,
  onCancel,
  onSubmit,
}: {
  i18n: LocalizerType;
  view: Exclude<View, 'overview'>;
  detail?: string;
  onCancel: () => void;
  onSubmit: (values: {
    current: string;
    secret: string;
  }) => Promise<string | undefined>;
}): JSX.Element {
  const [current, setCurrent] = useState('');
  const [secret, setSecret] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);

  const needsCurrent = view !== 'setup';
  const needsNew =
    view !== 'disable' &&
    view !== 'duress-remove' &&
    view !== 'wipe-after' &&
    view !== 'wipe-backups';
  const willRestart = view === 'setup' || view === 'change';
  const isDuress = view === 'duress-set' || view === 'duress-remove';
  const isDestructive = view === 'disable' || view === 'duress-remove';

  const submit = async () => {
    if (needsNew) {
      const problem = getSecretProblem(i18n, secret, confirm);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setIsBusy(true);
    setError(undefined);
    let nextError: string | undefined;
    try {
      nextError = await onSubmit({ current, secret });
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
  } else if (view === 'wipe-after') {
    title = i18n('icu:AppLockPage__wipe-after');
  } else if (view === 'wipe-backups') {
    title = i18n('icu:AppLockPage__wipe-backups');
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
      {detail && (
        <p className={tw('type-body-medium text-secondary')}>{detail}</p>
      )}
      {needsCurrent && (
        <AxoFieldList.Root>
          <SecretInput
            label={i18n('icu:AppLockPage__current-password')}
            value={current}
            onChange={setCurrent}
            autoFocus
          />
        </AxoFieldList.Root>
      )}
      {needsNew && (
        <AxoFieldList.Root
          footerDescription={
            isDuress ? i18n('icu:AppLockPage__duress-explanation') : undefined
          }
        >
          <SecretInput
            label={i18n(
              isDuress
                ? 'icu:AppLockPage__duress-new'
                : 'icu:AppLockPage__new-password'
            )}
            value={secret}
            onChange={setSecret}
            autoFocus={!needsCurrent}
          />
          <SecretInput
            label={i18n('icu:AppLockPage__confirm-password')}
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
      {willRestart && (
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
  onSetWipeAfter,
  onSetWipeBackups,
  onSetOptions,
  onLockNow,
}: PropsType): JSX.Element | null {
  const [view, setView] = useState<View>('overview');
  // The choice waiting for the password
  const [wipeAfter, setWipeAfter] = useState(0);
  const [wipeBackups, setWipeBackups] = useState(false);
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

  function getDetail(): string | undefined {
    if (view === 'wipe-after') {
      return getWipeAfterLabel(i18n, wipeAfter);
    }
    if (view === 'wipe-backups') {
      return wipeBackups
        ? i18n('icu:AppLockPage__wipe-backups--on')
        : i18n('icu:AppLockPage__wipe-backups--off');
    }
    return undefined;
  }

  if (view !== 'overview') {
    return (
      <SecretForm
        i18n={i18n}
        view={view}
        detail={getDetail()}
        onCancel={() => setView('overview')}
        onSubmit={async ({ current, secret }) => {
          let result: AppLockResult;
          if (view === 'setup') {
            result = await onEnable(secret);
          } else if (view === 'change') {
            result = await onChange(current, secret);
          } else if (view === 'duress-set') {
            result = await onSetDuress(current, secret);
          } else if (view === 'duress-remove') {
            result = await onSetDuress(current, null);
          } else if (view === 'wipe-after') {
            result = await onSetWipeAfter(current, wipeAfter);
          } else if (view === 'wipe-backups') {
            result = await onSetWipeBackups(current, wipeBackups);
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
              onValueChange={value => {
                setWipeAfter(Number(value));
                setView('wipe-after');
              }}
              options={WIPE_AFTER_ATTEMPTS_OPTIONS.map(attempts => ({
                value: String(attempts),
                label: getWipeAfterLabel(i18n, attempts),
              }))}
            />
            <AxoSwitchItem.Root
              label={i18n('icu:AppLockPage__wipe-backups')}
              description={i18n('icu:AppLockPage__wipe-backups--description')}
              checked={status.wipeBackups}
              onCheckedChange={value => {
                setWipeBackups(value);
                setView('wipe-backups');
              }}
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
