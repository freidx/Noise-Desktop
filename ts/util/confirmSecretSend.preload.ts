// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { itemStorage } from '../textsecure/Storage.preload.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import { detectSecrets } from './detectSecrets.std.ts';
import type { SecretKind } from './detectSecrets.std.ts';
import { showConfirmationDialog } from './showConfirmationDialog.dom.tsx';
import { isMe } from './whatTypeOfConversation.dom.ts';

const SECRET_KIND_STRINGS = {
  'private-key': 'icu:SecretWarning__kind--private-key',
  'access-token': 'icu:SecretWarning__kind--access-token',
  'recovery-phrase': 'icu:SecretWarning__kind--recovery-phrase',
  'card-number': 'icu:SecretWarning__kind--card-number',
  password: 'icu:SecretWarning__kind--password',
  'secret-link': 'icu:SecretWarning__kind--secret-link',
  'email-address': 'icu:SecretWarning__kind--email-address',
  'phone-number': 'icu:SecretWarning__kind--phone-number',
} as const satisfies Record<SecretKind, string>;

/**
 * Asks before sending text that looks like it contains a secret. Resolves to
 * false if the user cancels. Text only going to Note to Self isn't checked;
 * pass no conversations for stories, which always are.
 */
export async function confirmSecretSend(
  text: string | null | undefined,
  conversationIds: ReadonlyArray<string>
): Promise<boolean> {
  if (
    !text ||
    !itemStorage.get(
      'noise-secret-warning',
      STORAGE_KEY_DEFAULTS['noise-secret-warning']
    )
  ) {
    return true;
  }
  const onlyToSelf =
    conversationIds.length > 0 &&
    conversationIds.every(id => {
      const conversation = window.ConversationController.get(id);
      return conversation != null && isMe(conversation.attributes);
    });
  if (onlyToSelf) {
    return true;
  }

  const kinds = detectSecrets(text, {
    includeContactInfo: itemStorage.get(
      'noise-secret-warning-contact-info',
      STORAGE_KEY_DEFAULTS['noise-secret-warning-contact-info']
    ),
    regionCode: itemStorage.get('regionCode'),
  });
  if (kinds.length === 0) {
    return true;
  }

  const { i18n } = window.SignalContext;
  const list = new Intl.ListFormat(i18n.getLocale(), {
    type: 'conjunction',
  }).format(kinds.map(kind => i18n(SECRET_KIND_STRINGS[kind])));

  return new Promise(resolve => {
    showConfirmationDialog({
      title: i18n('icu:SecretWarning__title'),
      description: i18n('icu:SecretWarning__description', { kinds: list }),
      okText: i18n('icu:SecretWarning__send'),
      confirmStyle: 'strong-destructive',
      reject: () => resolve(false),
      resolve: () => resolve(true),
    });
  });
}
