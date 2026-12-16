// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  checkAutoLogin,
  checkClipboardHistory,
  checkDisplayServer,
  checkFileIndexing,
  checkPtrace,
  checkRecentFiles,
  checkSandbox,
  checkScreenLock,
  checkThumbnails,
  findMount,
  parseIni,
  parseMountInfo,
  runDeviceCheck,
} from '../../../app/deviceCheck.main.ts';
import type {
  DeviceCheckFs,
  UserSession,
} from '../../../app/deviceCheck.main.ts';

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
  '/proc/sys/kernel/yama/ptrace_scope': '1\n',
  // A KDE session that keeps nothing it doesn't need to
  '/home/me/.config/klipperrc': '[General]\nKeepClipboardContents=false\n',
  '/home/me/.config/baloofilerc':
    '[Basic Settings]\nIndexing-Enabled=false\n\n[General]\ndbVersion=2\n',
  '/home/me/.config/kactivitymanagerd-pluginsrc':
    '[Plugin-org.kde.ActivityManager.Resources.Scoring]\nwhat-to-remember=2\n',
};

const SESSION: UserSession = {
  username: 'me',
  desktop: 'KDE',
  configHome: '/home/me/.config',
  dataHome: '/home/me/.local/share',
  cacheHome: '/home/me/.cache',
};

const WAYLAND = {
  sessionType: 'wayland',
  waylandDisplay: true,
  ozonePlatform: undefined,
};

const SANDBOX = { disabled: false, pid: 100 };

const PROC = {
  '/proc': ['self', '1', '100', '101', '102', '103'],
  '/run/systemd': ['system'],
};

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
  '/etc/systemd/system/display-manager.service':
    '/usr/lib/systemd/system/sddm.service',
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

function run(fs: DeviceCheckFs, session = SESSION) {
  return Object.fromEntries(
    runDeviceCheck({
      fs,
      isAppLockEnabled: true,
      isKeyringAvailable: true,
      userDataPath: USER_DATA,
      displayServer: WAYLAND,
      sandbox: SANDBOX,
      session,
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
      ptrace: 'ok:restricted',
      autoLogin: 'ok:off',
      screenLock: 'ok:on',
      clipboardHistory: 'ok:not-saved',
      fileIndexing: 'ok:off',
      thumbnails: 'ok:none',
      recentFiles: 'ok:empty',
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
      ptrace: 'ok:restricted',
      autoLogin: 'ok:off',
      screenLock: 'ok:on',
      clipboardHistory: 'ok:not-saved',
      fileIndexing: 'ok:off',
      thumbnails: 'ok:none',
      recentFiles: 'ok:empty',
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
    const fs = makeFs(
      { '/proc/self/mountinfo': '22 1 0:40 / / rw - zfs rpool/root rw' },
      {}
    );
    assert.deepEqual(run(fs, { ...SESSION, desktop: 'XFCE' }), {
      appLock: 'ok:on',
      keyring: 'ok:available',
      diskEncryption: 'unknown:unknown',
      swap: 'unknown:unknown',
      hibernation: 'unknown:unknown',
      coreDumps: 'unknown:unknown',
      displayServer: 'ok:wayland',
      sandbox: 'unknown:unknown',
      ptrace: 'unknown:unknown',
      // SDDM without any settings files doesn't log in by itself
      autoLogin: 'ok:off',
      screenLock: 'unknown:unknown',
      clipboardHistory: 'unknown:unknown',
      fileIndexing: 'unknown:unknown',
      thumbnails: 'ok:none',
      recentFiles: 'ok:empty',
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
      session: SESSION,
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

  it('finds the zygote behind the setuid sandbox helper', () => {
    // chrome-sandbox stays in our namespace; the zygote it starts doesn't
    const files = {
      ...ENCRYPTED,
      '/proc/102/stat': '102 (chrome-sandbox) S 100 1',
      '/proc/102/cmdline':
        '/opt/Noise/chrome-sandbox\0/opt/Noise/noise-desktop\0--type=zygote\0',
      '/proc/102/status': 'NSpid:\t102\n',
      '/proc/104/stat': '104 (noise-desktop) S 102 1',
      '/proc/104/cmdline': '/opt/Noise/noise-desktop --type=zygote\0',
      '/proc/104/status': 'NSpid:\t104\t1\n',
    };
    const dirs = { ...PROC, '/proc': [...PROC['/proc'], '104'] };
    assert.strictEqual(checkSandbox(makeFs(files, dirs), SANDBOX).reason, 'on');
  });

  it('parses KConfig and TOML-style files', () => {
    const ini = parseIni(
      [
        'top=1',
        '[Greeter][Wallpaper]',
        'Image=file:///a=b',
        '[General]',
        '# comment',
        'exclude folders[$e]=$HOME/x/',
        'user = "greeter"',
      ].join('\n')
    );
    assert.strictEqual(ini.get('')?.get('top'), '1');
    assert.strictEqual(
      ini.get('Greeter][Wallpaper')?.get('Image'),
      'file:///a=b'
    );
    assert.strictEqual(ini.get('General')?.get('exclude folders'), '$HOME/x/');
    assert.strictEqual(ini.get('General')?.get('user'), 'greeter');
  });

  it('checks Yama ptrace_scope', () => {
    const check = (files: Record<string, string>) =>
      checkPtrace(makeFs(files)).reason;
    assert.strictEqual(
      check({ '/proc/sys/kernel/yama/ptrace_scope': '0\n' }),
      'classic'
    );
    assert.strictEqual(
      check({ '/proc/sys/kernel/yama/ptrace_scope': '3\n' }),
      'admin-only'
    );
    assert.strictEqual(
      check({ '/sys/kernel/security/lsm': 'capability,landlock,apparmor' }),
      'no-yama'
    );
    assert.strictEqual(check({}), 'unknown');
  });

  describe('automatic login', () => {
    function check(
      files: Record<string, string>,
      dm: string | undefined,
      dirs: Record<string, ReadonlyArray<string>> = {}
    ) {
      const fs = makeFs(files, { ...PROC, ...dirs });
      return checkAutoLogin(
        {
          ...fs,
          realpath: path =>
            path === '/etc/systemd/system/display-manager.service'
              ? dm && `/usr/lib/systemd/system/${dm}.service`
              : fs.realpath(path),
        },
        SESSION
      ).reason;
    }

    it('reads SDDM drop-ins, with the main file last', () => {
      const dirs = {
        '/etc/sddm.conf.d': ['kde_settings.conf'],
        '/etc': ['sddm.conf'],
      };
      assert.strictEqual(
        check(
          { '/etc/sddm.conf.d/kde_settings.conf': '[Autologin]\nUser=me\n' },
          'sddm',
          { '/etc/sddm.conf.d': ['kde_settings.conf'] }
        ),
        'on'
      );
      assert.strictEqual(
        check(
          {
            '/etc/sddm.conf.d/kde_settings.conf': '[Autologin]\nUser=me\n',
            '/etc/sddm.conf': '[Autologin]\nUser=\n',
          },
          'sddm',
          dirs
        ),
        'off'
      );
      // Listed but unreadable
      assert.strictEqual(check({}, 'sddm', dirs), 'unknown');
    });

    it('reads GDM, LightDM and greetd', () => {
      assert.strictEqual(
        check(
          {
            '/etc/gdm/custom.conf':
              '[daemon]\nAutomaticLoginEnable=True\nAutomaticLogin=me\n',
          },
          'gdm'
        ),
        'on'
      );
      assert.strictEqual(
        check(
          {
            '/etc/gdm/custom.conf':
              '[daemon]\nAutomaticLoginEnable=False\nAutomaticLogin=me\n',
          },
          'gdm'
        ),
        'off'
      );
      // GDM always has its file
      assert.strictEqual(check({}, 'gdm'), 'unknown');
      assert.strictEqual(
        check(
          { '/etc/lightdm/lightdm.conf': '[Seat:*]\nautologin-user=me\n' },
          'lightdm'
        ),
        'on'
      );
      assert.strictEqual(
        check(
          {
            '/etc/greetd/config.toml':
              '[default_session]\nuser = "greeter"\n\n[initial_session]\nuser = "me"\n',
          },
          'greetd'
        ),
        'on'
      );
    });

    it('only warns for this user', () => {
      assert.strictEqual(
        check(
          { '/etc/lightdm/lightdm.conf': '[Seat:*]\nautologin-user=kiosk\n' },
          'lightdm'
        ),
        'off'
      );
    });

    it('finds console autologin and unknown display managers', () => {
      assert.strictEqual(
        check(
          {
            '/etc/systemd/system/getty@tty1.service.d/autologin.conf':
              "[Service]\nExecStart=\nExecStart=-/sbin/agetty -o '-p -f -- \\\\u' --noclear --autologin me %I $TERM\n",
          },
          undefined,
          {
            '/etc/systemd/system': ['getty@tty1.service.d'],
            '/etc/systemd/system/getty@tty1.service.d': ['autologin.conf'],
          }
        ),
        'on'
      );
      assert.strictEqual(check({}, undefined), 'off');
      assert.strictEqual(check({}, 'someday-dm'), 'unknown');
    });
  });

  it('checks KDE screen locking', () => {
    const check = (text: string | undefined, desktop = 'KDE') =>
      checkScreenLock(
        makeFs(
          text == null ? {} : { '/home/me/.config/kscreenlockerrc': text }
        ),
        { ...SESSION, desktop }
      ).reason;
    assert.strictEqual(check(undefined), 'on');
    assert.strictEqual(check('[Daemon]\nAutolock=false\n'), 'off');
    assert.strictEqual(
      check('[Daemon]\nLockOnResume=false\n'),
      'not-on-resume'
    );
    assert.strictEqual(check(undefined, 'GNOME'), 'unknown');
  });

  it('warns about Klipper saving its history', () => {
    assert.strictEqual(
      checkClipboardHistory(makeFs({}), SESSION).reason,
      'klipper'
    );
    assert.strictEqual(
      checkClipboardHistory(makeFs(ENCRYPTED), SESSION).reason,
      'not-saved'
    );
  });

  it('warns about content indexing', () => {
    const baloo = (text: string) =>
      checkFileIndexing(
        makeFs({ '/home/me/.config/baloofilerc': text }),
        SESSION
      ).reason;
    assert.strictEqual(baloo(''), 'baloo');
    assert.strictEqual(
      baloo('[General]\nonly basic indexing=true\n'),
      'names-only'
    );
    assert.strictEqual(
      checkFileIndexing(
        makeFs(ENCRYPTED, { '/home/me/.cache/tracker3': ['files'] }),
        SESSION
      ).reason,
      'tracker'
    );
    assert.strictEqual(
      checkFileIndexing(makeFs({}), { ...SESSION, desktop: 'GNOME' }).reason,
      'off'
    );
  });

  it('warns about thumbnails and recent files', () => {
    assert.strictEqual(
      checkThumbnails(
        makeFs({}, { '/home/me/.cache/thumbnails/large': ['abc.png'] }),
        SESSION
      ).reason,
      'cached'
    );
    assert.strictEqual(
      checkRecentFiles(
        makeFs({
          ...ENCRYPTED,
          '/home/me/.local/share/recently-used.xbel':
            '<xbel><bookmark href="file:///home/me/Downloads/a.jpg"/></xbel>',
        }),
        SESSION
      ).reason,
      'saved'
    );
    // KDE's activity manager remembers by default
    assert.strictEqual(checkRecentFiles(makeFs({}), SESSION).reason, 'saved');
    assert.strictEqual(
      checkRecentFiles(makeFs({}), { ...SESSION, desktop: 'GNOME' }).reason,
      'empty'
    );
  });
});
