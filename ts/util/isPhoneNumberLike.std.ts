// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Conversation titles fall back to the formatted phone number when there's
// no name, so a title made only of digits and phone punctuation is treated
// as a number. A group named like a phone number gets hidden too, which is
// harmless.
const PHONE_NUMBER_CHARS = /^\+?[\d\s().\- ‐-―]+$/;
const MIN_DIGITS = 5;

// The same length for every number so it doesn't hint at the country
export const PHONE_NUMBER_MASK = '\u2022'.repeat(10);

export function isPhoneNumberLike(text: string): boolean {
  if (!PHONE_NUMBER_CHARS.test(text)) {
    return false;
  }
  return text.replace(/\D/g, '').length >= MIN_DIGITS;
}
