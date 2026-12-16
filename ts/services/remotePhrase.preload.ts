// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import {
  MAX_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '../types/AppLock.std.ts';
import { getMessageById } from '../messages/getMessageById.dom.ts';
import type { MessageModel } from '../models/messages.dom.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { unlink } from '../textsecure/WebAPI.preload.ts';
import { appLockClient } from '../util/appLockClient.preload.ts';
import { SECOND } from '../util/durations/index.std.ts';
import { sleep } from '../util/sleep.std.ts';

const log = createLogger('remotePhrase');

// Extra time after the queue empties, for a delete sent right after the phrase
const GRACE_PERIOD = 10 * SECOND;

// Texts already checked that matched nothing, so repeats cost no KDF
const MAX_CHECKED = 200;
const checked = new Set<string>();

type Pending = Readonly<{ id: string; body: string; arrivedAt: number }>;
const pending: Array<Pending> = [];
let isRunning = false;

/**
 * Called for Note to Self messages synced from another device. Messages that
 * waited on the server (while Noise was off or locked) arrive in order, so
 * waiting for the queue to empty means a later delete or edit of the phrase
 * has been applied by the time it's checked again.
 *
 * Each check costs a KDF in main, so after a backlog the newest messages
 * are checked first: that's where a phrase sent to a lost device will be.
 */
export async function maybeRunRemotePhrase(
  message: MessageModel
): Promise<void> {
  const body = message.get('body');
  if (
    !body ||
    body.length < MIN_PASSWORD_LENGTH ||
    body.length > MAX_SECRET_LENGTH ||
    checked.has(body)
  ) {
    return;
  }

  try {
    const status = await appLockClient.getStatus();
    if (!status.hasRemoteLock && !status.hasRemoteWipe) {
      return;
    }
  } catch (error) {
    log.error('Failed to check message', Errors.toLogFormat(error));
    return;
  }

  pending.push({ id: message.id, body, arrivedAt: Date.now() });
  if (isRunning) {
    return;
  }
  isRunning = true;
  try {
    await window.waitForEmptyEventQueue();
    while (pending.length > 0) {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      const next = pending.pop()!;
      // oxlint-disable-next-line no-await-in-loop
      await checkPending(next);
    }
  } finally {
    isRunning = false;
  }
}

async function checkPending({ id, body, arrivedAt }: Pending): Promise<void> {
  if (checked.has(body)) {
    return;
  }
  try {
    const wait = arrivedAt + GRACE_PERIOD - Date.now();
    if (wait > 0) {
      await sleep(wait);
    }
    await window.waitForEmptyEventQueue();

    const latest = await getMessageById(id);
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
      return;
    }
    if (checked.size >= MAX_CHECKED) {
      checked.clear();
    }
    checked.add(body);
  } catch (error) {
    // Better to miss a phrase than to act on a state we couldn't check
    log.error('Failed to check message', Errors.toLogFormat(error));
  }
}

/**
 * Before the erase phrase wipes local data, unlink this device the way
 * upstream's "Delete all data" does. A primary device would delete the
 * account instead, which an erase phrase must never do.
 */
export async function unlinkBeforeErase(): Promise<void> {
  try {
    if (window.ConversationController.areWePrimaryDevice()) {
      return;
    }
    const deviceId = itemStorage.user.getDeviceId();
    if (deviceId == null) {
      return;
    }
    await unlink(deviceId);
    log.warn('Unlinked before erasing');
  } catch (error) {
    // Erase anyway: the server may have unlinked us before the socket closed
    log.error('Failed to unlink', Errors.toLogFormat(error));
  }
}
