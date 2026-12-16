// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import type { WatchedDevice } from '../types/LinkedDeviceWatch.std.ts';
import { HOUR, MINUTE, SECOND } from '../util/durations/constants.std.ts';
import { drop } from '../util/drop.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { getDevices } from '../textsecure/WebAPI.preload.ts';
import { decryptDevice } from '../util/decryptDevice.preload.ts';
import { showConfirmationDialog } from '../util/showConfirmationDialog.dom.tsx';
import { isShowingAnyModal } from '../state/selectors/globalModals.std.ts';

const log = createLogger('linkedDeviceWatch');

const CHECK_INTERVAL = 6 * HOUR;
// A new device sends sync messages in bursts; check once after they settle
const SYNC_CHECK_DELAY = 10 * SECOND;
const MODAL_RETRY_DELAY = MINUTE;
const PHONE_DEVICE_ID = 1;

let isStarted = false;
let isChecking = false;
let isDialogOpen = false;
let pendingCheck: NodeJS.Timeout | undefined;
// Devices the user put off with "Later": asked about again at the next
// periodic check, not on every sync message they send
const snoozed = new Set<string>();

/**
 * Warns when a device we haven't seen before is linked to the account. Someone
 * who gets a device linked (e.g. by phishing a QR code scan) can read every
 * new message, and only the phone lists linked devices. Read-only: the server
 * only lets the phone unlink devices, so this never changes the list.
 */
export function startLinkedDeviceWatch(): void {
  if (isStarted || window.ConversationController.areWePrimaryDevice()) {
    return;
  }
  isStarted = true;
  drop(check());
  setInterval(() => {
    snoozed.clear();
    drop(check());
  }, CHECK_INTERVAL);
}

/** Called for every sync message; an unknown sender device triggers a check. */
export function noteSyncFromDevice(deviceId: number | undefined): void {
  if (!isStarted || deviceId == null || pendingCheck) {
    return;
  }
  const known = itemStorage.get('noise-known-devices');
  const isAccountedFor = (key: string) => key.startsWith(`${deviceId}.`);
  if (known?.some(isAccountedFor) || [...snoozed].some(isAccountedFor)) {
    return;
  }
  pendingCheck = setTimeout(() => {
    pendingCheck = undefined;
    drop(check());
  }, SYNC_CHECK_DELAY);
}

export async function listLinkedDevices(): Promise<
  ReadonlyArray<WatchedDevice>
> {
  const devices = await Promise.all((await getDevices()).map(decryptDevice));
  const known = itemStorage.get('noise-known-devices') ?? [];
  const ourDeviceId = itemStorage.user.getDeviceId();
  return devices
    .map(({ id, registrationId, name, createdAt, lastSeenAt }) => {
      const key = `${id}.${registrationId}`;
      return {
        id,
        key,
        name,
        createdAt,
        lastSeenAt,
        isPhone: id === PHONE_DEVICE_ID,
        isThisDevice: id === ourDeviceId,
        isKnown: known.includes(key),
      };
    })
    .sort((a, b) => a.id - b.id);
}

export async function markDevicesKnown(
  devices: ReadonlyArray<WatchedDevice>
): Promise<void> {
  const known = itemStorage.get('noise-known-devices') ?? [];
  await itemStorage.put('noise-known-devices', [
    ...new Set([...known, ...devices.map(device => device.key)]),
  ]);
}

async function check(): Promise<void> {
  if (
    isChecking ||
    isDialogOpen ||
    !itemStorage.get(
      'noise-linked-device-alerts',
      STORAGE_KEY_DEFAULTS['noise-linked-device-alerts']
    )
  ) {
    return;
  }
  isChecking = true;
  try {
    const devices = await listLinkedDevices();
    const known = itemStorage.get('noise-known-devices');
    // Forget unlinked devices so a re-link under the same id is noticed
    const current = new Set(devices.map(device => device.key));
    if (known?.some(key => !current.has(key))) {
      await itemStorage.put(
        'noise-known-devices',
        known.filter(key => current.has(key))
      );
    }

    // The first time, everything is up for review: a device linked before
    // Noise started watching would otherwise count as known forever
    const isFirstReview = known == null;
    const unseen = devices.filter(
      device =>
        !device.isKnown &&
        !snoozed.has(device.key) &&
        (isFirstReview || (!device.isPhone && !device.isThisDevice))
    );
    if (unseen.length > 0) {
      showAlert(unseen, isFirstReview);
    }
  } catch (error) {
    log.warn('check failed', Errors.toLogFormat(error));
  } finally {
    isChecking = false;
  }
}

function getDeviceLabel(
  i18n: typeof window.SignalContext.i18n,
  { id, name, isPhone, isThisDevice }: WatchedDevice
): string {
  const label = name
    ? `“${name}”`
    : i18n('icu:LinkedDeviceWatch__unnamed', { id: String(id) });
  if (isPhone) {
    return i18n('icu:LinkedDeviceWatch__phone', { name: label });
  }
  if (isThisDevice) {
    return i18n('icu:LinkedDeviceWatch__this-device', { name: label });
  }
  return label;
}

function showAlert(
  devices: ReadonlyArray<WatchedDevice>,
  isFirstReview: boolean
): void {
  // Don't replace another confirmation (e.g. a pending send)
  if (isShowingAnyModal(window.reduxStore.getState())) {
    setTimeout(() => drop(check()), MODAL_RETRY_DELAY);
    return;
  }

  const { i18n } = window.SignalContext;
  const names = new Intl.ListFormat(i18n.getLocale(), {
    type: 'conjunction',
  }).format(devices.map(device => getDeviceLabel(i18n, device)));

  isDialogOpen = true;
  showConfirmationDialog({
    title: isFirstReview
      ? i18n('icu:LinkedDeviceWatch__review-title')
      : i18n('icu:LinkedDeviceWatch__title', { count: devices.length }),
    description: isFirstReview
      ? i18n('icu:LinkedDeviceWatch__review-description', { names })
      : i18n('icu:LinkedDeviceWatch__description', {
          count: devices.length,
          names,
        }),
    okText: i18n('icu:LinkedDeviceWatch__confirm'),
    cancelText: i18n('icu:LinkedDeviceWatch__later'),
    confirmStyle: 'strong-destructive',
    reject: () => {
      isDialogOpen = false;
      for (const device of devices) {
        snoozed.add(device.key);
      }
    },
    resolve: () => {
      isDialogOpen = false;
      drop(markDevicesKnown(devices));
    },
  });
}
