// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { isValidLink } from '../types/LinkPreview.std.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { showConfirmationDialog } from './showConfirmationDialog.dom.tsx';
import { cleanOpenedLink } from './cleanOpenedLink.dom.ts';
import { openLinkInWebBrowser } from './openLinkInWebBrowser.dom.ts';
import { haveUserPluginsRun } from '../plugins/loader.dom.ts';

/**
 * Asks before `url` opens in the browser. The URL is already parsed, so a
 * lookalike domain shows up in its punycode (xn--) form.
 */
function confirmLink(url: string, open: () => void): void {
  const { i18n } = window.SignalContext;
  showConfirmationDialog({
    title: i18n('icu:LinkConfirmation__title', { host: new URL(url).host }),
    description: url,
    okText: i18n('icu:LinkConfirmation__open'),
    resolve: open,
  });
}

/**
 * Intercepts clicks and middle clicks on http(s) links to clean them
 * (redirects unwrapped, tracking parameters stripped, if that's on) and, with
 * `confirm`, to ask before they open. Only real clicks are approved for main
 * to open; anything else, such as a plugin's synthetic click, is left for
 * main to ask about.
 */
export function installLinkHandler({
  confirm,
}: {
  confirm: boolean;
}): () => void {
  const onClick = (event: MouseEvent) => {
    if (!event.isTrusted || event.button > 1) {
      return;
    }
    if (event.type === 'auxclick' && event.button !== 1) {
      return;
    }
    if (!(event.target instanceof Element)) {
      return;
    }
    const anchor = event.target.closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) {
      return;
    }
    if (anchor.protocol !== 'http:' && anchor.protocol !== 'https:') {
      return;
    }

    const target = cleanOpenedLink(anchor.href);

    // A plugin could have rewritten this link, or would be able to change
    // the confirmation dialog, so leave it to main's native dialog
    if (haveUserPluginsRun()) {
      if (target !== anchor.href) {
        event.preventDefault();
        event.stopPropagation();
        window.location.href = target;
      }
      return;
    }

    if (!confirm && target === anchor.href) {
      window.IPC.approveExternalUrl(target);
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    // Only ever an http(s) URL; main opens it like any other link
    const open = () => {
      window.IPC.approveExternalUrl(target);
      window.location.href = target;
    };
    if (confirm) {
      confirmLink(target, open);
    } else {
      open();
    }
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('auxclick', onClick, true);
  };
}

/**
 * Opens a link from a message that isn't an anchor, such as a link preview,
 * cleaned and confirmed like a clicked link.
 */
export function openMessageLink(url: string): void {
  const cleaned = cleanOpenedLink(url);
  const target = isValidLink(cleaned) ? cleaned : url;
  const open = () => openLinkInWebBrowser(target);
  if (
    isValidLink(target) &&
    itemStorage.get(
      'noise-confirm-links',
      STORAGE_KEY_DEFAULTS['noise-confirm-links']
    )
  ) {
    confirmLink(target, open);
  } else {
    open();
  }
}
