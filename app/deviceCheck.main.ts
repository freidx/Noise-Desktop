// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { app, ipcMain as ipc } from 'electron';
import type { BrowserWindow } from 'electron';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename } from 'node:path';

import { createLogger } from '../ts/logging/log.std.ts';
import type {
  DeviceCheckReport,
  DeviceCheckResult,
} from '../ts/types/DeviceCheck.std.ts';

const log = createLogger('deviceCheck');

// Everything is read as the normal user from /proc and /sys. Nothing is
// changed and nothing leaves the machine.
export type DeviceCheckFs = Readonly<{
  readFile: (path: string) => string | undefined;
  readdir: (path: string) => ReadonlyArray<string>;
  realpath: (path: string) => string | undefined;
}>;

const nodeFs: DeviceCheckFs = {
  readFile: path => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  },
  readdir: path => {
    try {
      return readdirSync(path);
    } catch {
      return [];
    }
  },
  realpath: path => {
    try {
      return realpathSync(path);
    } catch {
      return undefined;
    }
  },
};

type Encryption = 'encrypted' | 'ram' | 'unencrypted' | 'unknown';

type Mount = Readonly<{ mountPoint: string; fsType: string; source: string }>;

// /proc escapes spaces and the like as octal, e.g. "\040"
function unescapeProc(value: string): string {
  return value.replace(/\\([0-7]{3})/g, (_, octal: string) =>
    String.fromCharCode(parseInt(octal, 8))
  );
}

export function parseMountInfo(text: string): ReadonlyArray<Mount> {
  const mounts = new Array<Mount>();
  for (const line of text.split('\n')) {
    const fields = line.split(' ');
    const separator = fields.indexOf('-');
    const mountPoint = fields[4];
    const fsType = fields[separator + 1];
    const source = fields[separator + 2];
    if (separator < 6 || !mountPoint || !fsType || source == null) {
      continue;
    }
    mounts.push({
      mountPoint: unescapeProc(mountPoint),
      fsType,
      source: unescapeProc(source),
    });
  }
  return mounts;
}

export function findMount(
  mounts: ReadonlyArray<Mount>,
  path: string
): Mount | undefined {
  let best: Mount | undefined;
  for (const mount of mounts) {
    const { mountPoint } = mount;
    const contains =
      path === mountPoint ||
      path.startsWith(mountPoint === '/' ? '/' : `${mountPoint}/`);
    // Later mounts on the same point hide earlier ones
    if (contains && mountPoint.length >= (best?.mountPoint.length ?? 0)) {
      best = mount;
    }
  }
  return best;
}

function getBlockEncryption(
  fs: DeviceCheckFs,
  name: string,
  depth = 0
): Encryption {
  if (name.startsWith('zram')) {
    return 'ram';
  }
  const base = `/sys/class/block/${name}`;
  if (depth > 8 || fs.realpath(base) == null) {
    return 'unknown';
  }
  if (fs.readFile(`${base}/dm/uuid`)?.startsWith('CRYPT-')) {
    return 'encrypted';
  }
  // LVM, RAID and the like: encrypted only if everything underneath is
  const slaves = fs.readdir(`${base}/slaves`);
  if (slaves.length === 0) {
    return 'unencrypted';
  }
  return combine(slaves.map(slave => getBlockEncryption(fs, slave, depth + 1)));
}

function combine(values: ReadonlyArray<Encryption>): Encryption {
  if (values.includes('unencrypted')) {
    return 'unencrypted';
  }
  if (values.includes('unknown')) {
    return 'unknown';
  }
  return values.every(value => value === 'ram') ? 'ram' : 'encrypted';
}

function getDeviceEncryption(fs: DeviceCheckFs, device: string): Encryption {
  const resolved = fs.realpath(device);
  return resolved?.startsWith('/dev/')
    ? getBlockEncryption(fs, basename(resolved))
    : 'unknown';
}

function getPathEncryption(
  fs: DeviceCheckFs,
  mounts: ReadonlyArray<Mount>,
  path: string
): Encryption {
  const mount = findMount(mounts, fs.realpath(path) ?? path);
  if (!mount) {
    return 'unknown';
  }
  if (mount.fsType === 'tmpfs' || mount.fsType === 'ramfs') {
    return 'ram';
  }
  if (mount.fsType === 'ecryptfs') {
    return 'encrypted';
  }
  return mount.source.startsWith('/dev/')
    ? getDeviceEncryption(fs, mount.source)
    : 'unknown';
}

function getSwapEncryption(
  fs: DeviceCheckFs,
  mounts: ReadonlyArray<Mount>
): ReadonlyArray<Encryption> | undefined {
  const text = fs.readFile('/proc/swaps');
  if (text == null) {
    return undefined;
  }
  return text
    .split('\n')
    .slice(1)
    .map(line => line.trim().split(/\s+/))
    .filter(([fileName]) => fileName)
    .map(([fileName, type]) => {
      const path = unescapeProc(fileName);
      return type === 'partition'
        ? getDeviceEncryption(fs, path)
        : getPathEncryption(fs, mounts, path);
    });
}

function checkSwap(
  swaps: ReadonlyArray<Encryption> | undefined
): DeviceCheckResult {
  const id = 'swap';
  if (swaps == null) {
    return { id, status: 'unknown', reason: 'unknown' };
  }
  if (swaps.length === 0) {
    return { id, status: 'ok', reason: 'none' };
  }
  const encryption = combine(swaps);
  if (encryption === 'ram') {
    return { id, status: 'ok', reason: 'zram' };
  }
  if (encryption === 'encrypted') {
    return { id, status: 'ok', reason: 'encrypted' };
  }
  return encryption === 'unencrypted'
    ? { id, status: 'warning', reason: 'unencrypted' }
    : { id, status: 'unknown', reason: 'unknown' };
}

function checkHibernation(
  fs: DeviceCheckFs,
  swaps: ReadonlyArray<Encryption> | undefined
): DeviceCheckResult {
  const id = 'hibernation';
  const states = fs.readFile('/sys/power/state')?.trim().split(/\s+/);
  if (states == null) {
    return { id, status: 'unknown', reason: 'unknown' };
  }
  if (!states.includes('disk')) {
    return { id, status: 'ok', reason: 'unavailable' };
  }

  // A resume device set at boot is where the image goes. Without one, systemd
  // picks a swap device when hibernating, so any of them could be used.
  let encryption: Encryption;
  const resume = fs.readFile('/sys/power/resume')?.trim();
  if (resume && resume !== '0:0') {
    const device = fs.realpath(`/sys/dev/block/${resume}`);
    encryption = device ? getBlockEncryption(fs, basename(device)) : 'unknown';
  } else if (swaps == null) {
    encryption = 'unknown';
  } else {
    const diskSwaps = swaps.filter(swap => swap !== 'ram');
    if (diskSwaps.length === 0) {
      return { id, status: 'ok', reason: 'no-swap' };
    }
    encryption = combine(diskSwaps);
  }

  if (encryption === 'encrypted' || encryption === 'ram') {
    return { id, status: 'ok', reason: 'encrypted' };
  }
  return encryption === 'unencrypted'
    ? { id, status: 'warning', reason: 'unencrypted' }
    : { id, status: 'unknown', reason: 'unknown' };
}

function checkDisk(
  fs: DeviceCheckFs,
  mounts: ReadonlyArray<Mount>,
  userDataPath: string
): DeviceCheckResult {
  const id = 'diskEncryption';
  switch (getPathEncryption(fs, mounts, userDataPath)) {
    case 'encrypted':
      return { id, status: 'ok', reason: 'encrypted' };
    case 'ram':
      return { id, status: 'ok', reason: 'ram' };
    case 'unencrypted':
      return { id, status: 'warning', reason: 'unencrypted' };
    default:
      return { id, status: 'unknown', reason: 'unknown' };
  }
}

// Child processes inherit the limit, so the main process's is the one that
// counts. Crash handlers like systemd-coredump respect a limit of 0 too.
function checkCoreDumps(fs: DeviceCheckFs): DeviceCheckResult {
  const id = 'coreDumps';
  const soft = fs
    .readFile('/proc/self/limits')
    ?.match(/^Max core file size\s+(\S+)/m)?.[1];
  if (soft == null) {
    return { id, status: 'unknown', reason: 'unknown' };
  }
  return soft === '0'
    ? { id, status: 'ok', reason: 'off' }
    : { id, status: 'warning', reason: 'on' };
}

export type DisplayServer = Readonly<{
  // XDG_SESSION_TYPE and WAYLAND_DISPLAY
  sessionType: string | undefined;
  waylandDisplay: boolean;
  // --ozone-platform, --ozone-platform-hint or ELECTRON_OZONE_PLATFORM_HINT
  ozonePlatform: string | undefined;
}>;

// On X11 any client can read keystrokes and capture other windows. Under
// XWayland that's true for the other X clients on the same server.
export function checkDisplayServer({
  sessionType,
  waylandDisplay,
  ozonePlatform,
}: DisplayServer): DeviceCheckResult {
  const id = 'displayServer';
  if (!waylandDisplay) {
    return sessionType === 'x11' || sessionType == null || sessionType === ''
      ? { id, status: 'warning', reason: 'x11' }
      : { id, status: 'unknown', reason: 'unknown' };
  }
  return ozonePlatform === 'x11'
    ? { id, status: 'warning', reason: 'xwayland' }
    : { id, status: 'ok', reason: 'wayland' };
}

function getNamespaceDepth(fs: DeviceCheckFs, pid: number | 'self') {
  const nspid = fs.readFile(`/proc/${pid}/status`)?.match(/^NSpid:(.*)$/m)?.[1];
  return nspid?.trim().split(/\s+/).length;
}

function getParentPid(fs: DeviceCheckFs, pid: string): number | undefined {
  // The command name can hold spaces and parentheses, so skip past the last ")"
  const stat = fs.readFile(`/proc/${pid}/stat`);
  const fields = stat?.slice(stat.lastIndexOf(')') + 2).split(' ');
  return fields?.[1] ? Number(fields[1]) : undefined;
}

// The main window runs without the sandbox, as in Signal Desktop, but the
// other windows and helper processes use it. Chromium's sandboxed zygote
// sits in its own PID namespace (via user namespaces or the setuid helper),
// so a zygote deeper than the browser process means the sandbox is working.
// app.getAppMetrics() doesn't list zygotes, so they're found in /proc as
// the browser's children.
export function checkSandbox(
  fs: DeviceCheckFs,
  { disabled, pid }: Readonly<{ disabled: boolean; pid: number }>
): DeviceCheckResult {
  const id = 'sandbox';
  if (disabled) {
    return { id, status: 'warning', reason: 'off' };
  }
  const own = getNamespaceDepth(fs, 'self');
  const zygotes = fs
    .readdir('/proc')
    .filter(
      child =>
        /^\d+$/.test(child) &&
        getParentPid(fs, child) === pid &&
        fs
          .readFile(`/proc/${child}/cmdline`)
          // Chromium rewrites its title with spaces instead of NULs
          ?.split(/[\0 ]/)
          .includes('--type=zygote')
    )
    .map(child => getNamespaceDepth(fs, Number(child)))
    .filter(depth => depth != null);
  if (own == null || zygotes.length === 0) {
    return { id, status: 'unknown', reason: 'unknown' };
  }
  return zygotes.some(depth => depth > own)
    ? { id, status: 'ok', reason: 'on' }
    : { id, status: 'warning', reason: 'no-namespaces' };
}

export function runDeviceCheck({
  fs = nodeFs,
  isAppLockEnabled,
  isKeyringAvailable,
  userDataPath,
  displayServer,
  sandbox,
}: Readonly<{
  fs?: DeviceCheckFs;
  isAppLockEnabled: boolean;
  isKeyringAvailable: boolean;
  userDataPath: string;
  displayServer: DisplayServer;
  sandbox: Readonly<{ disabled: boolean; pid: number }>;
}>): ReadonlyArray<DeviceCheckResult> {
  const mounts = parseMountInfo(fs.readFile('/proc/self/mountinfo') ?? '');
  const swaps = getSwapEncryption(fs, mounts);
  return [
    isAppLockEnabled
      ? { id: 'appLock', status: 'ok', reason: 'on' }
      : { id: 'appLock', status: 'warning', reason: 'off' },
    isKeyringAvailable
      ? { id: 'keyring', status: 'ok', reason: 'available' }
      : { id: 'keyring', status: 'warning', reason: 'missing' },
    checkDisk(fs, mounts, userDataPath),
    checkSwap(swaps),
    checkHibernation(fs, swaps),
    checkCoreDumps(fs),
    checkDisplayServer(displayServer),
    checkSandbox(fs, sandbox),
  ];
}

function getDisplayServer(): DisplayServer {
  const switchValue = (name: string) =>
    app.commandLine.getSwitchValue(name) || undefined;
  return {
    sessionType: process.env.XDG_SESSION_TYPE,
    waylandDisplay: Boolean(process.env.WAYLAND_DISPLAY),
    ozonePlatform:
      switchValue('ozone-platform') ??
      switchValue('ozone-platform-hint') ??
      process.env.ELECTRON_OZONE_PLATFORM_HINT,
  };
}

function getSandbox() {
  return {
    disabled: app.commandLine.hasSwitch('no-sandbox'),
    pid: process.pid,
  };
}

export function installDeviceCheckHandler(
  deps: Readonly<{
    getMainWindow: () => BrowserWindow | undefined;
    isAppLockEnabled: () => boolean;
    isKeyringAvailable: () => boolean;
    userDataPath: string;
  }>
): void {
  ipc.handle('device-check:run', (event): DeviceCheckReport => {
    if (event.sender !== deps.getMainWindow()?.webContents) {
      log.warn('device-check:run: ignoring request from unexpected sender');
      return { supported: false };
    }
    if (process.platform !== 'linux') {
      return { supported: false };
    }
    return {
      supported: true,
      results: runDeviceCheck({
        isAppLockEnabled: deps.isAppLockEnabled(),
        isKeyringAvailable: deps.isKeyringAvailable(),
        userDataPath: deps.userDataPath,
        displayServer: getDisplayServer(),
        sandbox: getSandbox(),
      }),
    };
  });
}
