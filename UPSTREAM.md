# Updating to a new Signal release

Noise is a stack of commits on top of a Signal Desktop release tag. Moving to a
new release means rebasing that stack onto the new tag. Most of it is
mechanical; this page is for the parts that aren't.

## Steps

1. Start the rebase (this tags the current `main` as `noise-<old version>`
   first, so the old version stays reachable):

   ```sh
   scripts/upstream/update.sh start 8.39.1
   ```

   Commits are GPG-signed as they're rewritten, so have your key ready.

2. When Git stops on a conflict, resolve it (see below), `git add` the files and
   run `git rebase --continue`. After each commit the script fixes imports that
   point at files upstream renamed, so you only have to handle real conflicts.

3. When the rebase is done:

   ```sh
   scripts/upstream/update.sh check
   ```

   This installs dependencies (libsignal and RingRTC updates can be tens of
   MB), regenerates sources and runs the type check, lint and node tests.
   Fix what fails in a new commit on top.

4. Look over what upstream changed in networking (see below), try the app, then
   push:

   ```sh
   git push --force-with-lease origin main
   git push origin noise-<old version>
   ```

`git rerere` is turned on, so Git remembers how you resolved each conflict and
replays it if the same one comes up again.

## Conflicts that come up every time

- **Translations (`_locales/*/messages.json`)**, in "Rebrand as Noise": take
  upstream's files with `git checkout --ours -- _locales` (during a rebase,
  "ours" is upstream), then run `python3 scripts/brand/rebrand_locales.py`.
  Search the new English strings for "Signal" and add keys that name the app
  to the lists in that script.
  The Rebrand commit also adds `icu:unofficialForkNotice` to the English file
  by hand, and the checkout drops it, so add it back after the script runs
  (copy it from the previous `noise-<version>` tag).
- **`package.json`**: keep Noise's name, `desktopName`, repository, author and
  app ID, and take upstream's version and everything else.
- **`.github/`**, in "Remove Signal's GitHub workflows and templates": delete
  everything except `FUNDING.yml`, including new files, and any `.github/`
  paths that come back in `package.json`, `knip.js`, `.oxlintrc.json` or
  `tsconfig.json`.
- **Import lists**: usually upstream renamed a module we also import from. Keep
  our extra imports and point them at the new file names.
- **Components upstream rewrote** (e.g. the composer, the conversation header):
  take upstream's version and re-apply our change on top, rather than keeping
  our old copy of the code.

## File suffixes

Every file in `ts/` ends in `.std`, `.dom`, `.node`, `.preload`, `.sandbox` or
`.main`, and the `enforce-file-suffix` lint rule checks the suffix against what
the file imports. Upstream tightens this from time to time and renames its own
files. Our files then get renamed in a commit on top. IPC clients that still
use `ipcRenderer` directly are marked with an `oxlint-disable` comment, like
upstream's own unfinished ones.

## Lint failures that are expected

These already fail on purpose and aren't caused by an update:

- `oxlint` on `examples/plugins/*.js`: plugin examples, not app code.
- `lint-license-comments` on files with a `freidx` copyright line.
- `lint-prettier` on `PLUGINS.md`, `tsconfig.json` and local notes.
- `lint-knip`: the unlock window files and `@octokit/openapi-types`.

## Networking and strict mode

Strict mode blocks the network paths that existed when it was reviewed. After an
update, look through upstream's diff for new ways of connecting: `fetch`, new
sockets or websockets, DNS lookups, new IPC handlers in main that make
requests, and libsignal or RingRTC version bumps. Then run the app with strict
mode on and check that nothing connects outside the proxy. The invariants are
listed in the security notes; keep them.
