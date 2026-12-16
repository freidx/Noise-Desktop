// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { isValidLink } from '../types/LinkPreview.std.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { cleanLinkUrl } from './stripTrackingParams.std.ts';
import { openLinkInWebBrowser } from './openLinkInWebBrowser.dom.ts';

/**
 * Unwraps redirect links and strips tracking parameters from a link that is
 * about to be opened, if the user has tracking removal turned on.
 */
export function cleanOpenedLink(url: string): string {
  if (
    !itemStorage.get(
      'noise-strip-tracking-params',
      STORAGE_KEY_DEFAULTS['noise-strip-tracking-params']
    )
  ) {
    return url;
  }
  return cleanLinkUrl(url);
}

/** Opens a link from a message (e.g. a link preview) after cleaning it. */
export function openMessageLink(url: string): void {
  const cleaned = cleanOpenedLink(url);
  openLinkInWebBrowser(isValidLink(cleaned) ? cleaned : url);
}
