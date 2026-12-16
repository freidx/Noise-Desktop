// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  checkDisplayServer,
  checkSandbox,
  findMount,
  parseMountInfo,
  runDeviceCheck,
} from '../../../app/deviceCheck.main.ts';
import type { DeviceCheckFs } from '../../../app/deviceCheck.main.ts';

const USER_DATA = '/home/me/.config/Noise';

const SWAPS_HEADER = 'Filename\t\t\t\tType\t\tSize\t\tUsed\t\tPriority\n';

// A LUKS-encrypted btrfs home like CachyOS sets up, with zram swap
const ENCRYPTED: Record<string, string> = {
  '/proc/self/mountinfo': [
    '22 1 0:21 / / rw - btrfs /dev/mapper/root rw',
    '30 22 0:21 /@home /home rw - btrfs /dev/mapper/root rw',
    '40 22 0:30 / /tmp rw - tmpfs tmpfs rw',
  ].join('\n'),
  '/proc/swaps': `${SWAPS_HEADER}/dev/zram0 partition 1000 0 100\n`,
  '/sys/power/state': 'freeze mem disk\n',
  '/sys/power/resume': '0:0\n',
  '/sys/class/block/dm-0/dm/uuid': 'CRYPT-LUKS2-abc-root\n',
  '/proc/self/limits':
    'Max cpu time              unlimited            unlimited            seconds\n' +
    'Max core file size        0                    unlimited            bytes\n',
  '/proc/self/status': 'Name:\tnoise\nNSpid:\t100\nSeccomp:\t0\n',
  // The unsandboxed zygote and the sandboxed one in its own PID namespace
  '/proc/101/stat': '101 (noise-desktop) S 100 1',
  '/proc/101/cmdline':
    '/opt/Noise/noise-desktop\0--type=zygote\0--no-zygote-sandbox\0',
  '/proc/101/status': 'NSpid:\t101\n',
  '/proc/102/stat': '102 (noise (desktop)) S 100 1',
  '/proc/102/cmdline': '/opt/Noise/noise-desktop --type=zygote\0',
  '/proc/102/status': 'NSpid:\t102\t1\n',
  // Another process's zygote isn't ours
  '/proc/103/stat': '103 (electron) S 1 1',
  '/proc/103/cmdline': '/usr/lib/electron\0--type=zygote\0',
  '/proc/103/status': 'NSpid:\t103\t1\n',
};

const WAYLAND = {
  sessionType: 'wayland',
  waylandDisplay: true,
  ozonePlatform: undefined,
};

const SANDBOX = { disabled: false, pid: 100 };

const PROC = { '/proc': ['self', '1', '100', '101', '102', '103'] };

const LINKS: Record<string, string> = {
  '/dev/mapper/root': '/dev/dm-0',
  '/dev/zram0': '/dev/zram0',
  '/dev/sda2': '/dev/sda2',
  '/dev/sda3': '/dev/sda3',
  '/sys/class/block/dm-0': '/sys/devices/virtual/block/dm-0',
  '/sys/class/block/dm-1': '/sys/devices/virtual/block/dm-1',
  '/sys/class/block/sda2': '/sys/devices/pci/block/sda/sda2',
  '/sys/class/block/sda3': '/sys/devices/pci/block/sda/sda3',
  '/sys/dev/block/8:3': '/sys/devices/pci/block/sda/sda3',
};

function makeFs(
  files: Record<string, string>,
  dirs: Record<string, ReadonlyArray<string>> = PROC
): DeviceCheckFs {
  return {
    readFile: path => files[path],
    readdir: path => dirs[path] ?? [],
    realpath: path =>
      LINKS[path] ?? (path.startsWith('/home/') ? path : undefined),
  };
}

function run(fs: DeviceCheckFs) {
  return Object.fromEntries(
    runDeviceCheck({
      fs,
      isAppLockEnabled: true,
      isKeyringAvailable: true,
      userDataPath: USER_DATA,
      displayServer: WAYLAND,
      sandbox: SANDBOX,
    }).map(({ id, status, reason }) => [id, `${status}:${reason}`])
  );
}

describe('deviceCheck', () => {
  it('finds the deepest mount, unescaping paths', () => {
    const mounts = parseMountInfo(
      [
        '1 0 0:1 / / rw - ext4 /dev/sda1 rw',
        '2 1 0:2 / /home/me/My\\040Files rw - ext4 /dev/sdb1 rw',
      ].join('\n')
    );
    assert.strictEqual(
      findMount(mounts, '/home/me/My Files/x')?.source,
      '/dev/sdb1'
    );
    assert.strictEqual(findMount(mounts, '/home/me/My')?.source, '/dev/sda1');
  });

  it('passes an encrypted disk with zram swap', () => {
    assert.deepEqual(run(makeFs(ENCRYPTED)), {
      appLock: 'ok:on',
      keyring: 'ok:available',
      diskEncryption: 'ok:encrypted',
      swap: 'ok:zram',
      hibernation: 'ok:no-swap',
      coreDumps: 'ok:off',
      displayServer: 'ok:wayland',
      sandbox: 'ok:on',
    });
  });

  it('warns about an unencrypted disk, swap and hibernation', () => {
    const fs = makeFs({
      ...ENCRYPTED,
      '/proc/self/mountinfo': '22 1 8:2 / / rw - ext4 /dev/sda2 rw',
      '/proc/swaps': `${SWAPS_HEADER}/dev/sda3 partition 1000 0 -2\n`,
      '/proc/self/limits':
        'Max core file size        unlimited  unlimited  bytes\n',
    });
    assert.deepEqual(run(fs), {
      appLock: 'ok:on',
      keyring: 'ok:available',
      diskEncryption: 'warning:unencrypted',
      swap: 'warning:unencrypted',
      hibernation: 'warning:unencrypted',
      coreDumps: 'warning:on',
      displayServer: 'ok:wayland',
      sandbox: 'ok:on',
    });
  });

  it('follows LVM down to the encrypted device', () => {
    const fs = makeFs(
      {
        ...ENCRYPTED,
        '/proc/self/mountinfo': '22 1 254:1 / / rw - ext4 /dev/dm-1 rw',
        '/sys/class/block/dm-1/dm/uuid': 'LVM-xyz\n',
      },
      { '/sys/class/block/dm-1/slaves': ['dm-0'] }
    );
    const { realpath } = fs;
    const withDm1: DeviceCheckFs = {
      ...fs,
      realpath: path => (path === '/dev/dm-1' ? path : realpath(path)),
    };
    assert.strictEqual(run(withDm1).diskEncryption, 'ok:encrypted');
  });

  it('checks a swap file on the disk it lives on', () => {
    const fs = makeFs({
      ...ENCRYPTED,
      '/proc/swaps': `${SWAPS_HEADER}/home/swapfile file 1000 0 -2\n`,
    });
    const result = run(fs);
    assert.strictEqual(result.swap, 'ok:encrypted');
    assert.strictEqual(result.hibernation, 'ok:encrypted');
  });

  it('uses the resume device when one is set', () => {
    const fs = makeFs({ ...ENCRYPTED, '/sys/power/resume': '8:3\n' });
    assert.strictEqual(run(fs).hibernation, 'warning:unencrypted');
  });

  it('recognises data kept in memory', () => {
    const fs = makeFs({
      ...ENCRYPTED,
      '/proc/self/mountinfo': `${ENCRYPTED['/proc/self/mountinfo']}\n50 30 0:50 / /home/me/.config rw - tmpfs tmpfs rw`,
    });
    assert.strictEqual(run(fs).diskEncryption, 'ok:ram');
  });

  it('passes when hibernation is unavailable', () => {
    const fs = makeFs({ ...ENCRYPTED, '/sys/power/state': 'freeze mem\n' });
    assert.strictEqual(run(fs).hibernation, 'ok:unavailable');
  });

  it("says when it can't tell", () => {
    const fs = makeFs({
      '/proc/self/mountinfo': '22 1 0:40 / / rw - zfs rpool/root rw',
    });
    assert.deepEqual(run(fs), {
      appLock: 'ok:on',
      keyring: 'ok:available',
      diskEncryption: 'unknown:unknown',
      swap: 'unknown:unknown',
      hibernation: 'unknown:unknown',
      coreDumps: 'unknown:unknown',
      displayServer: 'ok:wayland',
      sandbox: 'unknown:unknown',
    });
  });

  it('warns without the app lock or a keyring', () => {
    const results = runDeviceCheck({
      fs: makeFs(ENCRYPTED),
      isAppLockEnabled: false,
      isKeyringAvailable: false,
      userDataPath: USER_DATA,
      displayServer: WAYLAND,
      sandbox: SANDBOX,
    });
    assert.deepEqual(
      results.slice(0, 2).map(({ status }) => status),
      ['warning', 'warning']
    );
  });

  it('warns about X11 and XWayland', () => {
    const check = (displayServer: Parameters<typeof checkDisplayServer>[0]) =>
      checkDisplayServer(displayServer).reason;
    assert.strictEqual(
      check({ sessionType: 'x11', waylandDisplay: false, ozonePlatform: '' }),
      'x11'
    );
    assert.strictEqual(check({ ...WAYLAND, ozonePlatform: 'x11' }), 'xwayland');
    assert.strictEqual(
      check({ ...WAYLAND, ozonePlatform: 'wayland' }),
      'wayland'
    );
    assert.strictEqual(
      check({ sessionType: 'tty', waylandDisplay: false, ozonePlatform: '' }),
      'unknown'
    );
  });

  it('warns when the sandbox is off or has no namespaces', () => {
    const fs = makeFs(ENCRYPTED);
    assert.strictEqual(
      checkSandbox(fs, { ...SANDBOX, disabled: true }).reason,
      'off'
    );
    assert.strictEqual(
      checkSandbox(
        makeFs({ ...ENCRYPTED, '/proc/102/status': 'NSpid:\t102\n' }),
        SANDBOX
      ).reason,
      'no-namespaces'
    );
    assert.strictEqual(
      checkSandbox(fs, { disabled: false, pid: 999 }).reason,
      'unknown'
    );
  });
});
