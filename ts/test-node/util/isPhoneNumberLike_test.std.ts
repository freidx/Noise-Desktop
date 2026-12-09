// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { isPhoneNumberLike } from '../../util/isPhoneNumberLike.std.ts';

describe('isPhoneNumberLike', () => {
  it('matches formatted phone numbers', () => {
    assert.isTrue(isPhoneNumberLike('+61 412 345 678'));
    assert.isTrue(isPhoneNumberLike('(02) 9876 5432'));
    assert.isTrue(isPhoneNumberLike('+1 202-555-0123'));
    assert.isTrue(isPhoneNumberLike('+12025550123'));
  });

  it('ignores names and short numbers', () => {
    assert.isFalse(isPhoneNumberLike('Alice'));
    assert.isFalse(isPhoneNumberLike('Team 2024'));
    assert.isFalse(isPhoneNumberLike('1234'));
    assert.isFalse(isPhoneNumberLike(''));
  });
});
