#!/usr/bin/env bash
# Copyright 2026 freidx
# SPDX-License-Identifier: AGPL-3.0-only
#
# Install (or uninstall) a Noise build on Linux.
#
# Usage: scripts/linux/install.sh [options]
#
#   --user         Install for the current user only (~/.local), no sudo
#   --from DIR     Unpacked build to install (default: release/linux-unpacked
#                  or release/linux-arm64-unpacked from scripts/linux/build.sh)
#   --uninstall    Remove an installed copy (combine with --user if needed)
#   --password-store BACKEND
#                  Always launch with this keyring: gnome-libsecret, kwallet5,
#                  kwallet6 or basic. Usually not needed, since Noise reuses
#                  the keyring its data was created with by itself
#   -h, --help     Show this help
#
# A system install goes to /opt/Noise with launchers in /usr/local and asks
# for sudo when needed. A running Noise is quit first (or stopped, if it
# doesn't quit within about 25 seconds) and started again afterwards. An
# existing noise.desktop is left as is, so edits to it survive updates.
# Your messages and settings live in ~/.config/Noise and
# are never touched by this script.

set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)

APP_NAME=Noise
EXECUTABLE=noise-desktop
DESKTOP_FILE=noise.desktop
WM_CLASS=noise
ICON_SIZES=(16 24 32 48 64 128 256 512)

usage() {
  sed -n '/^# Usage:/,/^# are never/p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
  echo "error: $*" >&2
  exit 1
}

MODE=system
FROM=''
UNINSTALL=0
PASSWORD_STORE=''

while [[ $# -gt 0 ]]; do
  case "$1" in
    --user) MODE=user; shift ;;
    --from) FROM=${2:?--from needs a value}; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    --password-store) PASSWORD_STORE=${2:?--password-store needs a value}; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown option $1 (see --help)" ;;
  esac
done

if [[ $MODE == user ]]; then
  DATA_HOME=${XDG_DATA_HOME:-$HOME/.local/share}
  APP_DIR="$HOME/.local/opt/$APP_NAME"
  BIN_DIR="$HOME/.local/bin"
  SHARE_DIR="$DATA_HOME"
  SUDO=()
else
  APP_DIR="/opt/$APP_NAME"
  BIN_DIR=/usr/local/bin
  SHARE_DIR=/usr/local/share
  if [[ $EUID -eq 0 ]]; then
    SUDO=()
  else
    command -v sudo >/dev/null || die "sudo is required for a system install; use --user instead"
    SUDO=(sudo)
  fi
fi

APPLICATIONS_DIR="$SHARE_DIR/applications"
ICONS_DIR="$SHARE_DIR/icons/hicolor"
# polkit only reads actions from /usr/share, so user installs go without them
# and skip the system authentication prompt
POLKIT_DIR=/usr/share/polkit-1/actions

run() {
  "${SUDO[@]}" "$@"
}

refresh_caches() {
  if command -v update-desktop-database >/dev/null; then
    run update-desktop-database -q "$APPLICATIONS_DIR" || true
  fi
  if command -v gtk-update-icon-cache >/dev/null && [[ -f $ICONS_DIR/index.theme ]]; then
    run gtk-update-icon-cache -q -t "$ICONS_DIR" || true
  fi
}

# Signal's own package installs the same action ids; leave its files alone
is_our_policy() {
  [[ -f $1 ]] && grep -q '<vendor>Noise</vendor>' "$1"
}

uninstall() {
  echo "==> Removing $APP_NAME ($MODE install)"
  run rm -rf "$APP_DIR"
  run rm -f "$BIN_DIR/$EXECUTABLE" "$APPLICATIONS_DIR/$DESKTOP_FILE"
  for size in "${ICON_SIZES[@]}"; do
    run rm -f "$ICONS_DIR/${size}x${size}/apps/$EXECUTABLE.png"
  done
  if [[ $MODE == system ]]; then
    for policy in "$POLKIT_DIR"/org.signalapp.*.policy; do
      if is_our_policy "$policy"; then
        run rm -f "$policy"
      fi
    done
  fi
  refresh_caches
  echo "Removed. Your data in ${XDG_CONFIG_HOME:-$HOME/.config}/$APP_NAME was left in place."
}

if [[ $UNINSTALL == 1 ]]; then
  uninstall
  exit 0
fi

if [[ -z $FROM ]]; then
  for candidate in release/linux-unpacked release/linux-arm64-unpacked; do
    if [[ -x $ROOT/$candidate/$EXECUTABLE ]]; then
      FROM="$ROOT/$candidate"
      break
    fi
  done
  [[ -n $FROM ]] || die "no build found in $ROOT/release; run scripts/linux/build.sh first"
fi
FROM=$(cd "$FROM" && pwd)
[[ -x $FROM/$EXECUTABLE ]] || die "$FROM does not contain a $EXECUTABLE executable"

# Noise quits normally on SIGTERM. Only signal the main process: the GPU and
# renderer helpers exit with it, and killing them first looks like a crash.
# Only this user's copies are stopped; another user's are left alone.
all_pids() {
  pgrep -u "$(id -u)" -x "$EXECUTABLE" || true
}

main_pids() {
  local pid
  for pid in $(all_pids); do
    grep -qa -- '--type=' "/proc/$pid/cmdline" 2>/dev/null || echo "$pid"
  done
}

# Waits up to $2 seconds until $1 lists no processes
wait_for_exit() {
  local _
  for _ in $(seq $(($2 * 4))); do
    [[ -n $($1) ]] || return 0
    sleep 0.25
  done
  [[ -z $($1) ]]
}

WAS_RUNNING=0
if [[ -n $(all_pids) ]]; then
  mapfile -t pids < <(main_pids)
  if [[ ${#pids[@]} -gt 0 ]]; then
    echo "==> Quitting the running $APP_NAME"
    WAS_RUNNING=1
    kill -TERM "${pids[@]}" 2>/dev/null || true
    wait_for_exit main_pids 20 || true
  fi
  # Helpers normally exit with the main process, but can outlive one that
  # didn't shut down cleanly
  if ! wait_for_exit all_pids 2; then
    pkill -TERM -u "$(id -u)" -x "$EXECUTABLE" || true
  fi
  # Still there (stuck shutting down, or waiting on a dialog): stop it. The
  # database and an interrupted rekey both survive this.
  if ! wait_for_exit all_pids 3; then
    echo "==> $APP_NAME didn't quit in time, stopping it"
    pkill -KILL -u "$(id -u)" -x "$EXECUTABLE" || true
    wait_for_exit all_pids 5 || die "could not stop the running $APP_NAME"
  fi
fi

echo "==> Installing $APP_NAME to $APP_DIR ($MODE install)"
run mkdir -p "$(dirname "$APP_DIR")" "$BIN_DIR" "$APPLICATIONS_DIR"
# Replace the old copy wholesale so files removed upstream don't linger
run rm -rf "$APP_DIR.new"
run cp -a "$FROM" "$APP_DIR.new"
run rm -rf "$APP_DIR"
run mv "$APP_DIR.new" "$APP_DIR"

# Whether Chromium can sandbox with unprivileged user namespaces. Checked as
# the desktop user, since root can always create them. Root without sudo
# (su -, doas, pkexec) can't tell who that is, so it counts as "no" and keeps
# the setuid helper, which works either way.
userns_works() {
  local as_user=()
  if [[ $EUID -eq 0 ]]; then
    local user=${SUDO_USER:-${DOAS_USER:-}}
    if [[ -z $user && -n ${PKEXEC_UID:-} ]]; then
      user=$(id -nu "$PKEXEC_UID" 2>/dev/null) || user=
    fi
    if [[ -z $user || $user == root ]]; then
      return 1
    fi
    as_user=(setpriv --reuid="$user" --regid="$(id -g "$user")" --init-groups)
  fi
  "${as_user[@]}" unshare --user --map-root-user true 2>/dev/null
}

# Chromium's setuid sandbox helper only works when owned by root. Per-user
# installs rely on unprivileged user namespaces instead.
if [[ $MODE == system ]]; then
  # cp -a kept the building user's ownership; without this, any process
  # running as that user could modify the installed app
  run chown -R root:root "$APP_DIR"
  # Some build files are only owner/group readable (e.g. the native .node
  # modules), which breaks once root owns them
  run chmod -R u+rwX,go+rX,go-w "$APP_DIR"
  # A setuid root helper is attack surface, so only fall back to it where
  # user namespaces are unavailable (e.g. disabled by sysctl or AppArmor)
  if userns_works; then
    run chmod 0755 "$APP_DIR/chrome-sandbox"
  else
    run chmod 4755 "$APP_DIR/chrome-sandbox"
  fi
elif ! userns_works; then
  echo "warning: unprivileged user namespaces are disabled, so the sandbox may fail to start;" >&2
  echo "         use a system install instead" >&2
fi

case "$PASSWORD_STORE" in
  '' | gnome-libsecret | kwallet | kwallet5 | kwallet6 | basic) ;;
  *) die "unknown --password-store '$PASSWORD_STORE'" ;;
esac

LAUNCH_ARGS=''
if [[ -n $PASSWORD_STORE ]]; then
  LAUNCH_ARGS=" --password-store=$PASSWORD_STORE"
fi
# A wrapper rather than a symlink, used by the desktop entry too. It turns off
# core dumps, which would hold decrypted messages and the database key.
run rm -f "$BIN_DIR/$EXECUTABLE"
LAUNCHER_TMP=$(mktemp)
printf '#!/bin/sh\nulimit -c 0\nexec "%s"%s "$@"\n' "$APP_DIR/$EXECUTABLE" "$LAUNCH_ARGS" >"$LAUNCHER_TMP"
run install -m755 "$LAUNCHER_TMP" "$BIN_DIR/$EXECUTABLE"
rm -f "$LAUNCHER_TMP"

for size in "${ICON_SIZES[@]}"; do
  run install -Dm644 "$ROOT/build/icons/png/${size}x${size}.png" \
    "$ICONS_DIR/${size}x${size}/apps/$EXECUTABLE.png"
done

DESCRIPTION=$(node -p 'require(process.argv[1]).description' "$ROOT/package.json" 2>/dev/null ||
  echo 'Private messaging from your desktop')
DESKTOP_TMP=$(mktemp)
trap 'rm -f "$DESKTOP_TMP"' EXIT
cat >"$DESKTOP_TMP" <<EOF
[Desktop Entry]
Name=$APP_NAME
Comment=$DESCRIPTION
Exec="$BIN_DIR/$EXECUTABLE" %U
Terminal=false
Type=Application
Icon=$EXECUTABLE
StartupWMClass=$WM_CLASS
Categories=Network;InstantMessaging;Chat;
MimeType=x-scheme-handler/sgnl;x-scheme-handler/signalcaptcha;
EOF
# Keep an existing launcher so custom flags (e.g. --enable-dev-tools) survive
# updates; --uninstall first to get a fresh one
if [[ -e $APPLICATIONS_DIR/$DESKTOP_FILE ]]; then
  echo "==> Keeping existing $APPLICATIONS_DIR/$DESKTOP_FILE"
else
  run install -Dm644 "$DESKTOP_TMP" "$APPLICATIONS_DIR/$DESKTOP_FILE"
fi

# Lets Noise ask for your password before setting up local backups, linking
# a device, exporting or showing the recovery key
if [[ $MODE == system ]]; then
  for policy in "$APP_DIR"/resources/org.signalapp.*.policy; do
    [[ -f $policy ]] || continue
    target="$POLKIT_DIR/$(basename "$policy")"
    if [[ ! -e $target ]] || is_our_policy "$target"; then
      run install -Dm644 "$policy" "$target"
    fi
  done
fi

refresh_caches

echo
if [[ $WAS_RUNNING == 1 ]]; then
  echo "$APP_NAME is installed. Starting it again."
  setsid -f "$BIN_DIR/$EXECUTABLE" >/dev/null 2>&1 </dev/null
else
  echo "$APP_NAME is installed. Launch it from your app menu or run: $EXECUTABLE"
fi
if [[ $MODE == user && ":$PATH:" != *":$BIN_DIR:"* ]]; then
  echo "note: $BIN_DIR is not on your PATH, so use the app menu or the full path"
fi
