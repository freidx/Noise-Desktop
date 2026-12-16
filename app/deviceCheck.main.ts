// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { app, ipcMain as ipc } from 'electron';
import type { BrowserWindow } from 'electron';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, join } from 'node:path';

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
// the browser's children or grandchildren: with the setuid helper, the
// browser's child is chrome-sandbox, which stays in our namespace and starts
// the real zygote in a new one.
export function checkSandbox(
  fs: DeviceCheckFs,
  { disabled, pid }: Readonly<{ disabled: boolean; pid: number }>
): DeviceCheckResult {
  const id = 'sandbox';
  if (disabled) {
    return { id, status: 'warning', reason: 'off' };
  }
  const own = getNamespaceDepth(fs, 'self');
  const parents = new Map(
    fs
      .readdir('/proc')
      .filter(entry => /^\d+$/.test(entry))
      .map(entry => [entry, getParentPid(fs, entry)] as const)
  );
  const isDescendant = (entry: string) => {
    const parent = parents.get(entry);
    return (
      parent === pid || (parent != null && parents.get(String(parent)) === pid)
    );
  };
  const zygotes = [...parents.keys()]
    .filter(
      child =>
        isDescendant(child) &&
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

// With Yama's scope 0, or without Yama, any program running as you can
// attach to Noise and read its memory, including the database key.
export function checkPtrace(fs: DeviceCheckFs): DeviceCheckResult {
  const id = 'ptrace';
  const scope = fs.readFile('/proc/sys/kernel/yama/ptrace_scope')?.trim();
  if (scope == null) {
    const lsms = fs
      .readFile('/sys/kernel/security/lsm')
      ?.split(',')
      .map(lsm => lsm.trim());
    return lsms != null && !lsms.includes('yama')
      ? { id, status: 'warning', reason: 'no-yama' }
      : { id, status: 'unknown', reason: 'unknown' };
  }
  switch (scope) {
    case '0':
      return { id, status: 'warning', reason: 'classic' };
    case '1':
      return { id, status: 'ok', reason: 'restricted' };
    case '2':
    case '3':
      return { id, status: 'ok', reason: 'admin-only' };
    default:
      return { id, status: 'unknown', reason: 'unknown' };
  }
}

export type UserSession = Readonly<{
  username: string;
  // XDG_CURRENT_DESKTOP
  desktop: string | undefined;
  configHome: string;
  dataHome: string;
  cacheHome: string;
}>;

type Ini = ReadonlyMap<string, ReadonlyMap<string, string>>;

// Good enough for KConfig, systemd-style and display manager files. KConfig
// flags like "[$e]" are dropped from keys, and quotes from values (TOML).
export function parseIni(text: string): Ini {
  const sections = new Map<string, Map<string, string>>();
  let current = new Map<string, string>();
  sections.set('', current);
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }
    if (line.startsWith('[')) {
      const name = line.slice(1, line.lastIndexOf(']'));
      current = sections.get(name) ?? new Map();
      sections.set(name, current);
      continue;
    }
    const separator = line.indexOf('=');
    if (separator > 0) {
      const key = line
        .slice(0, separator)
        .replace(/\[\$[a-z]+\]$/, '')
        .trim();
      const value = line
        .slice(separator + 1)
        .trim()
        .replace(/^"(.*)"$/, '$1');
      current.set(key, value);
    }
  }
  return sections;
}

/** The last value wins, like later files overriding earlier ones. */
function getIniValue(
  files: ReadonlyArray<Ini>,
  section: string,
  key: string
): string | undefined {
  let value: string | undefined;
  for (const file of files) {
    value = file.get(section)?.get(key) ?? value;
  }
  return value;
}

function parseBoolean(value: string | undefined): boolean | undefined {
  if (value == null) {
    return undefined;
  }
  const lower = value.toLowerCase();
  if (['true', 'yes', 'on', '1'].includes(lower)) {
    return true;
  }
  if (['false', 'no', 'off', '0'].includes(lower)) {
    return false;
  }
  return undefined;
}

function joinPath(dir: string, name: string): string {
  return dir.endsWith('/') ? `${dir}${name}` : `${dir}/${name}`;
}

function dirnameOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/')) || '/';
}

// readFile can't tell a missing file from one we may not read, so look for it
// in its folder: a missing file means the defaults apply.
type ReadResult = 'missing' | 'unreadable' | Ini;

function readIni(fs: DeviceCheckFs, path: string): ReadResult {
  const text = fs.readFile(path);
  if (text != null) {
    return parseIni(text);
  }
  const name = path.slice(path.lastIndexOf('/') + 1);
  return fs.readdir(dirnameOf(path)).includes(name) ? 'unreadable' : 'missing';
}

/** Files in the order they apply: drop-in folders sorted, then the main file. */
function readConfigFiles(
  fs: DeviceCheckFs,
  dropInDirs: ReadonlyArray<string>,
  files: ReadonlyArray<string>
): ReadonlyArray<ReadResult> {
  const paths = dropInDirs.flatMap(dir =>
    fs
      .readdir(dir)
      .filter(name => name.endsWith('.conf'))
      .sort()
      .map(name => joinPath(dir, name))
  );
  return [...paths, ...files].map(path => readIni(fs, path));
}

function isKde({ desktop }: UserSession): boolean {
  return desktop?.split(':').includes('KDE') ?? false;
}

function isGnome({ desktop }: UserSession): boolean {
  return desktop?.split(':').includes('GNOME') ?? false;
}

// Returns the users the display manager logs in without a password, or
// undefined when its settings couldn't be read
function getDisplayManagerAutoLogin(
  fs: DeviceCheckFs
): ReadonlyArray<string> | undefined {
  const service = fs.realpath('/etc/systemd/system/display-manager.service');
  const name = service
    ?.slice(service.lastIndexOf('/') + 1)
    .replace(/\.service$/, '');
  if (name == null) {
    // No display manager, e.g. logging in on a console. Without systemd
    // there's no such link to go by (sd_booted() checks for this folder).
    return fs.readdir('/run/systemd').includes('system') ? [] : undefined;
  }

  let results: ReadonlyArray<ReadResult>;
  let getUsers: (files: ReadonlyArray<Ini>) => ReadonlyArray<string>;
  switch (name) {
    case 'sddm':
      results = readConfigFiles(
        fs,
        ['/usr/lib/sddm/sddm.conf.d', '/etc/sddm.conf.d'],
        ['/etc/sddm.conf']
      );
      getUsers = files => [getIniValue(files, 'Autologin', 'User') ?? ''];
      break;
    case 'gdm':
    case 'gdm3':
      results = readConfigFiles(
        fs,
        [],
        [
          '/etc/gdm/custom.conf',
          '/etc/gdm3/custom.conf',
          '/etc/gdm3/daemon.conf',
        ]
      );
      getUsers = files =>
        (
          [
            ['AutomaticLoginEnable', 'AutomaticLogin'],
            ['TimedLoginEnable', 'TimedLogin'],
          ] as const
        ).map(([enable, user]) =>
          parseBoolean(getIniValue(files, 'daemon', enable))
            ? (getIniValue(files, 'daemon', user) ?? '')
            : ''
        );
      break;
    case 'lightdm':
      results = readConfigFiles(
        fs,
        ['/usr/share/lightdm/lightdm.conf.d', '/etc/lightdm/lightdm.conf.d'],
        ['/etc/lightdm/lightdm.conf']
      );
      getUsers = files =>
        ['SeatDefaults', 'Seat:*'].map(
          section => getIniValue(files, section, 'autologin-user') ?? ''
        );
      break;
    case 'greetd':
      results = readConfigFiles(fs, [], ['/etc/greetd/config.toml']);
      getUsers = files => [getIniValue(files, 'initial_session', 'user') ?? ''];
      break;
    default:
      return undefined;
  }

  if (results.includes('unreadable')) {
    return undefined;
  }
  const files = results.filter(result => typeof result !== 'string');
  // greetd and GDM always ship their file, so its absence is suspicious
  if (files.length === 0 && name !== 'sddm' && name !== 'lightdm') {
    return undefined;
  }
  return getUsers(files).filter(user => user !== '');
}

// systemd drop-ins like getty@tty1.service.d/autologin.conf
function getConsoleAutoLogin(fs: DeviceCheckFs): ReadonlyArray<string> {
  const base = '/etc/systemd/system';
  return fs
    .readdir(base)
    .filter(name => /^(serial-)?getty@.*\.service\.d$/.test(name))
    .flatMap(dir =>
      fs
        .readdir(joinPath(base, dir))
        .filter(name => name.endsWith('.conf'))
        .map(name => fs.readFile(`${base}/${dir}/${name}`) ?? '')
    )
    .flatMap(text =>
      [...text.matchAll(/(?:--autologin[= ]|\s-a\s+)(\S+)/g)].map(
        ([, user]) => user ?? ''
      )
    );
}

// Whoever turns the computer on gets your session, and with it usually an
// open keyring, so the app lock is all that's left
export function checkAutoLogin(
  fs: DeviceCheckFs,
  { username }: UserSession
): DeviceCheckResult {
  const id = 'autoLogin';
  const onConsole = getConsoleAutoLogin(fs);
  const graphical = getDisplayManagerAutoLogin(fs);
  if ([...onConsole, ...(graphical ?? [])].includes(username)) {
    return { id, status: 'warning', reason: 'on' };
  }
  return graphical == null
    ? { id, status: 'unknown', reason: 'unknown' }
    : { id, status: 'ok', reason: 'off' };
}

function readKdeConfig(
  fs: DeviceCheckFs,
  { configHome }: UserSession,
  name: string
): ReadonlyArray<Ini> | undefined {
  const results = [`/etc/xdg/${name}`, joinPath(configHome, name)].map(path =>
    readIni(fs, path)
  );
  return results.includes('unreadable')
    ? undefined
    : results.filter(result => typeof result !== 'string');
}

// GNOME keeps its settings in dconf's binary database, which would need
// running gsettings, so only KDE is checked
export function checkScreenLock(
  fs: DeviceCheckFs,
  session: UserSession
): DeviceCheckResult {
  const id = 'screenLock';
  const files = isKde(session)
    ? readKdeConfig(fs, session, 'kscreenlockerrc')
    : undefined;
  if (files == null) {
    return { id, status: 'unknown', reason: 'unknown' };
  }
  if (parseBoolean(getIniValue(files, 'Daemon', 'Autolock')) === false) {
    return { id, status: 'warning', reason: 'off' };
  }
  if (parseBoolean(getIniValue(files, 'Daemon', 'LockOnResume')) === false) {
    return { id, status: 'warning', reason: 'not-on-resume' };
  }
  return { id, status: 'ok', reason: 'on' };
}

// Klipper saves its history to disk unless told not to
export function checkClipboardHistory(
  fs: DeviceCheckFs,
  session: UserSession
): DeviceCheckResult {
  const id = 'clipboardHistory';
  const files = isKde(session)
    ? readKdeConfig(fs, session, 'klipperrc')
    : undefined;
  if (files == null) {
    return { id, status: 'unknown', reason: 'unknown' };
  }
  return parseBoolean(
    getIniValue(files, 'General', 'KeepClipboardContents')
  ) === false
    ? { id, status: 'ok', reason: 'not-saved' }
    : { id, status: 'warning', reason: 'klipper' };
}

// Baloo and Tracker (LocalSearch) read the text of saved files into an
// index that outlives the files
export function checkFileIndexing(
  fs: DeviceCheckFs,
  session: UserSession
): DeviceCheckResult {
  const id = 'fileIndexing';
  const hasTracker = fs
    .readdir(joinPath(session.cacheHome, 'tracker3'))
    .includes('files');
  if (hasTracker) {
    return { id, status: 'warning', reason: 'tracker' };
  }

  if (isKde(session)) {
    const files = readKdeConfig(fs, session, 'baloofilerc');
    if (files == null) {
      return { id, status: 'unknown', reason: 'unknown' };
    }
    if (
      parseBoolean(getIniValue(files, 'Basic Settings', 'Indexing-Enabled')) ===
      false
    ) {
      return { id, status: 'ok', reason: 'off' };
    }
    return parseBoolean(getIniValue(files, 'General', 'only basic indexing'))
      ? { id, status: 'ok', reason: 'names-only' }
      : { id, status: 'warning', reason: 'baloo' };
  }
  return isGnome(session)
    ? { id, status: 'ok', reason: 'off' }
    : { id, status: 'unknown', reason: 'unknown' };
}

// File managers cache thumbnails of the images they show, and keep them
// after the images are deleted
export function checkThumbnails(
  fs: DeviceCheckFs,
  { cacheHome }: UserSession
): DeviceCheckResult {
  const id = 'thumbnails';
  const base = joinPath(cacheHome, 'thumbnails');
  const hasAny = ['normal', 'large', 'x-large', 'xx-large'].some(
    size => fs.readdir(joinPath(base, size)).length > 0
  );
  return hasAny
    ? { id, status: 'warning', reason: 'cached' }
    : { id, status: 'ok', reason: 'none' };
}

// The desktop's list of recently opened and saved files, which keeps their
// names and paths
export function checkRecentFiles(
  fs: DeviceCheckFs,
  session: UserSession
): DeviceCheckResult {
  const id = 'recentFiles';
  const { dataHome } = session;
  const xbel = fs.readFile(joinPath(dataHome, 'recently-used.xbel'));
  const kdeRecent = fs.readdir(joinPath(dataHome, 'RecentDocuments'));
  if (xbel?.includes('<bookmark ') || kdeRecent.length > 0) {
    return { id, status: 'warning', reason: 'saved' };
  }
  if (isKde(session)) {
    // KDE's activity manager keeps its own list; 2 means "don't remember"
    const files = readKdeConfig(fs, session, 'kactivitymanagerd-pluginsrc');
    if (files == null) {
      return { id, status: 'unknown', reason: 'unknown' };
    }
    const remember = getIniValue(
      files,
      'Plugin-org.kde.ActivityManager.Resources.Scoring',
      'what-to-remember'
    );
    if (remember !== '2') {
      return { id, status: 'warning', reason: 'saved' };
    }
  }
  return { id, status: 'ok', reason: 'empty' };
}

export function runDeviceCheck({
  fs = nodeFs,
  isAppLockEnabled,
  isKeyringAvailable,
  userDataPath,
  displayServer,
  sandbox,
  session,
}: Readonly<{
  fs?: DeviceCheckFs;
  isAppLockEnabled: boolean;
  isKeyringAvailable: boolean;
  userDataPath: string;
  displayServer: DisplayServer;
  sandbox: Readonly<{ disabled: boolean; pid: number }>;
  session: UserSession;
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
    checkPtrace(fs),
    checkAutoLogin(fs, session),
    checkScreenLock(fs, session),
    checkClipboardHistory(fs, session),
    checkFileIndexing(fs, session),
    checkThumbnails(fs, session),
    checkRecentFiles(fs, session),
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

function getUserSession(): UserSession {
  const home = app.getPath('home');
  const xdg = (name: string, fallback: string) =>
    process.env[name]?.startsWith('/')
      ? process.env[name]
      : join(home, fallback);
  return {
    username: userInfo().username,
    desktop: process.env.XDG_CURRENT_DESKTOP,
    configHome: xdg('XDG_CONFIG_HOME', '.config'),
    dataHome: xdg('XDG_DATA_HOME', '.local/share'),
    cacheHome: xdg('XDG_CACHE_HOME', '.cache'),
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
        session: getUserSession(),
      }),
    };
  });
}
