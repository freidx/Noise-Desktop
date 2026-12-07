// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { DraftBodyRanges } from '../types/BodyRange.std.ts';
import type { LinkPreviewType } from '../types/message/LinkPreviews.std.ts';
import { findLinks } from '../types/LinkPreview.std.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import { getLinkPreviewsForSend } from '../services/LinkPreview.preload.ts';
import { itemStorage } from '../textsecure/Storage.preload.ts';
import {
  hasBeforeSendHooks,
  hasCommands,
  runBeforeSendHooks,
  runCommand,
} from '../plugins/hooks.std.ts';
import { createLogger } from '../logging/log.std.ts';
import {
  stripTrackingParams,
  stripTrackingParamsFromUrl,
} from './stripTrackingParams.std.ts';

const log = createLogger('prepareOutgoingText');

/**
 * Removes tracking parameters from links in the text and link previews, if
 * the user has that turned on. Used for every kind of outgoing message,
 * including forwards.
 */
export function cleanOutgoingLinks(
  text: string,
  bodyRanges: DraftBodyRanges | undefined,
  preview: Array<LinkPreviewType>
): {
  text: string;
  bodyRanges: DraftBodyRanges | undefined;
  preview: Array<LinkPreviewType>;
} {
  if (
    !itemStorage.get(
      'noise-strip-tracking-params',
      STORAGE_KEY_DEFAULTS['noise-strip-tracking-params']
    )
  ) {
    return { text, bodyRanges, preview };
  }
  const stripped = stripTrackingParams(text, bodyRanges);
  return {
    text: stripped.text,
    bodyRanges: stripped.bodyRanges,
    preview: preview.map(item => ({
      ...item,
      url: stripTrackingParamsFromUrl(item.url),
    })),
  };
}

/**
 * Runs Noise's outgoing text transforms (plugin commands and hooks, tracking parameter
 * removal) and returns the text, body ranges and link previews to send.
 */
export async function prepareOutgoingText(
  conversationId: string,
  message: string,
  bodyRanges: DraftBodyRanges | undefined
): Promise<{
  message: string;
  bodyRanges: DraftBodyRanges | undefined;
  preview: Array<LinkPreviewType>;
}> {
  // Previews are matched against the text the user saw when they were fetched
  let preview = await getLinkPreviewsForSend(message, conversationId);
  let text = message;
  let ranges = bodyRanges;

  if (hasCommands() && !ranges?.length) {
    text = await runCommand(conversationId, text);
  }

  if (hasBeforeSendHooks()) {
    if (ranges?.length) {
      log.info('Skipping plugin onBeforeSend hooks: message has body ranges');
    } else {
      text = await runBeforeSendHooks(conversationId, text);
    }
  }

  ({
    text,
    bodyRanges: ranges,
    preview,
  } = cleanOutgoingLinks(text, ranges, preview));

  if (text !== message) {
    // Recipients drop previews whose URL isn't in the body
    const links = new Set(findLinks(text));
    preview = preview.filter(item => links.has(item.url));
  }

  return { message: text, bodyRanges: ranges, preview };
}
