// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { showConfirmationDialog } from './showConfirmationDialog.dom.tsx';
import { cleanOpenedLink } from './cleanOpenedLink.dom.ts';

/**
 * Intercepts clicks on http(s) links to clean them (redirects unwrapped,
 * tracking parameters stripped, if that's on) and, with `confirm`, to ask
 * before they open in the browser. `href` is already parsed, so a lookalike
 * domain shows up in its punycode (xn--) form.
 */
export function installLinkHandler({
  confirm,
}: {
  confirm: boolean;
}): () => void {
  const { i18n } = window.SignalContext;
  let bypass: Element | undefined;

  const onClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) {
      return;
    }
    const anchor = event.target.closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement) || anchor === bypass) {
      return;
    }
    if (anchor.protocol !== 'http:' && anchor.protocol !== 'https:') {
      return;
    }

    const target = cleanOpenedLink(anchor.href);
    if (!confirm && target === anchor.href) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const open = () => {
      if (target !== anchor.href) {
        // Only ever an http(s) URL; main opens it like any other link
        window.location.href = target;
        return;
      }
      bypass = anchor;
      try {
        anchor.click();
      } finally {
        bypass = undefined;
      }
    };

    if (!confirm) {
      open();
      return;
    }

    showConfirmationDialog({
      title: i18n('icu:LinkConfirmation__title', {
        host: new URL(target).host,
      }),
      description: target,
      okText: i18n('icu:LinkConfirmation__open'),
      resolve: open,
    });
  };

  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}
