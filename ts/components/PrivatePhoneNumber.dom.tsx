// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX } from 'react';

import { UserText } from './UserText.dom.tsx';
import {
  PHONE_NUMBER_MASK,
  isPhoneNumberLike,
} from '../util/isPhoneNumberLike.std.ts';

// Masked with dots until hovered while the body has
// `noise-hide-phone-numbers` (set by App from the privacy setting)
export function PrivatePhoneNumber({
  phoneNumber,
}: {
  phoneNumber: string;
}): JSX.Element {
  return (
    <span className="PrivatePhoneNumber">
      <span className="PrivatePhoneNumber__mask" aria-hidden>
        {PHONE_NUMBER_MASK}
      </span>
      <span className="PrivatePhoneNumber__value">
        <UserText text={phoneNumber} />
      </span>
    </span>
  );
}

// For conversation titles, which are the phone number when there's no name
export function UserTextOrPhoneNumber({ text }: { text: string }): JSX.Element {
  if (isPhoneNumberLike(text)) {
    return <PrivatePhoneNumber phoneNumber={text} />;
  }
  return <UserText text={text} />;
}
