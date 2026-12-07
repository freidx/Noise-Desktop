// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { useSelector } from 'react-redux';

import { ProxyPage } from '../../components/ProxyPage.dom.tsx';
import type { ProxySettings } from '../../types/Proxy.std.ts';
import { proxyClient } from '../../util/proxyClient.preload.ts';
import { drop } from '../../util/drop.std.ts';
import { getIntl } from '../selectors/user.std.ts';

export function SmartProxyPage(): JSX.Element | null {
  const i18n = useSelector(getIntl);
  const [settings, setSettings] = useState<ProxySettings>();

  useEffect(() => {
    let canceled = false;
    const load = async () => {
      const value = await proxyClient.getSettings();
      if (!canceled) {
        setSettings(value);
      }
    };
    drop(load());
    return () => {
      canceled = true;
    };
  }, []);

  if (!settings) {
    return null;
  }

  return (
    <ProxyPage
      i18n={i18n}
      savedSettings={settings}
      onTest={proxyClient.test}
      onSave={proxyClient.save}
    />
  );
}
