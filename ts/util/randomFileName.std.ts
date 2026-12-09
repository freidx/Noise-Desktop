// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Only plain extensions are kept, so nothing from the original name can ride
// along in a long or odd "extension"
const EXTENSION = /\.[a-z0-9]{1,8}$/i;

/** Replaces a file name with `id`, keeping a plain extension like `.pdf` */
export function randomizeFileName(fileName: string, id: string): string {
  const extension = EXTENSION.exec(fileName)?.[0];
  return extension && extension.length < fileName.length
    ? `${id}${extension.toLowerCase()}`
    : id;
}
