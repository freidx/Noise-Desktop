// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { itemStorage } from '../textsecure/Storage.preload.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import {
  PHONE_NUMBER_MASK,
  isPhoneNumberLike,
} from './isPhoneNumberLike.std.ts';

// For text outside the app that can't be revealed on hover, like
// notifications and file names
export function hidePhoneNumberIfEnabled(title: string): string {
  const isHidden = itemStorage.get(
    'noise-hide-phone-numbers',
    STORAGE_KEY_DEFAULTS['noise-hide-phone-numbers']
  );
  return isHidden && isPhoneNumberLike(title) ? PHONE_NUMBER_MASK : title;
}
