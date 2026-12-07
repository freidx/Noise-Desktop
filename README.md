<!-- Copyright 2014 Signal Messenger, LLC -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->

# Noise

Noise is an unofficial desktop messaging client that links with the Signal app on Android or iOS. It adds a custom CSS editor (Settings → Appearance → Custom CSS) so you can restyle the app.

Noise is a fork of [Signal Desktop](https://github.com/signalapp/Signal-Desktop) and is built from Signal's open source code under the GNU AGPLv3. It is not affiliated with, maintained by or endorsed by Signal Messenger, LLC or the Signal Technology Foundation. "Signal" and the Signal logo are trademarks of the Signal Technology Foundation.

Please report problems with Noise in this repository's [issues](https://github.com/freidx/Signal-Desktop-CCSS/issues), not to Signal support.

## Building and installing on Linux

You need Node.js (the version in `.nvmrc` is the tested one), npm and git. The build script fetches the right pnpm version itself.

```sh
scripts/linux/build.sh                 # build into release/linux-unpacked
scripts/linux/install.sh               # install to /opt/Noise (uses sudo)
scripts/linux/install.sh --user        # or install to ~/.local without sudo
scripts/linux/install.sh --uninstall   # remove it again (add --user if needed)
```

`build.sh --target deb` or `--target appimage` builds those packages instead. Your messages and settings are stored in `~/.config/Noise` and are kept when you reinstall or uninstall.

## Updating

Noise does not auto-update. Pull the latest changes and rerun the build and install scripts, or download a new version from the [releases page](https://github.com/freidx/Signal-Desktop-CCSS/releases).

## Rebranding after an upstream merge

New upstream strings and assets can reintroduce Signal branding. After merging, review new strings that name the app and add them to `scripts/brand/rebrand_locales.py`, then run:

```sh
python3 scripts/brand/rebrand_locales.py
python3 scripts/brand/generate_assets.py
node scripts/gen-nsis-script.mjs
```

## Cryptography Notice

This distribution includes cryptographic software. The country in which you currently reside may have restrictions on the import, possession, use, and/or re-export to another country, of encryption software.
BEFORE using any encryption software, please check your country's laws, regulations and policies concerning the import, possession, or use, and re-export of encryption software, to see if this is permitted.
See <http://www.wassenaar.org/> for more information.

The U.S. Government Department of Commerce, Bureau of Industry and Security (BIS), has classified this software as Export Commodity Control Number (ECCN) 5D002.C.1, which includes information security software using or performing cryptographic functions with asymmetric algorithms.
The form and manner of this distribution makes it eligible for export under the License Exception ENC Technology Software Unrestricted (TSU) exception (see the BIS Export Administration Regulations, Section 740.13) for both object code and source code.

## License

Copyright 2013-2024 Signal Messenger, LLC
Copyright 2026 freidx (Noise changes)

Licensed under the GNU AGPLv3: https://www.gnu.org/licenses/agpl-3.0.html
