// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX } from 'react';
import { tw } from '../../packages/axo/src/tw.dom.tsx';
import type { LocalizerType } from '../types/I18N.std.ts';

export type PropsType = {
  i18n: LocalizerType;
  customCss: string;
  onCustomCssChange: (css: string) => void;
};

export function CustomCssPage({
  i18n,
  customCss,
  onCustomCssChange,
}: PropsType): JSX.Element {
  return (
    <div className={tw('flex h-full flex-col gap-4 p-4')}>
      <p className={tw('type-body-small text-secondary')}>
        {i18n('icu:CustomCssPage__description')}
      </p>
      <textarea
        className={tw(
          'min-h-100 w-full grow resize-y rounded-lg border border-secondary bg-surface-secondary p-4 font-mono type-body-medium text-primary',
          'focus:axo-focus-ring'
        )}
        aria-label={i18n('icu:Preferences__customCss')}
        placeholder={i18n('icu:CustomCssPage__placeholder')}
        value={customCss}
        onChange={e => onCustomCssChange(e.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
      />
    </div>
  );
}
