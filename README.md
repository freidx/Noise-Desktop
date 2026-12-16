<!-- Copyright 2014 Signal Messenger, LLC -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->

<div align="center">
  <img src="build/icons/png/256x256.png" width="128" height="128" alt="Noise logo">
  <h1>Noise</h1>
  <p>Noise is an unofficial desktop messaging client that links with the Signal app on Android or iOS. It adds privacy and customization features on top of Signal Desktop.</p>
</div>

## Features

- **App lock.** Protect the app with a password. The database key is wrapped with scrypt and AES-GCM, and the database is rekeyed when you turn the lock on. It can lock automatically after a set time of inactivity or when your screen locks (including on Linux via D-Bus), and you can set a duress password and wipe after a number of failed attempts, optionally deleting your local backups too. The duress password can either erase everything or delete chats you choose and then unlock as usual, without touching them on your phone. You can also set phrases that lock or erase Noise when you send them to Note to Self from your phone (erasing also unlinks this computer, so your phone's device list shows it worked); they wait until everything queued has arrived, so a phrase you delete before unlocking is ignored. Noise acts on them once it's running and unlocked.
- **Tor / SOCKS5 proxy.** Route all traffic through Tor or any SOCKS5 proxy. Strict mode (the default) blocks direct connections and the calls that would leak your IP address, and there's a connection test. With the lock off, the proxy password is stored in the OS keyring.
- **Per-chat privacy.** Override read receipts, typing indicators and link previews for individual chats. These settings stay on your device.
- **Hidden phone numbers.** Phone numbers show as dots until you hover over them, including chats that don't have a name. Notifications show the dots too. On by default.
- **Privacy screen, blurred media and link confirmation.** Optionally blur the window while it isn't focused or after a few minutes without input, blur images and videos until you hover over them, and confirm the full address before a link opens, with lookalike domains shown in their real form.
- **Random file names.** Optionally replace a file's name with a random ID before sending, keeping the extension, since names often include dates, places or device names.
- **Chat export.** Export a chat to HTML, JSON or plain text from the chat menu, with or without attachments and disappearing messages. With the app lock on, it asks for your password first.
- **Read progress.** Optionally replace read ticks with small profile pictures that slide down the chat as people read, with dots while they're typing. Works with the IRC layout too.
- **Warnings for runnable files.** Saving a received launcher, script or package (`.desktop`, `.AppImage`, `.sh`, `.deb`, …) asks first, since these can run programs. Programs, scripts and launchers without a telling extension are recognised by their contents. Signal already blocks executables like `.exe` and `.jar`.
- **Secret warning.** Asks before you send, edit or forward a message, reply to a story or post a text story with something that looks like a private key, access token, wallet recovery phrase, card number, password or login link. Optionally it warns about email addresses and phone numbers too. Note to Self isn't checked. On by default.
- **Redact images.** Cover parts of an image with a solid black box, oval or marker in the image editor before sending. There's deliberately no pixelate or blur, since those can sometimes be undone.
- **Device check.** On Linux, Settings → Device check looks at whether this computer could leak decrypted messages to disk: disk and swap encryption, hibernation, core dumps, the OS keyring, the app lock, X11, Chromium's sandbox, whether other programs can read Noise's memory (`ptrace_scope`), automatic login, automatic screen locking, and copies outside Noise like clipboard history, file search indexes, thumbnails and recent files. It only reads system settings and changes nothing.
- **Attachment metadata.** See the EXIF, XMP, PDF and other metadata an attachment carries before you send it, and whether it will be removed.
- **Link tracking stripping.** Removes parameters like `utm_source` and `fbclid` from links before they are sent, including in forwards, story replies and text stories. Links you open from messages are cleaned too, and redirect links from Google, Facebook, Instagram, YouTube and Outlook SafeLinks open at the address they point to.
- **Slash commands.** Type `/` in the message box for commands with completion: `/me` and `/spoiler`, text shortcuts (`/shrug`, `/tableflip`, …), encode/decode and fun text (`/b64`, `/morse`, `/sha256`, `/upside`, …) and chat actions (`/lock`, `/search`, `/mute`, `/timer`). A mistyped command asks before sending.
- **Plugins.** Load your own JavaScript plugins (see [PLUGINS.md](PLUGINS.md)), which can add their own commands. Each one runs isolated from Noise's code with no network or file access, and has to ask for permission to read messages, change what you send or read app data. Built-in plugins include an IRC-style layout.
- **Automatic local backups.** Signal's encrypted Desktop backups can run daily, weekly or every few days, and you choose how many to keep.
- **Colour themes.** Pick from several colour themes, each with a light and dark variant (including a pure black AMOLED one), on Settings → Appearance → Theme. Chats can get a soft gradient background with doodles in the theme's colours.
- **Custom CSS.** Restyle the app from Settings → Appearance → Custom CSS.
- **Chat tweaks.** The composer names the chat you're typing into, long messages get a Show all button next to Read more, and the disappearing message timer only appears in its second half. Optionally, new voice messages in the open chat play by themselves while you're using Noise, voice messages can skip long pauses and have their volume evened out (analyzed and processed on your device), and the call buttons can move into the chat menu so they're harder to press by accident.
- **Screencast exclusion on KDE.** Hides Noise windows from screen sharing and recordings on KDE Wayland. If something outside Noise turns that off, Noise turns it back on and warns you (both optional).
- **Linux build and install scripts.** See below.

## About this fork

Noise is a fork of [Signal Desktop](https://github.com/signalapp/Signal-Desktop) and is built from Signal's open source code under the GNU AGPLv3. It is not affiliated with, maintained by or endorsed by Signal Messenger, LLC or the Signal Technology Foundation. "Signal" and the Signal logo are trademarks of the Signal Technology Foundation.

Noise is a personal project. I'm not a security professional, I just prefer a few things done differently from vanilla Signal Desktop. The real work, the protocol, the servers and the apps, is done by Signal, so if you'd like to support someone, please [donate to Signal](https://signal.org/donate/).

Please report problems with Noise in this repository's [issues](https://github.com/freidx/Noise-Desktop/issues), not to Signal support.

Much of the Noise-specific code was made possible by [Claude](https://claude.ai). I put a lot of effort into auditing it, both by hand and with Claude's security review, but neither is perfect and there will be mistakes. If you find a bug or a security concern, please let me know as soon as possible, and use Noise with that in mind.

## Building and installing on Linux

You need Node.js (the version in `.nvmrc` is the tested one), npm and git. The build script fetches the right pnpm version itself.

```sh
scripts/linux/build.sh                 # build into release/linux-unpacked
scripts/linux/install.sh               # install to /opt/Noise (uses sudo)
scripts/linux/install.sh --user        # or install to ~/.local without sudo
scripts/linux/install.sh --uninstall   # remove it again (add --user if needed)
```

If Noise is running, the install script quits it first (stopping it if it doesn't quit within about 25 seconds) and starts it again afterwards. The launcher it installs turns off core dumps, which would otherwise hold decrypted messages.

`build.sh --target deb` or `--target appimage` builds those packages instead. It builds for the machine it runs on, x64 or arm64 (`--arch` picks the other one). Signal doesn't publish arm64 Linux builds, but all the native parts Noise needs ship for arm64. I haven't tested it on an arm64 machine yet. Your messages and settings are stored in `~/.config/Noise` and are kept when you reinstall or uninstall.

## Updating

Noise does not auto-update and there are no prebuilt releases, so build and install it yourself with the scripts above. If you have some free time, have a look through the changes and feel free to tweak or improve them.

## Moving to a new Signal release

Noise is a set of commits on top of a Signal Desktop release. [UPSTREAM.md](UPSTREAM.md) explains how to move them onto a new one with `scripts/upstream/update.sh` and which conflicts come up.

New upstream strings and assets can reintroduce Signal branding. After updating, review new strings that name the app and add them to `scripts/brand/rebrand_locales.py`, then run:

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
