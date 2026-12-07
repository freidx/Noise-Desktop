// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { installSocketGuard } from '../../util/socketGuard.node.ts';

// Runs before anything in this preload can open a connection
const { proxyUrl, proxyStrict } = window.SignalContext.config;
if (proxyStrict && proxyUrl) {
  const { hostname, port } = new URL(proxyUrl);
  installSocketGuard({ host: hostname, port: Number(port) || 1080 });
}
