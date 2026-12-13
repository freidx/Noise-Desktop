// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX } from 'react';

import type { LocalizerType } from '../types/I18N.std.ts';
import type { WatchedDevice } from '../types/LinkedDeviceWatch.std.ts';
import { tw } from '../axo/tw.dom.tsx';
import { AxoButton } from '../axo/AxoButton.dom.tsx';
import { AxoContactList } from '../axo/items/AxoContactList.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoSwitchItem } from '../axo/items/AxoSwitchItem.dom.tsx';
import { AxoSymbol } from '../axo/AxoSymbol.dom.tsx';
import { formatDateLong } from '../util/formatTimestamp.dom.ts';
import { PreferencesList } from './preferences/PreferencesList.dom.tsx';

export type PropsType = {
  i18n: LocalizerType;
  /** Undefined while loading or after an error */
  devices: ReadonlyArray<WatchedDevice> | undefined;
  hasError: boolean;
  hasAlerts: boolean;
  onAlertsChange: (value: boolean) => void;
  onMarkKnown: () => void;
  onRefresh: () => void;
};

function getBadge(
  i18n: LocalizerType,
  device: WatchedDevice
): string | undefined {
  if (device.isPhone) {
    return i18n('icu:LinkedDeviceWatch__badge--phone');
  }
  if (device.isThisDevice) {
    return i18n('icu:LinkedDeviceWatch__badge--this-device');
  }
  if (!device.isKnown) {
    return i18n('icu:LinkedDeviceWatch__badge--new');
  }
  return undefined;
}

export function LinkedDeviceWatchPage({
  i18n,
  devices,
  hasError,
  hasAlerts,
  onAlertsChange,
  onMarkKnown,
  onRefresh,
}: PropsType): JSX.Element {
  const hasUnknown = devices?.some(device => !device.isKnown) ?? false;

  return (
    <AxoList.Group>
      <p className={tw('px-4 type-body-small text-secondary')}>
        {i18n('icu:LinkedDeviceWatch__page-description')}
      </p>
      <PreferencesList>
        <AxoSwitchItem.Root
          label={i18n('icu:LinkedDeviceWatch__alerts')}
          description={i18n('icu:LinkedDeviceWatch__alerts--description')}
          checked={hasAlerts}
          onCheckedChange={onAlertsChange}
        />
      </PreferencesList>
      {hasError && (
        <p className={tw('px-4 type-body-medium text-secondary')}>
          {i18n('icu:LinkedDeviceWatch__error')}
        </p>
      )}
      {devices && (
        <>
          <AxoContactList.Root
            title={i18n('icu:LinkedDeviceWatch__page-title')}
          >
            {devices.map(device => (
              <AxoContactList.Item
                key={device.key}
                avatar={
                  <AxoSymbol.Icon
                    size={18}
                    symbol={device.isPhone ? 'device-phone' : 'device-laptop'}
                    label={null}
                  />
                }
                title={
                  device.name ||
                  i18n('icu:LinkedDeviceWatch__unnamed', {
                    id: String(device.id),
                  })
                }
                value={getBadge(i18n, device)}
                description={
                  <div>
                    {device.createdAt ? (
                      <div>
                        {i18n(
                          'icu:Preferences--LinkedDevices--DeviceList--createdAt',
                          { date: formatDateLong(device.createdAt) }
                        )}
                      </div>
                    ) : undefined}
                    <div>
                      {i18n(
                        'icu:Preferences--LinkedDevices--DeviceList--lastSeenAt',
                        { date: formatDateLong(device.lastSeenAt) }
                      )}
                    </div>
                  </div>
                }
                allowDescriptionOverflow
              />
            ))}
          </AxoContactList.Root>
          <p className={tw('px-4 type-body-small text-secondary')}>
            {i18n('icu:LinkedDeviceWatch__footer')}
          </p>
        </>
      )}
      <div className={tw('flex justify-end gap-2 px-4')}>
        {hasUnknown && (
          <AxoButton.Root
            variant="subtle-secondary"
            size="md"
            onClick={onMarkKnown}
          >
            {i18n('icu:LinkedDeviceWatch__mark-known')}
          </AxoButton.Root>
        )}
        <AxoButton.Root
          variant="subtle-secondary"
          size="md"
          pending={devices == null && !hasError}
          onClick={onRefresh}
        >
          {i18n('icu:LinkedDeviceWatch__refresh')}
        </AxoButton.Root>
      </div>
    </AxoList.Group>
  );
}
