// Copyright 2021 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import { isValidLink } from '../types/LinkPreview.std.ts';

export function openLinkInWebBrowser(url: string): void {
  if (!isValidLink(url)) {
    return;
  }
  // Noise: main asks about links the app didn't approve. Only the main
  // window has this.
  window.IPC?.approveExternalUrl(url);
  window.location.href = url;
}
