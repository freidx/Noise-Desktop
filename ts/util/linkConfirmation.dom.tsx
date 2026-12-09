// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { showConfirmationDialog } from './showConfirmationDialog.dom.tsx';

/**
 * Asks before a link opens in the browser. `href` is already parsed, so a
 * lookalike domain shows up in its punycode (xn--) form.
 */
export function installLinkConfirmation(): () => void {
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

    event.preventDefault();
    event.stopPropagation();

    showConfirmationDialog({
      title: i18n('icu:LinkConfirmation__title', { host: anchor.host }),
      description: anchor.href,
      okText: i18n('icu:LinkConfirmation__open'),
      resolve: () => {
        bypass = anchor;
        try {
          anchor.click();
        } finally {
          bypass = undefined;
        }
      },
    });
  };

  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}
