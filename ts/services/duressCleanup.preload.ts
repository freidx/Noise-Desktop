// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger, withLogsMuted } from '../logging/log.std.ts';
import { DataWriter } from '../sql/Client.dom.ts';
import * as Errors from '../types/errors.std.ts';
import { appLockClient } from '../util/appLockClient.preload.ts';

const log = createLogger('startupCleanup');

// Chats deleted this session. Storage sync keeps re-pinning them from the
// phone's pinned list, so it checks this.
const deletedChats = new Set<string>();

export function isDuressDeletedChat(conversationId: string): boolean {
  return deletedChats.has(conversationId);
}

/**
 * After a selective duress unlock, deletes the chosen chats before the inbox
 * is shown. Nothing is synced: the phone and other devices keep the chats.
 * Nothing is logged while it runs, since whoever unlocked can read the log
 * and deleting messages logs every chat and chunk.
 */
export async function runDuressCleanup(): Promise<void> {
  let ids: ReadonlyArray<string>;
  try {
    ids = await appLockClient.getDuressChats();
  } catch (error) {
    log.error('Failed', Errors.toLogFormat(error));
    return;
  }

  for (const id of ids) {
    deletedChats.add(id);
  }
  await withLogsMuted(() => deleteChats(ids));
}

async function deleteChats(ids: ReadonlyArray<string>): Promise<void> {
  for (const id of ids) {
    const conversation = window.ConversationController.get(id);
    if (!conversation) {
      continue;
    }
    try {
      // 'message-request' is the source that neither sends a delete sync
      // nor deletes call events on other devices
      // oxlint-disable-next-line no-await-in-loop
      await conversation.destroyMessages({ source: 'message-request' });
      // Pinned chats stay in the list even when empty. Only the local flag
      // is cleared: the pinned list is synced through the storage service,
      // and the phone must keep its pins.
      if (conversation.get('isPinned')) {
        conversation.set({ isPinned: false });
        // oxlint-disable-next-line no-await-in-loop
        await DataWriter.updateConversation(conversation.attributes);
      }
    } catch {
      // Logs are muted; carry on with the rest
    }
  }
}
