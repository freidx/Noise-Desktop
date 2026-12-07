// Copyright 2021 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactElement } from 'react';
import { tw } from '../../axo/tw.dom.tsx';

export function InstallScreenSignalLogo(): ReactElement {
  return (
    <div
      className={tw(
        'absolute inset-s-8 top-[calc(35px+var(--title-bar-drag-area-height))]'
      )}
    >
      <img
        className={tw('dark:hidden')}
        src="images/signal-logo-with-text--light.svg"
        alt="Noise"
      />
      <img
        className={tw('hidden dark:block')}
        src="images/signal-logo-with-text--dark.svg"
        alt="Noise"
      />
    </div>
  );
}
