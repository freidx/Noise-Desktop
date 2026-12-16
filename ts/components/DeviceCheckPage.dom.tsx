// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type {
  DeviceCheckId,
  DeviceCheckReport,
  DeviceCheckResult,
  DeviceCheckStatus,
} from '../types/DeviceCheck.std.ts';
import type { AxoSymbol } from '../axo/AxoSymbol.dom.tsx';
import { tw } from '../axo/tw.dom.tsx';
import { AxoButton } from '../axo/AxoButton.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoTextItem } from '../axo/items/AxoTextItem.dom.tsx';
import { PreferencesList } from './preferences/PreferencesList.dom.tsx';

export type PropsType = {
  i18n: LocalizerType;
  /** Undefined while the checks run */
  report: DeviceCheckReport | undefined;
  onRefresh: () => void;
};

const SYMBOLS: Record<DeviceCheckStatus, AxoSymbol.Name> = {
  ok: 'check-circle',
  warning: 'error-circle',
  unknown: 'question-circle',
};

function getStatusLabel(
  i18n: LocalizerType,
  status: DeviceCheckStatus
): string {
  switch (status) {
    case 'ok':
      return i18n('icu:DeviceCheck__status--ok');
    case 'warning':
      return i18n('icu:DeviceCheck__status--warning');
    default:
      return i18n('icu:DeviceCheck__status--unknown');
  }
}

function getTitle(i18n: LocalizerType, id: DeviceCheckId): string {
  switch (id) {
    case 'appLock':
      return i18n('icu:DeviceCheck__appLock');
    case 'keyring':
      return i18n('icu:DeviceCheck__keyring');
    case 'diskEncryption':
      return i18n('icu:DeviceCheck__diskEncryption');
    case 'swap':
      return i18n('icu:DeviceCheck__swap');
    case 'hibernation':
      return i18n('icu:DeviceCheck__hibernation');
    case 'coreDumps':
      return i18n('icu:DeviceCheck__coreDumps');
    case 'displayServer':
      return i18n('icu:DeviceCheck__displayServer');
    case 'sandbox':
      return i18n('icu:DeviceCheck__sandbox');
    case 'ptrace':
      return i18n('icu:DeviceCheck__ptrace');
    case 'autoLogin':
      return i18n('icu:DeviceCheck__autoLogin');
    case 'screenLock':
      return i18n('icu:DeviceCheck__screenLock');
    case 'clipboardHistory':
      return i18n('icu:DeviceCheck__clipboardHistory');
    case 'fileIndexing':
      return i18n('icu:DeviceCheck__fileIndexing');
    case 'thumbnails':
      return i18n('icu:DeviceCheck__thumbnails');
    case 'recentFiles':
      return i18n('icu:DeviceCheck__recentFiles');
    default:
      return id;
  }
}

function getDescription(
  i18n: LocalizerType,
  { id, reason }: DeviceCheckResult
): string {
  switch (`${id}--${reason}`) {
    case 'appLock--on':
      return i18n('icu:DeviceCheck__appLock--on');
    case 'appLock--off':
      return i18n('icu:DeviceCheck__appLock--off');
    case 'keyring--available':
      return i18n('icu:DeviceCheck__keyring--available');
    case 'keyring--missing':
      return i18n('icu:DeviceCheck__keyring--missing');
    case 'diskEncryption--encrypted':
      return i18n('icu:DeviceCheck__diskEncryption--encrypted');
    case 'diskEncryption--ram':
      return i18n('icu:DeviceCheck__diskEncryption--ram');
    case 'diskEncryption--unencrypted':
      return i18n('icu:DeviceCheck__diskEncryption--unencrypted');
    case 'swap--none':
      return i18n('icu:DeviceCheck__swap--none');
    case 'swap--zram':
      return i18n('icu:DeviceCheck__swap--zram');
    case 'swap--encrypted':
      return i18n('icu:DeviceCheck__swap--encrypted');
    case 'swap--unencrypted':
      return i18n('icu:DeviceCheck__swap--unencrypted');
    case 'hibernation--unavailable':
      return i18n('icu:DeviceCheck__hibernation--unavailable');
    case 'hibernation--no-swap':
      return i18n('icu:DeviceCheck__hibernation--no-swap');
    case 'hibernation--encrypted':
      return i18n('icu:DeviceCheck__hibernation--encrypted');
    case 'hibernation--unencrypted':
      return i18n('icu:DeviceCheck__hibernation--unencrypted');
    case 'coreDumps--off':
      return i18n('icu:DeviceCheck__coreDumps--off');
    case 'coreDumps--on':
      return i18n('icu:DeviceCheck__coreDumps--on');
    case 'displayServer--wayland':
      return i18n('icu:DeviceCheck__displayServer--wayland');
    case 'displayServer--x11':
      return i18n('icu:DeviceCheck__displayServer--x11');
    case 'displayServer--xwayland':
      return i18n('icu:DeviceCheck__displayServer--xwayland');
    case 'sandbox--on':
      return i18n('icu:DeviceCheck__sandbox--on');
    case 'sandbox--off':
      return i18n('icu:DeviceCheck__sandbox--off');
    case 'sandbox--no-namespaces':
      return i18n('icu:DeviceCheck__sandbox--no-namespaces');
    case 'ptrace--restricted':
      return i18n('icu:DeviceCheck__ptrace--restricted');
    case 'ptrace--admin-only':
      return i18n('icu:DeviceCheck__ptrace--admin-only');
    case 'ptrace--classic':
      return i18n('icu:DeviceCheck__ptrace--classic');
    case 'ptrace--no-yama':
      return i18n('icu:DeviceCheck__ptrace--no-yama');
    case 'autoLogin--off':
      return i18n('icu:DeviceCheck__autoLogin--off');
    case 'autoLogin--on':
      return i18n('icu:DeviceCheck__autoLogin--on');
    case 'screenLock--on':
      return i18n('icu:DeviceCheck__screenLock--on');
    case 'screenLock--off':
      return i18n('icu:DeviceCheck__screenLock--off');
    case 'screenLock--not-on-resume':
      return i18n('icu:DeviceCheck__screenLock--not-on-resume');
    case 'clipboardHistory--not-saved':
      return i18n('icu:DeviceCheck__clipboardHistory--not-saved');
    case 'clipboardHistory--klipper':
      return i18n('icu:DeviceCheck__clipboardHistory--klipper');
    case 'fileIndexing--off':
      return i18n('icu:DeviceCheck__fileIndexing--off');
    case 'fileIndexing--names-only':
      return i18n('icu:DeviceCheck__fileIndexing--names-only');
    case 'fileIndexing--baloo':
      return i18n('icu:DeviceCheck__fileIndexing--baloo');
    case 'fileIndexing--tracker':
      return i18n('icu:DeviceCheck__fileIndexing--tracker');
    case 'thumbnails--none':
      return i18n('icu:DeviceCheck__thumbnails--none');
    case 'thumbnails--cached':
      return i18n('icu:DeviceCheck__thumbnails--cached');
    case 'recentFiles--empty':
      return i18n('icu:DeviceCheck__recentFiles--empty');
    case 'recentFiles--saved':
      return i18n('icu:DeviceCheck__recentFiles--saved');
    default:
      return i18n('icu:DeviceCheck__unknown');
  }
}

export function DeviceCheckPage({
  i18n,
  report,
  onRefresh,
}: PropsType): JSX.Element {
  if (report && !report.supported) {
    return (
      <p className={tw('p-4 type-body-medium text-secondary')}>
        {i18n('icu:DeviceCheck__unsupported')}
      </p>
    );
  }

  return (
    <AxoList.Group>
      <p className={tw('px-4 type-body-small text-secondary')}>
        {i18n('icu:DeviceCheck__description')}
      </p>
      {report && (
        <PreferencesList footerDescription={i18n('icu:DeviceCheck__footer')}>
          {report.results.map(result => (
            <AxoTextItem.Root
              key={result.id}
              symbol={SYMBOLS[result.status]}
              label={getTitle(i18n, result.id)}
              value={getStatusLabel(i18n, result.status)}
              description={getDescription(i18n, result)}
            />
          ))}
        </PreferencesList>
      )}
      <div className={tw('flex justify-end px-4')}>
        <AxoButton.Root
          variant="subtle-secondary"
          size="md"
          pending={report == null}
          onClick={onRefresh}
        >
          {i18n('icu:DeviceCheck__refresh')}
        </AxoButton.Root>
      </div>
    </AxoList.Group>
  );
}
