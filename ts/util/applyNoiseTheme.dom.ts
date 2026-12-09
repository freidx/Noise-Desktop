// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import {
  DEFAULT_NOISE_THEME,
  NOISE_THEME_CLASS_NAMES,
  parseNoiseTheme,
} from '../types/NoiseTheme.std.ts';

// Any theme but Signal's gets `noise-theme` (for the shared accent fixes)
// plus its own class with the token values
export function applyNoiseTheme(value: unknown): void {
  const theme = parseNoiseTheme(value);
  const { classList } = document.body;
  for (const [name, className] of Object.entries(NOISE_THEME_CLASS_NAMES)) {
    classList.toggle(className, name === theme);
  }
  classList.toggle('noise-theme', theme !== DEFAULT_NOISE_THEME);
}
