// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { normalizeRemotePhrase } from '../../types/AppLock.std.ts';

describe('normalizeRemotePhrase', () => {
  it('ignores case and extra spacing', () => {
    assert.strictEqual(
      normalizeRemotePhrase('  Purple  Rain\nnow '),
      'purple rain now'
    );
  });

  it('applies NFKC like the KDF', () => {
    assert.strictEqual(normalizeRemotePhrase('ﬁne phrase'), 'fine phrase');
  });

  it('keeps different phrases different', () => {
    assert.notStrictEqual(
      normalizeRemotePhrase('purple rain'),
      normalizeRemotePhrase('purplerain')
    );
  });
});
