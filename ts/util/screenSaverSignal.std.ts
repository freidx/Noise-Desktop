// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// KDE and most other desktops implement org.freedesktop.ScreenSaver; GNOME
// only has its own interface. Both emit ActiveChanged(true) on lock.
export const SCREEN_SAVER_INTERFACES: ReadonlyArray<string> = [
  'org.freedesktop.ScreenSaver',
  'org.gnome.ScreenSaver',
];

export function getScreenSaverMatchRules(): Array<string> {
  return SCREEN_SAVER_INTERFACES.map(
    name => `type='signal',interface='${name}',member='ActiveChanged'`
  );
}

const HEADER_PATTERN = /\binterface=([\w.]+); member=ActiveChanged$/;
const ARGUMENT_PATTERN = /^\s+boolean (true|false)$/;

/**
 * Parses dbus-monitor's output line by line and calls `onLock` when the
 * screen saver becomes active. A header line names the signal and the
 * argument follows on the next line.
 */
export function createScreenSaverParser(
  onLock: () => void
): (line: string) => void {
  let isExpectingArgument = false;
  return line => {
    const header = line.match(HEADER_PATTERN);
    if (header) {
      isExpectingArgument = SCREEN_SAVER_INTERFACES.includes(header[1] ?? '');
      return;
    }
    if (!isExpectingArgument) {
      return;
    }
    isExpectingArgument = false;
    if (line.match(ARGUMENT_PATTERN)?.[1] === 'true') {
      onLock();
    }
  };
}
