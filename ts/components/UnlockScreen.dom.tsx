// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useEffect, useState } from 'react';
import type { FormEvent, JSX } from 'react';

import { tw } from '../../packages/axo/src/tw.dom.tsx';
import { AxoButton } from '../../packages/axo/src/AxoButton.dom.tsx';
import { AxoPasswordField } from '../../packages/axo/src/fields/AxoPasswordField.dom.tsx';
import type { LocalizerType } from '../types/Util.std.ts';
import type { AppLockMode, AppLockResult } from '../types/AppLock.std.ts';
import { MAX_SECRET_LENGTH } from '../types/AppLock.std.ts';
import { drop } from '../util/drop.std.ts';

export type PropsType = {
  i18n: LocalizerType;
  mode: AppLockMode;
  onUnlock: (secret: string) => Promise<AppLockResult>;
  onQuit: () => void;
};

export function UnlockScreen({
  i18n,
  mode,
  onUnlock,
  onQuit,
}: PropsType): JSX.Element {
  const [secret, setSecret] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>();
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(0);

  const waitSeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));

  useEffect(() => {
    if (retryAt <= Date.now()) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [retryAt]);

  const placeholder = i18n(
    mode === 'pin'
      ? 'icu:UnlockScreen__pin-placeholder'
      : 'icu:UnlockScreen__password-placeholder'
  );

  const submit = async () => {
    if (!secret || isBusy || waitSeconds > 0) {
      return;
    }

    setIsBusy(true);
    setError(undefined);
    let result: AppLockResult;
    try {
      result = await onUnlock(secret);
    } catch {
      result = { ok: false, error: 'failed' };
    }
    setIsBusy(false);
    if (!result.ok) {
      setSecret('');
      setAttemptsRemaining(result.attemptsRemaining);
      if (result.retryAfterMs) {
        setRetryAt(Date.now() + result.retryAfterMs);
        setNow(Date.now());
      }
      setError(
        result.error === 'wrong-secret' || result.error === 'rate-limited'
          ? i18n(
              mode === 'pin'
                ? 'icu:UnlockScreen__wrong-pin'
                : 'icu:UnlockScreen__wrong-password'
            )
          : i18n('icu:UnlockScreen__failed')
      );
    }
  };

  return (
    <form
      className={tw(
        'flex h-screen flex-col items-center justify-center gap-3 bg-surface-primary p-6 text-primary'
      )}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        drop(submit());
      }}
    >
      <div className="module-splash-screen__logo module-splash-screen__logo--96" />
      <h1 className={tw('type-title-medium')}>
        {i18n('icu:UnlockScreen__title')}
      </h1>
      <div className={tw('w-full')}>
        <AxoPasswordField.Root
          value={secret}
          onValueChange={value =>
            setSecret(mode === 'pin' ? value.replace(/\D/g, '') : value)
          }
          maxGraphemes={MAX_SECRET_LENGTH}
          maxBytes={MAX_SECRET_LENGTH * 4}
          disabled={isBusy}
        >
          <AxoPasswordField.Input
            placeholder={placeholder}
            autoComplete="current-password"
            autoFocus
          />
          <AxoPasswordField.Reveal />
        </AxoPasswordField.Root>
      </div>
      <div
        className={tw('min-h-4.5 text-center type-body-small text-destructive')}
        role="alert"
      >
        {waitSeconds > 0
          ? i18n('icu:UnlockScreen__retry-in', { seconds: waitSeconds })
          : error}
      </div>
      {attemptsRemaining != null && attemptsRemaining <= 3 && (
        <div className={tw('text-center type-body-small text-destructive')}>
          {i18n('icu:UnlockScreen__attempts-remaining', {
            count: attemptsRemaining,
          })}
        </div>
      )}
      <div className={tw('flex gap-3')}>
        <AxoButton.Root variant="subtle-secondary" size="md" onClick={onQuit}>
          {i18n('icu:quit')}
        </AxoButton.Root>
        <AxoButton.Root
          variant="strong-primary"
          size="md"
          disabled={!secret || isBusy || waitSeconds > 0}
          onClick={() => drop(submit())}
        >
          {isBusy
            ? i18n('icu:UnlockScreen__unlocking')
            : i18n('icu:UnlockScreen__unlock')}
        </AxoButton.Root>
      </div>
    </form>
  );
}
