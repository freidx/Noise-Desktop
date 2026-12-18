#!/usr/bin/env bash
# Copyright 2026 freidx
# SPDX-License-Identifier: AGPL-3.0-only
#
# Move Noise onto a new Signal Desktop release. See UPSTREAM.md.
#
# Usage: scripts/upstream/update.sh start VERSION | check
#
#   start VERSION   Tag the current main, fetch upstream's vVERSION and rebase
#                   Noise's commits onto it. After each commit, imports that
#                   point at files upstream renamed are fixed automatically.
#                   When the rebase stops on a conflict, resolve it and run
#                   `git rebase --continue` as usual.
#   check           After the rebase: install dependencies, regenerate sources
#                   and run the type check, lint and node tests.
#
# Nothing is pushed. Check the result, then push main and the new tag.

set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT"

usage() {
  sed -n '/^# Usage:/,/^# Nothing/p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
  echo "error: $*" >&2
  exit 1
}

# Kept outside the work tree, since the rebase checks out commits that
# predate this script
STATE=$(git rev-parse --git-path noise-upstream)

start() {
  local new=${1:?start needs a version, e.g. 8.39.0}
  new=${new#v}

  [[ $(git branch --show-current) == main ]] || die "switch to main first"
  [[ -z $(git status --porcelain --untracked-files=no) ]] || die "commit or stash your changes first"
  [[ ! -d $(git rev-parse --git-path rebase-merge) ]] || die "a rebase is already in progress"

  local old
  old=$(node -p 'require("./package.json").version')
  git rev-parse -q --verify "refs/tags/v$old" >/dev/null || git fetch --no-tags upstream "refs/tags/v$old:refs/tags/v$old"
  [[ $(git merge-base HEAD "v$old") == $(git rev-parse "v$old^{commit}") ]] || die "main isn't based on v$old"

  echo "==> Fetching v$new"
  git fetch --no-tags upstream "refs/tags/v$new:refs/tags/v$new"

  if ! git rev-parse -q --verify "refs/tags/noise-$old" >/dev/null; then
    echo "==> Tagging the current main as noise-$old"
    git tag "noise-$old" HEAD
  fi

  # Remember conflict resolutions, so the next update can replay them
  git config rerere.enabled true
  git config rerere.autoUpdate true

  mkdir -p "$STATE"
  git diff -M --name-status "v$old" "v$new" >"$STATE/renames.txt"
  cp scripts/upstream/fix_imports.py "$STATE/"
  cat >"$STATE/fix-commit.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
STATE=$(git rev-parse --git-path noise-upstream)
mapfile -t files < <(git diff-tree --no-commit-id --name-only -r HEAD)
changed=$(python3 -I "$STATE/fix_imports.py" "$STATE/renames.txt" "${files[@]}")
if [[ -n $changed ]]; then
  echo "fixed imports in: $changed"
  git add -- $changed
  GIT_COMMITTER_DATE="$(git log -1 --format=%aD)" git commit --amend --no-edit -q
fi
EOF
  chmod +x "$STATE/fix-commit.sh"

  echo "==> Rebasing $(git rev-list --count "v$old..HEAD") commits onto v$new"
  echo "    On a conflict: resolve it, then run git rebase --continue."
  echo "    When it's done, run: scripts/upstream/update.sh check"
  git rebase --committer-date-is-author-date --onto "v$new" "v$old" \
    --exec "$(printf '%q' "$(cd "$STATE" && pwd)/fix-commit.sh")"
}

check() {
  [[ ! -d $(git rev-parse --git-path rebase-merge) ]] || die "the rebase isn't finished yet"

  local leftovers
  leftovers=$(git ls-files .github | grep -v '^\.github/FUNDING\.yml$' || true)
  if [[ -n $leftovers ]]; then
    echo "warning: upstream brought back these .github files, delete them:" >&2
    echo "$leftovers" | sed 's/^/  /' >&2
  fi
  if git grep -q '\.github/' -- package.json knip.js .oxlintrc.json tsconfig.json; then
    echo "warning: references to .github/ are back in:" >&2
    git grep -n '\.github/' -- package.json knip.js .oxlintrc.json tsconfig.json | sed 's/^/  /' >&2
  fi

  # Same pnpm and Node handling as scripts/linux/build.sh
  local pnpm_wanted pnpm_dir
  pnpm_wanted=$(node -p 'require("./package.json").devEngines.packageManager.version')
  if ! command -v pnpm >/dev/null || [[ $(pnpm --version) != "$pnpm_wanted" ]]; then
    pnpm_dir="${XDG_CACHE_HOME:-$HOME/.cache}/noise-build/pnpm-$pnpm_wanted"
    if [[ ! -x $pnpm_dir/node_modules/.bin/pnpm ]]; then
      mkdir -p "$pnpm_dir"
      (cd "$pnpm_dir" && npm install --no-save --no-audit --no-fund --prefix . "pnpm@$pnpm_wanted" >/dev/null)
    fi
    export PATH="$pnpm_dir/node_modules/.bin:$PATH"
  fi
  export npm_config_engine_strict=false

  local failed=()
  echo "==> Installing dependencies"
  pnpm install --frozen-lockfile
  echo "==> Generating sources"
  pnpm run generate >/dev/null
  echo "==> Type check"
  pnpm run -s check:types || failed+=(check:types)
  echo "==> Lint"
  pnpm run -s oxlint || failed+=(oxlint)
  pnpm run -s lint-css || failed+=(lint-css)
  pnpm run -s lint-intl || failed+=(lint-intl)
  echo "==> Node tests"
  pnpm run -s test-node >/dev/null || failed+=(test-node)

  echo
  if [[ ${#failed[@]} -gt 0 ]]; then
    echo "Failed: ${failed[*]}"
    echo "Some of these may already fail on the old main (see UPSTREAM.md)."
    exit 1
  fi
  echo "All checks passed."
}

case "${1:-}" in
  start) shift; start "$@" ;;
  check) check ;;
  -h | --help | '') usage ;;
  *) die "unknown command $1 (see --help)" ;;
esac
