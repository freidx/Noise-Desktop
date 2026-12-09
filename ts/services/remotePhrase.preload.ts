// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import {
  MAX_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '../types/AppLock.std.ts';
import { getMessageById } from '../messages/getMessageById.preload.ts';
import type { MessageModel } from '../models/messages.preload.ts';
import { appLockClient } from '../util/appLockClient.preload.ts';
import { SECOND } from '../util/durations/index.std.ts';
import { sleep } from '../util/sleep.std.ts';

const log = createLogger('remotePhrase');

// Extra time after the queue empties, for a delete sent right after the phrase
const GRACE_PERIOD = 10 * SECOND;

/**
 * Called for Note to Self messages synced from another device. Messages that
 * waited on the server (while Noise was off or locked) arrive in order, so
 * waiting for the queue to empty means a later delete or edit of the phrase
 * has been applied by the time it's checked again.
 */
export async function maybeRunRemotePhrase(
  message: MessageModel
): Promise<void> {
  const body = message.get('body');
  if (
    !body ||
    body.length < MIN_PASSWORD_LENGTH ||
    body.length > MAX_SECRET_LENGTH
  ) {
    return;
  }

  try {
    const status = await appLockClient.getStatus();
    if (!status.hasRemoteLock && !status.hasRemoteWipe) {
      return;
    }

    await window.waitForEmptyEventQueue();
    await sleep(GRACE_PERIOD);
    await window.waitForEmptyEventQueue();

    const latest = await getMessageById(message.id);
    if (
      !latest ||
      latest.get('deletedForEveryone') ||
      latest.get('body') !== body
    ) {
      return;
    }

    const result = await appLockClient.runRemotePhrase(body);
    if (result.ok) {
      log.warn('Remote phrase matched');
    }
  } catch (error) {
    // Better to miss a phrase than to act on a state we couldn't check
    log.error('Failed to check message', Errors.toLogFormat(error));
  }
}
