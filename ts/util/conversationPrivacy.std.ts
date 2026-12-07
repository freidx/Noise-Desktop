// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Per-chat overrides for the global read receipt, typing indicator and link
// preview settings. They're local only and never synced to storage service.

export type ConversationPrivacyKey =
  | 'readReceipts'
  | 'typingIndicators'
  | 'linkPreviews';

export const CONVERSATION_PRIVACY_FIELDS = {
  readReceipts: 'noiseReadReceipts',
  typingIndicators: 'noiseTypingIndicators',
  linkPreviews: 'noiseLinkPreviews',
} as const satisfies Record<ConversationPrivacyKey, string>;

export type ConversationPrivacyOverrides = {
  // Ternary: undefined means unset, so the chat follows the global setting
  noiseReadReceipts?: boolean;
  noiseTypingIndicators?: boolean;
  noiseLinkPreviews?: boolean;
};

export function getConversationPrivacySetting(
  conversation: ConversationPrivacyOverrides | undefined,
  key: ConversationPrivacyKey,
  globalValue: boolean
): boolean {
  return conversation?.[CONVERSATION_PRIVACY_FIELDS[key]] ?? globalValue;
}
