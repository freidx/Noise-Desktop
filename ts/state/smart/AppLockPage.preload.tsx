// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { useSelector } from 'react-redux';

import { AppLockPage } from '../../components/AppLockPage.dom.tsx';
import { PreferencesSelectChatsDialog } from '../../components/preferences/PreferencesSelectChatsDialog.dom.tsx';
import type { AppLockResult, AppLockStatus } from '../../types/AppLock.std.ts';
import { appLockClient } from '../../util/appLockClient.preload.ts';
import { drop } from '../../util/drop.std.ts';
import { getIntl, getTheme } from '../selectors/user.std.ts';
import {
  getAllComposableConversations,
  getConversationSelector,
} from '../selectors/conversations.dom.ts';
import { getPreferredBadgeSelector } from '../selectors/badges.preload.ts';

export function SmartAppLockPage(): JSX.Element | null {
  const i18n = useSelector(getIntl);
  const theme = useSelector(getTheme);
  const conversations = useSelector(getAllComposableConversations);
  const conversationSelector = useSelector(getConversationSelector);
  const preferredBadgeSelector = useSelector(getPreferredBadgeSelector);
  const [status, setStatus] = useState<AppLockStatus>();

  const refresh = useCallback(async () => {
    setStatus(await appLockClient.getStatus());
  }, []);

  useEffect(() => {
    let canceled = false;
    const load = async () => {
      const value = await appLockClient.getStatus();
      if (!canceled) {
        setStatus(value);
      }
    };
    drop(load());
    return () => {
      canceled = true;
    };
  }, []);

  const withRefresh = useCallback(
    async (promise: Promise<AppLockResult>) => {
      const result = await promise;
      await refresh();
      return result;
    },
    [refresh]
  );

  return (
    <AppLockPage
      i18n={i18n}
      status={status}
      onEnable={secret => withRefresh(appLockClient.enable(secret))}
      onChange={(current, secret) =>
        withRefresh(appLockClient.change(current, secret))
      }
      onDisable={current => withRefresh(appLockClient.disable(current))}
      onSetDuress={(current, duress, chats) =>
        withRefresh(appLockClient.setDuress(current, duress, chats))
      }
      renderSelectChats={({ initialSelection, onClose }) => (
        <PreferencesSelectChatsDialog
          i18n={i18n}
          title={i18n('icu:AppLockPage__duress-chats--title')}
          conversations={conversations}
          conversationSelector={conversationSelector}
          preferredBadgeSelector={preferredBadgeSelector}
          theme={theme}
          initialSelection={{
            selectedRecipientIds: initialSelection,
            selectAllIndividualChats: false,
            selectAllGroupChats: false,
          }}
          onClose={selection => onClose(selection.selectedRecipientIds)}
          showChatTypes={false}
        />
      )}
      onSetWipeAfter={(current, attempts) =>
        withRefresh(appLockClient.setWipeAfter(current, attempts))
      }
      onSetWipeBackups={(current, enabled) =>
        withRefresh(appLockClient.setWipeBackups(current, enabled))
      }
      onSetRemotePhrase={(current, kind, phrase) =>
        withRefresh(appLockClient.setRemotePhrase(current, kind, phrase))
      }
      onSetOptions={options => withRefresh(appLockClient.setOptions(options))}
      onLockNow={() => drop(appLockClient.lockNow())}
    />
  );
}
