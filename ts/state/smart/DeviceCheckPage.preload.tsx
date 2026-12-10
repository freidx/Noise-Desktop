// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { useSelector } from 'react-redux';

import { DeviceCheckPage } from '../../components/DeviceCheckPage.dom.tsx';
import type { DeviceCheckReport } from '../../types/DeviceCheck.std.ts';
import { deviceCheckClient } from '../../util/deviceCheckClient.preload.ts';
import { drop } from '../../util/drop.std.ts';
import { getIntl } from '../selectors/user.std.ts';

export function SmartDeviceCheckPage(): JSX.Element {
  const i18n = useSelector(getIntl);
  const [report, setReport] = useState<DeviceCheckReport>();

  useEffect(() => {
    let canceled = false;
    const load = async () => {
      const value = await deviceCheckClient.run();
      if (!canceled) {
        setReport(value);
      }
    };
    drop(load());
    return () => {
      canceled = true;
    };
  }, []);

  const onRefresh = useCallback(() => {
    setReport(undefined);
    drop(
      (async () => {
        setReport(await deviceCheckClient.run());
      })()
    );
  }, []);

  return <DeviceCheckPage i18n={i18n} report={report} onRefresh={onRefresh} />;
}
