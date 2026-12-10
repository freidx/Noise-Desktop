// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { SendStatus } from '../messages/MessageSendState.std.ts';
import type { ServiceIdString } from '../types/ServiceId.std.ts';
import type { MessageType } from '../state/ducks/conversations.preload.ts';

export type ReadPosition = Readonly<{
  conversationId: string;
  messageId: string;
  isTyping: boolean;
}>;

// Where each person has read up to among the loaded messages: the newest of
// our messages they sent a read receipt for, or their own newest message,
// since sending one means they've seen the chat. Someone who is typing has
// the chat open, so they sit on the newest message while they type.
//
// Without the newest messages loaded (opened at an unread marker, jumped to a
// quote, …) someone may have read further than what's loaded, so nobody is
// placed until scrolling reaches the bottom; otherwise avatars would sit on a
// stale message and jump along as newer pages load.
export function getReadPositions({
  getConversationIdForServiceId,
  haveNewest,
  messageIds,
  messages,
  ourConversationId,
  typingConversationIds,
}: Readonly<{
  getConversationIdForServiceId: (
    serviceId: ServiceIdString
  ) => string | undefined;
  haveNewest: boolean;
  messageIds: ReadonlyArray<string>;
  messages: Readonly<Record<string, MessageType | undefined>>;
  ourConversationId: string | undefined;
  typingConversationIds: ReadonlyArray<string>;
}>): ReadonlyArray<ReadPosition> {
  const messageIdByConversationId = new Map<string, string>();
  const setPosition = (conversationId: string, messageId: string) => {
    if (
      conversationId !== ourConversationId &&
      !messageIdByConversationId.has(conversationId)
    ) {
      messageIdByConversationId.set(conversationId, messageId);
    }
  };

  if (!haveNewest) {
    return [];
  }

  const newestMessageId = messageIds.at(-1);
  if (newestMessageId) {
    typingConversationIds.forEach(id => setPosition(id, newestMessageId));
  }

  for (let i = messageIds.length - 1; i >= 0; i -= 1) {
    const messageId = messageIds[i];
    const message = messageId ? messages[messageId] : undefined;
    if (!message) {
      continue;
    }
    if (message.type === 'outgoing') {
      for (const [conversationId, sendState] of Object.entries(
        message.sendStateByConversationId ?? {}
      )) {
        // Not isRead(), which also counts members we skipped sending to
        if (
          sendState.status === SendStatus.Read ||
          sendState.status === SendStatus.Viewed
        ) {
          setPosition(conversationId, message.id);
        }
      }
    } else if (message.type === 'incoming' && message.sourceServiceId) {
      const authorId = getConversationIdForServiceId(message.sourceServiceId);
      if (authorId) {
        setPosition(authorId, message.id);
      }
    }
  }

  const typing = new Set(typingConversationIds);
  return [...messageIdByConversationId].map(([conversationId, messageId]) => ({
    conversationId,
    messageId,
    isTyping: typing.has(conversationId),
  }));
}
