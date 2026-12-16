// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import { DataWriter } from '../sql/Client.dom.ts';
import * as Errors from '../types/errors.std.ts';
import { appLockClient } from '../util/appLockClient.preload.ts';

const log = createLogger('startupCleanup');

/**
 * After a selective duress unlock, deletes the chosen chats before the inbox
 * is shown. Nothing is synced: the phone and other devices keep the chats.
 * Logs stay vague on purpose, since whoever unlocked can read them.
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
    } catch (error) {
      log.error('Failed for one item', Errors.toLogFormat(error));
    }
  }
}
