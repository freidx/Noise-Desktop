// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { createScreenSaverParser } from '../../util/screenSaverSignal.std.ts';

const KDE_HEADER =
  'signal time=1796647828.42 sender=:1.29 -> destination=(null destination) serial=3061 path=/ScreenSaver; interface=org.freedesktop.ScreenSaver; member=ActiveChanged';
const GNOME_HEADER =
  'signal time=1796647828.42 sender=:1.12 -> destination=(null destination) serial=88 path=/org/gnome/ScreenSaver; interface=org.gnome.ScreenSaver; member=ActiveChanged';

function run(lines: ReadonlyArray<string>): number {
  let locks = 0;
  const parse = createScreenSaverParser(() => {
    locks += 1;
  });
  lines.forEach(parse);
  return locks;
}

describe('createScreenSaverParser', () => {
  it('reports a lock on KDE and GNOME', () => {
    assert.strictEqual(run([KDE_HEADER, '   boolean true']), 1);
    assert.strictEqual(run([GNOME_HEADER, '   boolean true']), 1);
  });

  it('ignores unlocking', () => {
    assert.strictEqual(run([KDE_HEADER, '   boolean false']), 0);
  });

  it('ignores other signals and stray arguments', () => {
    assert.strictEqual(
      run([
        'signal time=1 sender=org.freedesktop.DBus -> destination=:1.7 serial=1 path=/org/freedesktop/DBus; interface=org.freedesktop.DBus; member=NameAcquired',
        '   string ":1.7"',
        '   boolean true',
        'signal time=1 sender=:1.5 -> destination=(null destination) serial=2 path=/x; interface=org.example.Other; member=ActiveChanged',
        '   boolean true',
      ]),
      0
    );
  });

  it('only reads the line right after the header', () => {
    assert.strictEqual(
      run([KDE_HEADER, '   boolean false', '   boolean true']),
      0
    );
  });
});
