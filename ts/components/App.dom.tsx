// Copyright 2021 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, type JSX } from 'react';

import { AppViewType } from '../types/app.std.ts';
import { missingCaseError } from '../util/missingCaseError.std.ts';
import { usePageVisibility } from '../hooks/usePageVisibility.dom.ts';
import { TitlebarDragArea } from './TitlebarDragArea.dom.tsx';
import { ThemeType } from '../types/Util.std.ts';
import { installLinkConfirmation } from '../util/linkConfirmation.dom.tsx';
import { MINUTE } from '../util/durations/index.std.ts';

import type { ViewStoryActionCreatorType } from '../state/ducks/stories.preload.ts';
import type { AppStateType } from '../state/ducks/app.preload.ts';

type PropsType = {
  state: AppStateType;
  renderCallManager: () => JSX.Element;
  renderEntryPoint: () => JSX.Element;
  renderGlobalModalContainer: () => JSX.Element;
  hasSelectedStoryData: boolean;
  renderStandaloneRegistration: () => JSX.Element;
  renderStoryViewer: (closeView: () => unknown) => JSX.Element;
  renderInstallScreen: () => JSX.Element;
  renderLightbox: () => JSX.Element | null;
  theme: ThemeType;
  isMaximized: boolean;
  isFullScreen: boolean;
  hidePhoneNumbers: boolean;
  blurMedia: boolean;
  privacyScreen: boolean;
  privacyScreenIdleMinutes: number;
  isInCall: boolean;
  confirmLinks: boolean;
  osClassName: string;

  scrollToMessage: (conversationId: string, messageId: string) => unknown;
  viewStory: ViewStoryActionCreatorType;
  renderInbox: () => JSX.Element;
};

export function App({
  state,
  hasSelectedStoryData,
  isFullScreen,
  isMaximized,
  hidePhoneNumbers,
  blurMedia,
  privacyScreen,
  privacyScreenIdleMinutes,
  isInCall,
  confirmLinks,
  osClassName,
  renderCallManager,
  renderEntryPoint,
  renderGlobalModalContainer,
  renderInbox,
  renderInstallScreen,
  renderLightbox,
  renderStandaloneRegistration,
  renderStoryViewer,
  theme,
  viewStory,
}: PropsType): JSX.Element {
  let contents;

  if (state.appView === AppViewType.Installer) {
    contents = renderInstallScreen();
  } else if (state.appView === AppViewType.EntryPoint) {
    contents = renderEntryPoint();
  } else if (state.appView === AppViewType.Standalone) {
    contents = renderStandaloneRegistration();
  } else if (state.appView === AppViewType.Inbox) {
    contents = renderInbox();
  } else if (state.appView === AppViewType.Blank) {
    // See `background.html`
    contents = (
      <div className="app-loading-screen app-loading-screen--before-app-load">
        <TitlebarDragArea />

        <div className="module-splash-screen__logo module-splash-screen__logo--128" />
        <div className="dot-container">
          <span className="dot" />
          <span className="dot" />
          <span className="dot" />
        </div>
        <div className="message-placeholder" />
      </div>
    );
  } else {
    throw missingCaseError(state.appView);
  }

  // This are here so that themes are properly applied to anything that is
  // created in a portal and exists outside of the <App /> container.
  useEffect(() => {
    // oxlint-disable-next-line signal-desktop/enforce-class-name-has-styles
    document.body.classList.remove('light-theme');
    document.body.classList.remove('dark-theme');

    if (theme === ThemeType.dark) {
      document.body.classList.add('dark-theme');
    }
    if (theme === ThemeType.light) {
      // oxlint-disable-next-line signal-desktop/enforce-class-name-has-styles
      document.body.classList.add('light-theme');
    }
  }, [theme]);

  useEffect(() => {
    document.body.classList.add(osClassName);
  }, [osClassName]);

  useEffect(() => {
    document.body.classList.toggle('full-screen', isFullScreen);
    // oxlint-disable-next-line signal-desktop/enforce-class-name-has-styles
    document.body.classList.toggle('maximized', isMaximized);
  }, [isFullScreen, isMaximized]);

  // Noise: on the body so modals and other portals are covered too
  useEffect(() => {
    document.body.classList.toggle(
      'noise-hide-phone-numbers',
      hidePhoneNumbers
    );
  }, [hidePhoneNumbers]);

  useEffect(() => {
    document.body.classList.toggle('noise-blur-media', blurMedia);
  }, [blurMedia]);

  useEffect(() => {
    if (!privacyScreen) {
      return;
    }
    // Also blur after a while without mouse or keyboard input, like the app
    // lock's auto-lock this never happens during a call
    const idleMs = isInCall ? 0 : privacyScreenIdleMinutes * MINUTE;
    let isIdle = false;
    let lastActivity = Date.now();
    let idleTimer: ReturnType<typeof setTimeout> | undefined;

    const update = () =>
      document.body.classList.toggle(
        'noise-privacy-screen--blurred',
        isIdle || !document.hasFocus()
      );
    const checkIdle = () => {
      const remaining = lastActivity + idleMs - Date.now();
      if (remaining > 0) {
        idleTimer = setTimeout(checkIdle, remaining);
        return;
      }
      idleTimer = undefined;
      isIdle = true;
      update();
    };
    const onActivity = () => {
      lastActivity = Date.now();
      if (isIdle) {
        isIdle = false;
        update();
      }
      if (idleMs > 0 && idleTimer === undefined) {
        idleTimer = setTimeout(checkIdle, idleMs);
      }
    };

    const activityEvents = [
      'mousemove',
      'mousedown',
      'keydown',
      'wheel',
      'touchstart',
    ] as const;
    update();
    onActivity();
    window.addEventListener('blur', update);
    window.addEventListener('focus', update);
    for (const event of activityEvents) {
      window.addEventListener(event, onActivity, {
        capture: true,
        passive: true,
      });
    }
    return () => {
      clearTimeout(idleTimer);
      window.removeEventListener('blur', update);
      window.removeEventListener('focus', update);
      for (const event of activityEvents) {
        window.removeEventListener(event, onActivity, { capture: true });
      }
      document.body.classList.remove('noise-privacy-screen--blurred');
    };
  }, [privacyScreen, privacyScreenIdleMinutes, isInCall]);

  useEffect(
    () => (confirmLinks ? installLinkConfirmation() : undefined),
    [confirmLinks]
  );

  const isPageVisible = usePageVisibility();
  useEffect(() => {
    document.body.classList.toggle('page-is-visible', isPageVisible);
  }, [isPageVisible]);

  return (
    <div className="App">
      {contents}
      {renderGlobalModalContainer()}
      {renderCallManager()}
      {renderLightbox()}
      {hasSelectedStoryData &&
        renderStoryViewer(() => viewStory({ closeViewer: true }))}
    </div>
  );
}
