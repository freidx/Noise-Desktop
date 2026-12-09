// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Linux launchers, scripts and packages. Unlike isFileDangerous these aren't
// blocked, since sending scripts is normal, but saving a received one asks
// first. The name alone misses files without an extension, so the start of
// the file is checked too (isContentRunnable).
const RUNNABLE_FILE_TYPES =
  /\.(APPIMAGE|BASH|CSH|DEB|DESKTOP|FISH|FLATPAK|FLATPAKREF|FLATPAKREPO|KSH|PKG\.TAR\.[A-Z0-9]+|PL|PY|RB|RPM|RUN|SH|SNAP|ZSH)(\.|\s)*?$/i;

export function isFileRunnable(fileName: string): boolean {
  return RUNNABLE_FILE_TYPES.test(fileName);
}

/** How much of a file isContentRunnable needs. */
export const RUNNABLE_SNIFF_LENGTH = 512;

const ELF_MAGIC = [0x7f, 0x45, 0x4c, 0x46];

/**
 * Programs, scripts and launchers by their contents: an ELF header, a `#!`
 * line, or a `[Desktop Entry]` group, which file managers recognize without
 * the .desktop extension. The sender's MIME type isn't used, since they
 * choose it.
 */
export function isContentRunnable(start: Uint8Array<ArrayBuffer>): boolean {
  if (ELF_MAGIC.every((byte, index) => start[index] === byte)) {
    return true;
  }
  const text = new TextDecoder().decode(
    start.subarray(0, RUNNABLE_SNIFF_LENGTH)
  );
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  return trimmed.startsWith('#!') || /^\[Desktop Entry\]/m.test(trimmed);
}
