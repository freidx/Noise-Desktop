// Copyright 2025 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only
import { itemStorage } from '../textsecure/Storage.preload.ts';
import type { ConversationPrivacyOverrides } from './conversationPrivacy.std.ts';
import { getConversationPrivacySetting } from './conversationPrivacy.std.ts';

export function getLinkPreviewSetting(): boolean {
  return itemStorage.get('linkPreviews', false);
}

export function getTypingIndicatorSetting(): boolean {
  return itemStorage.get('typingIndicators', false);
}
export function getReadReceiptSetting(): boolean {
  return itemStorage.get('read-receipt-setting', false);
}
export function getLinkPreviewSettingForConversation(
  conversation: ConversationPrivacyOverrides | undefined
): boolean {
  return getConversationPrivacySetting(
    conversation,
    'linkPreviews',
    getLinkPreviewSetting()
  );
}

export function getTypingIndicatorSettingForConversation(
  conversation: ConversationPrivacyOverrides | undefined
): boolean {
  return getConversationPrivacySetting(
    conversation,
    'typingIndicators',
    getTypingIndicatorSetting()
  );
}

export function getReadReceiptSettingForConversation(
  conversation: ConversationPrivacyOverrides | undefined
): boolean {
  return getConversationPrivacySetting(
    conversation,
    'readReceipts',
    getReadReceiptSetting()
  );
}

export function getSealedSenderIndicatorSetting(): boolean {
  return itemStorage.get('sealedSenderIndicators', false);
}

export function areStoryViewReceiptsEnabled(): boolean {
  return (
    itemStorage.get('storyViewReceiptsEnabled') ??
    itemStorage.get('read-receipt-setting') ??
    false
  );
}
