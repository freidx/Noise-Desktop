// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

const CUSTOM_CSS_STYLE_ID = 'custom-css';

export function applyCustomCss(css: string): void {
  let styleEl = document.getElementById(CUSTOM_CSS_STYLE_ID);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = CUSTOM_CSS_STYLE_ID;
    // Append to the end of <body> so user rules win over stylesheets in <head>
    document.body.appendChild(styleEl);
  }
  styleEl.textContent = css;
}
