// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { useSelector } from 'react-redux';

import { AppLockPage } from '../../components/AppLockPage.dom.tsx';
import type { AppLockResult, AppLockStatus } from '../../types/AppLock.std.ts';
import { appLockClient } from '../../util/appLockClient.preload.ts';
import { drop } from '../../util/drop.std.ts';
import { getIntl } from '../selectors/user.std.ts';

export function SmartAppLockPage(): JSX.Element | null {
  const i18n = useSelector(getIntl);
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
      onSetDuress={(current, duress) =>
        withRefresh(appLockClient.setDuress(current, duress))
      }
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
