// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Colour themes layered on top of the light/dark setting. Each one has a
// light and a dark variant, defined in stylesheets/components/NoiseThemes.scss.
export const NOISE_THEMES = [
  'signal',
  'hearth',
  'tide',
  'moss',
  'dusk',
  'rose',
  'ink',
  'amoled',
] as const;

export type NoiseThemeType = (typeof NOISE_THEMES)[number];

export const DEFAULT_NOISE_THEME = 'signal' satisfies NoiseThemeType;

// Signal's own look needs no class
export const NOISE_THEME_CLASS_NAMES: Record<
  Exclude<NoiseThemeType, typeof DEFAULT_NOISE_THEME>,
  string
> = {
  hearth: 'noise-theme--hearth',
  tide: 'noise-theme--tide',
  moss: 'noise-theme--moss',
  dusk: 'noise-theme--dusk',
  rose: 'noise-theme--rose',
  ink: 'noise-theme--ink',
  amoled: 'noise-theme--amoled',
};

export function parseNoiseTheme(value: unknown): NoiseThemeType {
  return NOISE_THEMES.find(theme => theme === value) ?? DEFAULT_NOISE_THEME;
}
