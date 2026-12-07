# Copyright 2026 freidx
# SPDX-License-Identifier: AGPL-3.0-only
"""Replace the Signal app name with Noise in locale strings.

Only strings where "Signal" names this desktop app are changed. Strings that
refer to the Signal network, accounts, PINs, groups, donations or the official
Signal chat are left alone, since those describe the service Noise connects to.

Safe to re-run after merging upstream; review new upstream strings and add any
that name the app to the lists below.

Run from the repo root: python3 scripts/brand/rebrand_locales.py
"""

import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
LOCALES = os.path.join(ROOT, '_locales')

NAME = 'Noise'

# Every mention of Signal in these strings refers to this app
APP_KEYS = [
    'appMenuQuit',
    'aboutSignalDesktop',
    'signalDesktop',
    'welcomeToSignal',
    'cantOpenSignalError',
    'cantOpenSignalError__detail',
    'databaseError__deleteDataConfirmation__detail',
    'databaseError__startOldVersion',
    'audioPermissionNeeded',
    'audioCallingPermissionNeeded',
    'videoCallingPermissionNeeded',
    'cameraPermissionNeeded',
    'cannotUpdateDetail-v2',
    'cannotUpdateRequireManualDetail-v2',
    'readOnlyVolume',
    'Install__qr-failed-load__error--network',
    'installTooOld',
    'Preferences__PrivacyPage__KeyTransparency__Description',
    'calling__presenting--reconnecting--notification-body',
    'calling__presenting--info',
    'calling__presenting--info--unknown',
    'calling__presenting--macos-permission-description',
    'calling__presenting--permission-instruction-step3',
    'spellCheckWillBeEnabled',
    'spellCheckWillBeDisabled',
    'deleteOldIndexedDBData',
    'expiredWarning',
    'messageLoop',
    'unlinkedWarning',
    'autoUpdateNewVersionMessage',
    'downloadFullNewVersionMessage',
    'autoUpdateRestartButtonLabel',
    'Message--unsupported-message-ask-to-resend',
    'Message--from-me-unsupported-message-ask-to-resend',
    'Message--update-signal',
    'minimizeToTrayNotification--title',
    'minimizeToTrayNotification--body',
    'GroupV2--join--unknown-link-version',
    'ConfirmationDialog__Title--in-call-close-requested',
    'Preferences--LinkedDevices--TransferringMessagesDialog--do-not-close',
    'PlaintextExport--Error--DiskPermssions--Detail',
    'Preferences__LanguageModal__Restart__Title',
    'Preferences__content-protection--description',
    'Preferences__content-protection__modal--body',
    'InstallScreenUpdateDialog--updating-signal',
    'InstallScreenUpdateDialog--update-required__body',
    'InstallScreenUpdateDialog--auto-update__body',
    'InstallScreenUpdateDialog--downloaded__body',
    'InstallScreenUpdateDialog--cannot-update__body',
    'EntryPoint--signal-logo',
    'StandaloneRegistration--signal-logo',
    'StandaloneRegistration--UpdateRequired--description',
    'NSIS__retry-dialog--first-line',
    'NSIS__semver-downgrade',
    'MediaPermissionsModal__step-2',
    'MediaPermissionsModal__step-2--windows--microphone',
    'MediaPermissionsModal__step-2--windows--camera',
    'UnsupportedOSWarningDialog__body',
    'UnsupportedOSErrorDialog__body',
    'UnsupportedOSErrorToast',
    'DeleteDataAndRelinkConfirmationDialog__body',
    'WhatsNew__bugfixes',
    'WhatsNew__bugfixes--1',
    'WhatsNew__bugfixes--6',
    'WhatsNew__8.34--0',
]

# These also mention the Signal account or network, so only "Signal Desktop"
# is replaced
DESKTOP_ONLY_KEYS = [
    'Install__confirm-data-deletion__body',
    'deleteAllDataBody',
    'unregisteredWarning',
    'CompositionArea--sms-only__body',
]

# English strings where the app and the service are mixed in one sentence
EN_OVERRIDES = {
    'CrashReportDialog__body': (
        'Noise restarted after a crash. You can submit a crash report to help '
        'Signal investigate the issue.'
    ),
}

# How translations spell the brand; Latin "Signal" covers most locales
BRAND = (
    r'(?:Signal|سيجنال|سیگنال|Сигнал|சிக்னல்|ಸಿಗ್ನಲ್|सिग्नल|সিগন্যাল|'
    r'సిగ్నల్|സിഗ്നൽ|ਸਿਗਨਲ|シグナル)'
)

# Localised forms of "Desktop" that follow the brand in "Signal Desktop",
# allowing for grammatical suffixes such as "Signala za desktop"
DESKTOP_WORD = (
    r"(?=\w{0,4}[ \u00a0'-]?\w{0,4}[ \u00a0-]?(?:"
    r'Desktop|desktop|دسکتاپ|دسک‌تاپ|Десктоп|ডেস্কটপ|डेस्कटॉप|ડેસ્કટોપ|'
    r'டெஸ்க்டாப்|ಡೆಸ್ಕ್‌ಟಾಪ್|ഡെസ്ക്ടോപ്പ്|డెస్క్‌టాప్|ਡੈਸਕਟਾਪ|桌面版|電腦版|'
    r'데스크톱|데스크탑|เดสก์ท็อป|สำหรับเดสก์ท็อป|ڈیسک ٹاپ|سطح المكتب|'
    r'לשולחן העבודה|ئۈستەليۈزى|Masaüstü|per a Escriptori|για υπολογιστή|'
    r'ordenagailurako|työpöytä|për Desktop|компьютерлік))'
)

# Leave ICU arguments and markup tags untouched, e.g. {url} or <linkToSignal>
PROTECTED = re.compile(r'(\{[^{}]*\}|<[^<>]*>)')


def replace_outside_markup(text, pattern, repl):
    parts = PROTECTED.split(text)
    return ''.join(
        part if PROTECTED.fullmatch(part) else re.sub(pattern, repl, part)
        for part in parts
    )


def rebrand(text, locale, desktop_only):
    if locale == 'en':
        # English reads better as plain "Noise" than "Noise Desktop"
        text = replace_outside_markup(text, r'\bSignal Desktop\b', NAME)
        if desktop_only:
            return text
        return replace_outside_markup(text, r'\bSignal\b', NAME)

    # Other locales keep their own word for "Desktop" and any grammatical
    # suffixes, so only the brand itself is swapped
    if desktop_only:
        return replace_outside_markup(
            text, r'(?:(?<=Deasc )|(?<=Dheasc ))' + BRAND + '|' + BRAND + DESKTOP_WORD, NAME
        )
    return replace_outside_markup(text, BRAND, NAME)


def main():
    changed = 0
    for locale in sorted(os.listdir(LOCALES)):
        path = os.path.join(LOCALES, locale, 'messages.json')
        with open(path, encoding='utf-8') as f:
            raw = f.read()
        messages = json.loads(raw)

        for key, desktop_only in [(k, False) for k in APP_KEYS] + [
            (k, True) for k in DESKTOP_ONLY_KEYS
        ]:
            entry = messages.get(f'icu:{key}')
            if entry is None:
                continue
            new = rebrand(entry['messageformat'], locale, desktop_only)
            if new != entry['messageformat']:
                entry['messageformat'] = new
                changed += 1

        if locale == 'en':
            for key, text in EN_OVERRIDES.items():
                entry = messages.get(f'icu:{key}')
                if entry is not None and entry['messageformat'] != text:
                    entry['messageformat'] = text
                    changed += 1

        out = json.dumps(messages, ensure_ascii=False, indent=2) + '\n'
        if out != raw:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(out)
    print(f'Updated {changed} strings')


if __name__ == '__main__':
    main()
