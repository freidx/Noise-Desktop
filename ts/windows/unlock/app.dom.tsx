// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createRoot } from 'react-dom/client';
import '../sandboxedInit.dom.ts';
import { UnlockScreen } from '../../components/UnlockScreen.dom.tsx';
import { strictAssert } from '../../util/assert.std.ts';
import { AppProvider } from '../AppProvider.dom.tsx';
import { setDocumentLocale } from '../../util/setDocumentLocale.dom.ts';

const { UnlockWindowProps } = window.Signal;
const { i18n } = window.SignalContext;

setDocumentLocale(document);

strictAssert(UnlockWindowProps, 'window values not provided');

const app = document.getElementById('app');
strictAssert(app != null, 'No #app');

createRoot(app).render(
  <AppProvider>
    <UnlockScreen
      i18n={i18n}
      mode={UnlockWindowProps.mode}
      onUnlock={UnlockWindowProps.unlock}
      onQuit={UnlockWindowProps.quit}
    />
  </AppProvider>
);
