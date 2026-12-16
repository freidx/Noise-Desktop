// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useId, useState } from 'react';
import type { JSX, ReactNode } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type {
  AppLockResult,
  AppLockStatus,
  RemotePhraseKind,
} from '../types/AppLock.std.ts';
import {
  AUTO_LOCK_MINUTES_OPTIONS,
  MAX_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
  normalizeRemotePhrase,
  WIPE_AFTER_ATTEMPTS_OPTIONS,
} from '../types/AppLock.std.ts';
import type { AppLockOptions } from '../types/AppLock.std.ts';
import { tw } from '../axo/tw.dom.tsx';
import { AxoButton } from '../axo/AxoButton.dom.tsx';
import { AxoPasswordField } from '../axo/fields/AxoPasswordField.dom.tsx';
import { AxoClickableItem } from '../axo/items/AxoClickableItem.dom.tsx';
import { AxoFieldList } from '../axo/items/AxoFieldList.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoRadioGroupList } from '../axo/items/AxoRadioGroupList.dom.tsx';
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
    duress: string | null,
    chats?: ReadonlyArray<string>
  ) => Promise<AppLockResult>;
  renderSelectChats: (props: {
    initialSelection: ReadonlyArray<string>;
    onClose: (selection: ReadonlyArray<string>) => void;
  }) => JSX.Element;
  onSetWipeAfter: (current: string, attempts: number) => Promise<AppLockResult>;
  onSetWipeBackups: (
    current: string,
    enabled: boolean
  ) => Promise<AppLockResult>;
  onSetRemotePhrase: (
    current: string,
    kind: RemotePhraseKind,
    phrase: string | null
  ) => Promise<AppLockResult>;
  onSetOptions: (options: AppLockOptions) => Promise<AppLockResult>;
  onLockNow: () => void;
};

type DuressMode = 'wipe' | 'chats';

type View =
  | 'overview'
  | 'setup'
  | 'change'
  | 'disable'
  | 'duress-set'
  | 'duress-remove'
  | 'wipe-after'
  | 'wipe-backups'
  | 'remote-lock-set'
  | 'remote-lock-remove'
  | 'remote-wipe-set'
  | 'remote-wipe-remove';

function isRemoteView(view: View): boolean {
  return view.startsWith('remote-');
}

function getSecretProblem(
  i18n: LocalizerType,
  secret: string,
  confirm: string,
  isPhrase: boolean
): string | undefined {
  const length = isPhrase
    ? normalizeRemotePhrase(secret).length
    : secret.length;
  if (length < MIN_PASSWORD_LENGTH) {
    return i18n(
      isPhrase
        ? 'icu:AppLockPage__error--phrase-short'
        : 'icu:AppLockPage__error--password-short',
      { min: MIN_PASSWORD_LENGTH }
    );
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
  result: AppLockResult,
  view: View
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
      return isRemoteView(view)
        ? i18n('icu:AppLockPage__error--phrase-same-as-real')
        : i18n('icu:AppLockPage__error--same-as-real');
    case 'same-as-phrase':
      return i18n('icu:AppLockPage__error--same-as-phrase');
    case 'same-as-other-phrase':
      return i18n('icu:AppLockPage__error--same-as-other-phrase');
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
  extra,
  explanation,
  getProblem,
  onCancel,
  onSubmit,
}: {
  i18n: LocalizerType;
  view: Exclude<View, 'overview'>;
  detail?: string;
  /** Shown above the password fields */
  extra?: ReactNode;
  /** Replaces the explanation under the new secret */
  explanation?: string;
  /** Checks choices made in `extra` */
  getProblem?: () => string | undefined;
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
    view !== 'wipe-backups' &&
    view !== 'remote-lock-remove' &&
    view !== 'remote-wipe-remove';
  const willRestart = view === 'setup' || view === 'change';
  const isDuress = view === 'duress-set' || view === 'duress-remove';
  const isPhrase = isRemoteView(view);
  const isDestructive =
    view === 'disable' ||
    view === 'duress-remove' ||
    view === 'remote-lock-remove' ||
    view === 'remote-wipe-remove';

  let newExplanation: string | undefined;
  let newLabel: string;
  if (isDuress) {
    newExplanation = explanation ?? i18n('icu:AppLockPage__duress-explanation');
    newLabel = i18n('icu:AppLockPage__duress-new');
  } else if (view === 'remote-lock-set') {
    newExplanation = i18n('icu:AppLockPage__remote-lock-explanation');
    newLabel = i18n('icu:AppLockPage__remote-new');
  } else if (view === 'remote-wipe-set') {
    newExplanation = i18n('icu:AppLockPage__remote-wipe-explanation');
    newLabel = i18n('icu:AppLockPage__remote-new');
  } else {
    newLabel = i18n('icu:AppLockPage__new-password');
  }

  const submit = async () => {
    const extraProblem = getProblem?.();
    if (extraProblem) {
      setError(extraProblem);
      return;
    }
    if (needsNew) {
      const problem = getSecretProblem(i18n, secret, confirm, isPhrase);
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
  } else if (view === 'remote-lock-set') {
    title = i18n('icu:AppLockPage__remote-lock-set');
  } else if (view === 'remote-lock-remove') {
    title = i18n('icu:AppLockPage__remote-lock-remove');
  } else if (view === 'remote-wipe-set') {
    title = i18n('icu:AppLockPage__remote-wipe-set');
  } else if (view === 'remote-wipe-remove') {
    title = i18n('icu:AppLockPage__remote-wipe-remove');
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
      {extra}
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
        <AxoFieldList.Root footerDescription={newExplanation}>
          <SecretInput
            label={newLabel}
            value={secret}
            onChange={setSecret}
            autoFocus={!needsCurrent}
          />
          <SecretInput
            label={i18n(
              isPhrase
                ? 'icu:AppLockPage__confirm-phrase'
                : 'icu:AppLockPage__confirm-password'
            )}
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
  renderSelectChats,
  onSetWipeAfter,
  onSetWipeBackups,
  onSetRemotePhrase,
  onSetOptions,
  onLockNow,
}: PropsType): JSX.Element | null {
  const [view, setView] = useState<View>('overview');
  const [duressMode, setDuressMode] = useState<DuressMode>('wipe');
  const [duressChats, setDuressChats] = useState<ReadonlyArray<string>>([]);
  const [isChoosingChats, setIsChoosingChats] = useState(false);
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

  // All kept in the lock's sealed settings, so turning it off removes them
  const hasEmergencySettings =
    status.hasDuress ||
    status.wipeAfterAttempts > 0 ||
    status.hasRemoteLock ||
    status.hasRemoteWipe;

  function getDetail(): string | undefined {
    if (view === 'wipe-after') {
      return getWipeAfterLabel(i18n, wipeAfter);
    }
    if (view === 'disable' && hasEmergencySettings) {
      return i18n('icu:AppLockPage__disable--clears');
    }
    if (view === 'wipe-backups') {
      return wipeBackups
        ? i18n('icu:AppLockPage__wipe-backups--on')
        : i18n('icu:AppLockPage__wipe-backups--off');
    }
    return undefined;
  }

  const duressOptions = view === 'duress-set' && (
    <>
      <AxoRadioGroupList.Root
        title={i18n('icu:AppLockPage__duress-mode')}
        value={duressMode}
        onValueChange={value => {
          if (value === 'wipe' || value === 'chats') {
            setDuressMode(value);
          }
        }}
      >
        <AxoRadioGroupList.Item value="wipe">
          <AxoRadioGroupList.Label>
            {i18n('icu:AppLockPage__duress-mode--wipe')}
          </AxoRadioGroupList.Label>
        </AxoRadioGroupList.Item>
        <AxoRadioGroupList.Item value="chats">
          <AxoRadioGroupList.Label>
            {i18n('icu:AppLockPage__duress-mode--chats')}
          </AxoRadioGroupList.Label>
          <AxoRadioGroupList.Description>
            {i18n('icu:AppLockPage__duress-mode--chats-description')}
          </AxoRadioGroupList.Description>
        </AxoRadioGroupList.Item>
      </AxoRadioGroupList.Root>
      {duressMode === 'chats' && (
        <PreferencesList>
          <AxoClickableItem.Root
            symbol="message"
            label={i18n('icu:AppLockPage__duress-chats')}
            value={i18n('icu:AppLockPage__duress-chats--count', {
              count: duressChats.length,
            })}
            arrow="next"
            onClick={() => setIsChoosingChats(true)}
          />
        </PreferencesList>
      )}
      {isChoosingChats &&
        renderSelectChats({
          initialSelection: duressChats,
          onClose: selection => {
            setDuressChats(selection);
            setIsChoosingChats(false);
          },
        })}
    </>
  );

  if (view !== 'overview') {
    return (
      <SecretForm
        i18n={i18n}
        view={view}
        detail={getDetail()}
        extra={duressOptions}
        explanation={
          view === 'duress-set' && duressMode === 'chats'
            ? i18n('icu:AppLockPage__duress-explanation--chats')
            : undefined
        }
        getProblem={() =>
          view === 'duress-set' &&
          duressMode === 'chats' &&
          duressChats.length === 0
            ? i18n('icu:AppLockPage__error--no-chats')
            : undefined
        }
        onCancel={() => setView('overview')}
        onSubmit={async ({ current, secret }) => {
          let result: AppLockResult;
          if (view === 'setup') {
            result = await onEnable(secret);
          } else if (view === 'change') {
            result = await onChange(current, secret);
          } else if (view === 'duress-set') {
            result = await onSetDuress(
              current,
              secret,
              duressMode === 'chats' ? duressChats : undefined
            );
          } else if (view === 'duress-remove') {
            result = await onSetDuress(current, null);
          } else if (view === 'wipe-after') {
            result = await onSetWipeAfter(current, wipeAfter);
          } else if (view === 'wipe-backups') {
            result = await onSetWipeBackups(current, wipeBackups);
          } else if (view === 'remote-lock-set') {
            result = await onSetRemotePhrase(current, 'lock', secret);
          } else if (view === 'remote-lock-remove') {
            result = await onSetRemotePhrase(current, 'lock', null);
          } else if (view === 'remote-wipe-set') {
            result = await onSetRemotePhrase(current, 'wipe', secret);
          } else if (view === 'remote-wipe-remove') {
            result = await onSetRemotePhrase(current, 'wipe', null);
          } else {
            result = await onDisable(current);
          }
          if (result.ok) {
            setView('overview');
            setIsRestarting(result.restarting ?? false);
          }
          return resultToError(i18n, result, view);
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
                description={
                  status.duressDeletesChats
                    ? i18n('icu:AppLockPage__duress--chats')
                    : i18n('icu:AppLockPage__duress--wipe')
                }
                arrow="next"
                onClick={() => setView('duress-remove')}
              />
            ) : (
              <AxoClickableItem.Root
                symbol="shield"
                label={i18n('icu:AppLockPage__duress-set')}
                description={i18n('icu:AppLockPage__duress-description')}
                arrow="next"
                onClick={() => {
                  setDuressMode('wipe');
                  setDuressChats([]);
                  setView('duress-set');
                }}
              />
            )}
          </PreferencesList>
          <PreferencesList
            label={i18n('icu:AppLockPage__remote')}
            footerDescription={i18n('icu:AppLockPage__remote--footer')}
          >
            {status.hasRemoteLock ? (
              <AxoClickableItem.Root
                variant="destructive"
                symbol="lock"
                label={i18n('icu:AppLockPage__remote-lock-remove')}
                arrow="next"
                onClick={() => setView('remote-lock-remove')}
              />
            ) : (
              <AxoClickableItem.Root
                symbol="lock"
                label={i18n('icu:AppLockPage__remote-lock-set')}
                arrow="next"
                onClick={() => setView('remote-lock-set')}
              />
            )}
            {status.hasRemoteWipe ? (
              <AxoClickableItem.Root
                variant="destructive"
                symbol="trash"
                label={i18n('icu:AppLockPage__remote-wipe-remove')}
                arrow="next"
                onClick={() => setView('remote-wipe-remove')}
              />
            ) : (
              <AxoClickableItem.Root
                symbol="trash"
                label={i18n('icu:AppLockPage__remote-wipe-set')}
                arrow="next"
                onClick={() => setView('remote-wipe-set')}
              />
            )}
          </PreferencesList>
          <PreferencesList
            footerDescription={[
              status.rekeyPending
                ? i18n('icu:AppLockPage__rekey-pending')
                : undefined,
              status.isKeyringSealed
                ? i18n('icu:AppLockPage__keyring--sealed')
                : i18n('icu:AppLockPage__keyring--not-sealed'),
            ]
              .filter(Boolean)
              .join(' ')}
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
