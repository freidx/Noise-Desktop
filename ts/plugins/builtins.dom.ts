// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { BuiltinPlugin } from './types.std.ts';

const TEXT_SHORTCUTS: ReadonlyArray<[string, string]> = [
  ['shrug', '¯\\_(ツ)_/¯'],
  ['tableflip', '(╯°□°)╯︵ ┻━┻'],
  ['unflip', '┬─┬ノ( º _ ºノ)'],
  ['lenny', '( ͡° ͜ʖ ͡°)'],
  ['disapprove', 'ಠ_ಠ'],
];

const textShortcuts: BuiltinPlugin = {
  id: 'builtin:text-shortcuts',
  name: 'Text shortcuts',
  description:
    'Adds /shrug, /tableflip, /unflip, /lenny and /disapprove commands.',
  start(api) {
    const removers = TEXT_SHORTCUTS.map(([name, face]) =>
      api.addCommand({
        name,
        description: `Appends ${face} to your message`,
        usage: '[message]',
        run: ({ args }) => (args ? `${args} ${face}` : face),
      })
    );
    return () => removers.forEach(remove => remove());
  },
};

const blurMedia: BuiltinPlugin = {
  id: 'builtin:blur-media',
  name: 'Blur media',
  description:
    'Blurs images, videos and stickers in conversations until you hover over them.',
  start(api) {
    return api.addStyle(`
      .module-message .module-image__image,
      .module-message video {
        filter: blur(24px);
        transition: filter 150ms ease-out;
      }
      .module-message .module-image:hover .module-image__image,
      .module-message video:hover {
        filter: none;
      }
    `);
  },
};

// Styled by the plugin's own stylesheet, not manifest.css
// oxlint-disable-next-line signal-desktop/enforce-class-name-has-styles
const PRIVACY_SCREEN_CLASS = 'noise-privacy-screen--blurred';

const privacyScreen: BuiltinPlugin = {
  id: 'builtin:privacy-screen',
  name: 'Privacy screen',
  description:
    'Blurs the whole window while it is not focused, so passers-by can’t read your chats.',
  start(api) {
    const removeStyle = api.addStyle(`
      body.${PRIVACY_SCREEN_CLASS} > * {
        filter: blur(16px);
      }
    `);
    const onBlur = () => document.body.classList.add(PRIVACY_SCREEN_CLASS);
    const onFocus = () => document.body.classList.remove(PRIVACY_SCREEN_CLASS);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    if (!document.hasFocus()) {
      onBlur();
    }
    return () => {
      removeStyle();
      onFocus();
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  },
};

const confirmLinks: BuiltinPlugin = {
  id: 'builtin:confirm-links',
  name: 'Confirm links',
  description:
    'Shows the full address and asks for confirmation before opening a link in your browser.',
  start() {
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

      // oxlint-disable-next-line no-alert
      if (window.confirm(`Open this link in your browser?\n\n${anchor.href}`)) {
        bypass = anchor;
        try {
          anchor.click();
        } finally {
          bypass = undefined;
        }
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  },
};

export const BUILTIN_PLUGINS: ReadonlyArray<BuiltinPlugin> = [
  textShortcuts,
  blurMedia,
  privacyScreen,
  confirmLinks,
];
