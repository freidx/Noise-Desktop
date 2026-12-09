// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX, KeyboardEvent } from 'react';
import classNames from 'classnames';
import { AxoContainer } from '../axo/AxoContainer.dom.tsx';
import { AxoList } from '../axo/items/AxoList.dom.tsx';
import { AxoItem } from '../axo/items/AxoItem.dom.tsx';
import { AxoSelectItem } from '../axo/items/AxoSelectItem.dom.tsx';
import { AxoSwitchItem } from '../axo/items/AxoSwitchItem.dom.tsx';
import { AxoTextItem } from '../axo/items/AxoTextItem.dom.tsx';
import { tw } from '../axo/tw.dom.tsx';
import { SampleMessageBubbles } from './SampleMessageBubbles.dom.tsx';
import { NoiseConversationBackground } from './conversation/NoiseConversationBackground.dom.tsx';
import { DEFAULT_BUBBLE_COLOR } from '../types/ChatStyle.std.ts';
import type { LocalizerType } from '../types/I18N.std.ts';
import type { ThemeSettingType } from '../util/theme.std.ts';
import { NOISE_THEMES } from '../types/NoiseTheme.std.ts';
import type { NoiseThemeType } from '../types/NoiseTheme.std.ts';

export type PropsType = {
  i18n: LocalizerType;
  noiseTheme: NoiseThemeType;
  onNoiseThemeChange: (value: NoiseThemeType) => void;
  hasChatBackground: boolean;
  onChatBackgroundChange: (value: boolean) => void;
  themeSetting: ThemeSettingType | undefined;
  onThemeChange: (value: ThemeSettingType) => void;
};

// Each swatch carries its theme's class, so it shows that theme's colours
// whatever the app is using
const SWATCH_CLASS_NAMES = {
  signal: 'NoiseThemeSwatch--signal',
  hearth: 'noise-theme--hearth',
  tide: 'noise-theme--tide',
  moss: 'noise-theme--moss',
  dusk: 'noise-theme--dusk',
  rose: 'noise-theme--rose',
  ink: 'noise-theme--ink',
  amoled: 'noise-theme--amoled',
} as const satisfies Record<NoiseThemeType, string>;

const THEME_SETTINGS: ReadonlyArray<ThemeSettingType> = [
  'system',
  'light',
  'dark',
];

export function getNoiseThemeLabel(
  i18n: LocalizerType,
  theme: NoiseThemeType
): string {
  switch (theme) {
    case 'signal':
      return i18n('icu:ThemesPage__theme--signal');
    case 'hearth':
      return i18n('icu:ThemesPage__theme--hearth');
    case 'tide':
      return i18n('icu:ThemesPage__theme--tide');
    case 'moss':
      return i18n('icu:ThemesPage__theme--moss');
    case 'dusk':
      return i18n('icu:ThemesPage__theme--dusk');
    case 'rose':
      return i18n('icu:ThemesPage__theme--rose');
    case 'ink':
      return i18n('icu:ThemesPage__theme--ink');
    case 'amoled':
      return i18n('icu:ThemesPage__theme--amoled');
    default:
      return theme satisfies never;
  }
}

export function getThemeSettingLabel(
  i18n: LocalizerType,
  setting: ThemeSettingType
): string {
  switch (setting) {
    case 'system':
      return i18n('icu:themeSystem');
    case 'light':
      return i18n('icu:themeLight');
    case 'dark':
      return i18n('icu:themeDark');
    default:
      return setting satisfies never;
  }
}

// Laid out like the chat colour page: a sample chat in the current theme,
// the swatches, then the settings rows
export function ThemesPage({
  i18n,
  noiseTheme,
  onNoiseThemeChange,
  hasChatBackground,
  onChatBackgroundChange,
  themeSetting,
  onThemeChange,
}: PropsType): JSX.Element {
  // Only the selected swatch is tabbable, as in a radio group; the arrow keys
  // pick the next one. Settings focuses the first tabbable element when the
  // page opens, so this also keeps that on the selected theme.
  const onSwatchKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    if (step == null) {
      return;
    }
    event.preventDefault();
    const index = NOISE_THEMES.indexOf(noiseTheme);
    const count = NOISE_THEMES.length;
    const next = NOISE_THEMES[(index + step + count) % count];
    if (next == null) {
      return;
    }
    onNoiseThemeChange(next);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-theme="${next}"]`)
      ?.focus();
  };

  return (
    <AxoContainer.Root>
      <div
        className={tw(
          'relative mb-4 overflow-hidden bg-surface-primary',
          'border-[0.5px] border-secondary py-4',
          'curved-2xl'
        )}
      >
        {hasChatBackground && <NoiseConversationBackground />}
        <div className={tw('relative')}>
          <SampleMessageBubbles
            bubbleColor={DEFAULT_BUBBLE_COLOR}
            i18n={i18n}
          />
        </div>
      </div>

      <AxoList.Group>
        <AxoList.Root>
          <AxoList.Body>
            <div
              className="ChatColorPicker__bubbles"
              role="radiogroup"
              aria-label={i18n('icu:ThemesPage__theme')}
              tabIndex={-1}
              onKeyDown={onSwatchKeyDown}
            >
              {NOISE_THEMES.map(theme => {
                const isSelected = theme === noiseTheme;
                const label = getNoiseThemeLabel(i18n, theme);
                const swatchClassName = SWATCH_CLASS_NAMES[theme];
                return (
                  <button
                    key={theme}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    data-theme={theme}
                    aria-label={label}
                    title={label}
                    className={classNames(
                      'ChatColorPicker__bubble',
                      'NoiseThemeSwatch',
                      swatchClassName,
                      { 'ChatColorPicker__bubble--selected': isSelected }
                    )}
                    onClick={() => onNoiseThemeChange(theme)}
                  />
                );
              })}
            </div>
          </AxoList.Body>
        </AxoList.Root>

        <AxoList.Root>
          <AxoList.Body>
            <AxoItem.Group>
              <AxoTextItem.Root
                symbol="palette"
                label={i18n('icu:ThemesPage__theme')}
                value={getNoiseThemeLabel(i18n, noiseTheme)}
              />
              <AxoSelectItem.Root
                symbol="contrast"
                label={i18n('icu:ThemesPage__mode')}
                disabled={themeSetting === undefined}
                value={themeSetting ?? 'system'}
                placeholder=""
                onValueChange={value => {
                  const setting = THEME_SETTINGS.find(item => item === value);
                  if (setting) {
                    onThemeChange(setting);
                  }
                }}
                options={THEME_SETTINGS.map(setting => ({
                  label: getThemeSettingLabel(i18n, setting),
                  value: setting,
                }))}
              />
              <AxoSwitchItem.Root
                symbol="photo"
                label={i18n('icu:ThemesPage__background')}
                description={i18n('icu:ThemesPage__background--description')}
                checked={hasChatBackground}
                onCheckedChange={onChatBackgroundChange}
              />
            </AxoItem.Group>
          </AxoList.Body>
        </AxoList.Root>
      </AxoList.Group>
    </AxoContainer.Root>
  );
}
