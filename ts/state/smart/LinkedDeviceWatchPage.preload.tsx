// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { useSelector } from 'react-redux';

import { LinkedDeviceWatchPage } from '../../components/LinkedDeviceWatchPage.dom.tsx';
import { createLogger } from '../../logging/log.std.ts';
import * as Errors from '../../types/errors.std.ts';
import type { WatchedDevice } from '../../types/LinkedDeviceWatch.std.ts';
import { STORAGE_KEY_DEFAULTS } from '../../types/StorageKeys.std.ts';
import {
  listLinkedDevices,
  markDevicesKnown,
} from '../../services/linkedDeviceWatch.preload.ts';
import { drop } from '../../util/drop.std.ts';
import { useItemsActions } from '../ducks/items.preload.ts';
import { getItems } from '../selectors/items.dom.ts';
import { getIntl } from '../selectors/user.std.ts';

const log = createLogger('LinkedDeviceWatchPage');

async function tryListDevices(): Promise<
  ReadonlyArray<WatchedDevice> | undefined
> {
  try {
    return await listLinkedDevices();
  } catch (error) {
    log.warn('failed to list devices', Errors.toLogFormat(error));
    return undefined;
  }
}

export function SmartLinkedDeviceWatchPage(): JSX.Element {
  const i18n = useSelector(getIntl);
  const items = useSelector(getItems);
  const { putItem } = useItemsActions();
  const [devices, setDevices] = useState<ReadonlyArray<WatchedDevice>>();
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let canceled = false;
    const load = async () => {
      const value = await tryListDevices();
      if (!canceled) {
        setDevices(value);
        setHasError(value == null);
      }
    };
    drop(load());
    return () => {
      canceled = true;
    };
  }, []);

  const onRefresh = useCallback(() => {
    setDevices(undefined);
    setHasError(false);
    drop(
      (async () => {
        const value = await tryListDevices();
        setDevices(value);
        setHasError(value == null);
      })()
    );
  }, []);

  const onAlertsChange = useCallback(
    (value: boolean) => putItem('noise-linked-device-alerts', value),
    [putItem]
  );

  const onMarkKnown = useCallback(() => {
    if (!devices) {
      return;
    }
    drop(
      (async () => {
        await markDevicesKnown(devices);
        setDevices(devices.map(device => ({ ...device, isKnown: true })));
      })()
    );
  }, [devices]);

  return (
    <LinkedDeviceWatchPage
      i18n={i18n}
      devices={devices}
      hasError={hasError}
      hasAlerts={
        items['noise-linked-device-alerts'] ??
        STORAGE_KEY_DEFAULTS['noise-linked-device-alerts']
      }
      onAlertsChange={onAlertsChange}
      onMarkKnown={onMarkKnown}
      onRefresh={onRefresh}
    />
  );
}
