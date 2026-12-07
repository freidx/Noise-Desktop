// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import type { MessageAttributesType } from '../model-types.std.ts';
import type { ConversationModel } from '../models/conversations.preload.ts';
import { isConversationMuted } from '../util/isConversationMuted.std.ts';
import type {
  BeforeSendHook,
  MessageHook,
  PluginMessage,
  Unsubscribe,
} from './types.std.ts';

const log = createLogger('plugins');

type Registered<T> = { pluginId: string; hook: T };

const beforeSendHooks = new Set<Registered<BeforeSendHook>>();
const messageHooks = new Set<Registered<MessageHook>>();

export function addBeforeSendHook(
  pluginId: string,
  hook: BeforeSendHook
): Unsubscribe {
  const entry = { pluginId, hook };
  beforeSendHooks.add(entry);
  return () => beforeSendHooks.delete(entry);
}

export function addMessageHook(
  pluginId: string,
  hook: MessageHook
): Unsubscribe {
  const entry = { pluginId, hook };
  messageHooks.add(entry);
  return () => messageHooks.delete(entry);
}

export async function runBeforeSendHooks(
  conversationId: string,
  text: string
): Promise<string> {
  let result = text;
  for (const { pluginId, hook } of beforeSendHooks) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      const next = await hook({ conversationId, text: result });
      if (typeof next === 'string') {
        result = next;
      }
    } catch (error) {
      log.error(`${pluginId}: onBeforeSend threw`, Errors.toLogFormat(error));
    }
  }
  return result;
}

export function hasBeforeSendHooks(): boolean {
  return beforeSendHooks.size > 0;
}

export function notifyPluginsOfMessage(
  message: Readonly<MessageAttributesType>,
  conversation: ConversationModel
): void {
  if (!messageHooks.size) {
    return;
  }

  const pluginMessage: PluginMessage = {
    id: message.id,
    conversationId: message.conversationId,
    conversationTitle: conversation.getTitle(),
    isConversationMuted: isConversationMuted(conversation.attributes),
    type:
      message.type === 'incoming' || message.type === 'outgoing'
        ? message.type
        : 'other',
    body: message.body ?? '',
    sentAt: message.sent_at,
  };

  for (const { pluginId, hook } of messageHooks) {
    try {
      hook(pluginMessage);
    } catch (error) {
      log.error(`${pluginId}: onMessage threw`, Errors.toLogFormat(error));
    }
  }
}
