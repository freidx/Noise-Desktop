// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { getConversationPrivacySetting } from '../../util/conversationPrivacy.std.ts';

describe('getConversationPrivacySetting', () => {
  it('follows the global setting when the chat has no override', () => {
    assert.isTrue(getConversationPrivacySetting({}, 'readReceipts', true));
    assert.isFalse(getConversationPrivacySetting({}, 'readReceipts', false));
    assert.isTrue(
      getConversationPrivacySetting(undefined, 'linkPreviews', true)
    );
  });

  it('uses the chat override over the global setting', () => {
    assert.isFalse(
      getConversationPrivacySetting(
        { noiseReadReceipts: false },
        'readReceipts',
        true
      )
    );
    assert.isTrue(
      getConversationPrivacySetting(
        { noiseTypingIndicators: true },
        'typingIndicators',
        false
      )
    );
  });

  it('only reads the override for the requested setting', () => {
    assert.isTrue(
      getConversationPrivacySetting(
        { noiseLinkPreviews: false },
        'typingIndicators',
        true
      )
    );
  });
});
