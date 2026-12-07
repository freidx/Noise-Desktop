#!/usr/bin/env bash
# Copyright 2026 freidx
# SPDX-License-Identifier: AGPL-3.0-only
#
# Build Noise for Linux.
#
# Usage: scripts/linux/build.sh [options]
#
#   --target LIST    Comma-separated electron-builder targets: dir, deb,
#                    appimage (default: dir, which install.sh uses)
#   --arch ARCH      x64 or arm64 (default: this machine)
#   --quick          Reuse an existing sticker creator build (faster rebuilds)
#   -h, --help       Show this help
#
# Output goes to release/. Then run scripts/linux/install.sh.

set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT"

usage() {
  sed -n '/^# Usage:/,/^# Output/p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
  echo "error: $*" >&2
  exit 1
}

case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) ARCH='' ;;
esac
TARGETS=dir
QUICK=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGETS=${2:?--target needs a value}; shift 2 ;;
    --arch) ARCH=${2:?--arch needs a value}; shift 2 ;;
    --quick) QUICK=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown option $1 (see --help)" ;;
  esac
done

[[ $ARCH == x64 || $ARCH == arm64 ]] || die "unsupported architecture '${ARCH:-$(uname -m)}'; pass --arch x64 or --arch arm64"

# electron-builder target names are case sensitive
BUILDER_TARGETS=()
IFS=',' read -ra requested <<<"$TARGETS"
for target in "${requested[@]}"; do
  case "${target,,}" in
    dir) BUILDER_TARGETS+=(dir) ;;
    deb) BUILDER_TARGETS+=(deb) ;;
    appimage) BUILDER_TARGETS+=(AppImage) ;;
    *) die "unknown target '$target'; use dir, deb or appimage" ;;
  esac
done

command -v node >/dev/null || die "node is not installed"
command -v git >/dev/null || die "git is not installed"

# Upstream pins an exact Node version. Newer versions generally work, so only
# warn, but use the pinned one (e.g. via fnm, nvm or mise) if the build fails.
NODE_WANTED=$(cat .nvmrc)
NODE_CURRENT=$(node -p 'process.versions.node')
if [[ $NODE_CURRENT != "$NODE_WANTED" ]]; then
  echo "warning: Node $NODE_CURRENT is in use but this project expects $NODE_WANTED" >&2
fi

# Use the pnpm version the project pins, installing it into a cache if needed
PNPM_WANTED=$(node -p 'require("./package.json").devEngines.packageManager.version')
if command -v pnpm >/dev/null && [[ $(pnpm --version) == "$PNPM_WANTED" ]]; then
  PNPM=pnpm
else
  PNPM_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/noise-build/pnpm-$PNPM_WANTED"
  if [[ ! -x $PNPM_DIR/node_modules/.bin/pnpm ]]; then
    echo "==> Installing pnpm $PNPM_WANTED into $PNPM_DIR"
    mkdir -p "$PNPM_DIR"
    # Run from the cache dir so npm doesn't apply this project's devEngines check
    (cd "$PNPM_DIR" && npm install --no-save --no-audit --no-fund --prefix . "pnpm@$PNPM_WANTED" >/dev/null)
  fi
  # Package lifecycle scripts call pnpm by name, so it has to be on PATH
  export PATH="$PNPM_DIR/node_modules/.bin:$PATH"
  PNPM=pnpm
fi

# Don't fail on the exact Node version pin (see warning above)
export npm_config_engine_strict=false

# Always run this: it's quick when nothing changed, and pnpm refuses to run
# scripts while node_modules is out of date
echo "==> Installing dependencies"
"$PNPM" install --frozen-lockfile

if [[ $QUICK == 1 && -d sticker-creator/dist ]]; then
  echo "==> Reusing existing sticker creator build"
else
  echo "==> Building sticker creator"
  (cd sticker-creator && "$PNPM" install --frozen-lockfile && "$PNPM" run build)
fi

echo "==> Generating sources"
"$PNPM" run generate
"$PNPM" run build:policy-files

echo "==> Bundling"
"$PNPM" run build:rolldown:prod

echo "==> Packaging (${BUILDER_TARGETS[*]}, $ARCH)"
"$PNPM" run build:release --publish=never --linux "${BUILDER_TARGETS[@]}" "--$ARCH"

echo
echo "Build finished. Output is in $ROOT/release:"
find release -maxdepth 1 -mindepth 1 \( -name '*-unpacked' -o -name '*.deb' -o -name '*.AppImage' \) -printf '  %f\n'
if [[ " ${BUILDER_TARGETS[*]} " == *" dir "* ]]; then
  echo
  echo "Install it with: scripts/linux/install.sh   (or --user for your account only)"
fi
