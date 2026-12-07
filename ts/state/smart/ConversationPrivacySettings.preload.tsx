// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useSelector } from 'react-redux';
import { memo, useCallback, useMemo } from 'react';
import { ConversationPrivacySettings } from '../../components/conversation/conversation-details/ConversationPrivacySettings.dom.tsx';
import { getIntl } from '../selectors/user.std.ts';
import { getConversationByIdSelector } from '../selectors/conversations.dom.ts';
import { getItems } from '../selectors/items.dom.ts';
import { strictAssert } from '../../util/assert.std.ts';
import { useConversationsActions } from '../ducks/conversations.preload.ts';
import type { ConversationPrivacyKey } from '../../util/conversationPrivacy.std.ts';

export type SmartConversationPrivacySettingsProps = {
  conversationId: string;
};

export const SmartConversationPrivacySettings = memo(
  function SmartConversationPrivacySettings({
    conversationId,
  }: SmartConversationPrivacySettingsProps) {
    const i18n = useSelector(getIntl);
    const items = useSelector(getItems);
    const conversationSelector = useSelector(getConversationByIdSelector);
    const { setPrivacyOverride } = useConversationsActions();
    const conversation = conversationSelector(conversationId);
    strictAssert(conversation, 'Expected a conversation to be found');

    const globalValues = useMemo(
      () => ({
        readReceipts: items['read-receipt-setting'] ?? false,
        typingIndicators: items.typingIndicators ?? false,
        linkPreviews: items.linkPreviews ?? false,
      }),
      [items]
    );

    const overrides = useMemo(
      () => ({
        readReceipts: conversation.noiseReadReceipts,
        typingIndicators: conversation.noiseTypingIndicators,
        linkPreviews: conversation.noiseLinkPreviews,
      }),
      [conversation]
    );

    const setPrivacyOverrideForConversation = useCallback(
      (key: ConversationPrivacyKey, value: boolean | undefined) =>
        setPrivacyOverride(conversationId, key, value),
      [conversationId, setPrivacyOverride]
    );

    return (
      <ConversationPrivacySettings
        i18n={i18n}
        globalValues={globalValues}
        overrides={overrides}
        setPrivacyOverride={setPrivacyOverrideForConversation}
      />
    );
  }
);
