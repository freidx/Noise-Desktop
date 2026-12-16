// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { BrowserWindow } from 'electron';
import { dialog, ipcMain as ipc } from 'electron';

import { createLogger } from '../ts/logging/log.std.ts';
import { maybeParseUrl } from '../ts/util/url.std.ts';

const log = createLogger('externalLinkGate');

const APPROVAL_TTL = 5 * 1000;
const MAX_URL_LENGTH = 8 * 1024;
const MAX_APPROVALS = 50;

// Normalized URL → when the approval runs out
const approvals = new Map<string, number>();

function normalize(url: string): string | undefined {
  return maybeParseUrl(url)?.href;
}

/**
 * User plugins run in isolated worlds of the main window and can't reach
 * IPC, but they can still navigate (`location.href`, `window.open`, a
 * synthetic click). So main only opens a link from the main window without
 * asking when the app's own code approved it just before: after a real
 * click, or from its own link-opening code.
 */
export function installExternalLinkGate(
  getMainWindow: () => BrowserWindow | undefined
): void {
  ipc.on('noise:approve-external-url', (event, url: unknown) => {
    // sendSync: the reply makes sure main has it before the navigation
    // oxlint-disable-next-line no-param-reassign
    event.returnValue = null;
    if (event.sender !== getMainWindow()?.webContents) {
      log.warn('Ignoring approval from unexpected sender');
      return;
    }
    if (typeof url !== 'string' || url.length > MAX_URL_LENGTH) {
      return;
    }
    const normalized = normalize(url);
    if (!normalized) {
      return;
    }
    const now = Date.now();
    for (const [key, expiresAt] of approvals) {
      if (expiresAt < now) {
        approvals.delete(key);
      }
    }
    if (approvals.size >= MAX_APPROVALS) {
      return;
    }
    approvals.set(normalized, now + APPROVAL_TTL);
  });
}

function consumeApproval(url: string): boolean {
  const normalized = normalize(url);
  if (!normalized) {
    return false;
  }
  const expiresAt = approvals.get(normalized);
  approvals.delete(normalized);
  return expiresAt != null && expiresAt >= Date.now();
}

/**
 * Whether an http(s) link the main window tried to open may go to the
 * browser. Anything the app didn't approve is shown to the user first.
 */
export async function mayOpenFromMainWindow(
  window: BrowserWindow,
  url: string
): Promise<boolean> {
  if (consumeApproval(url)) {
    return true;
  }
  log.warn('Unapproved link from the main window, asking');
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: 'Open this link?',
    detail: `Noise can't vouch for this link: a plugin is turned on and could have changed it, or something opened it without your click. Check where it goes:\n\n${
      url.length > 2000 ? `${url.slice(0, 2000)}…` : url
    }`,
    buttons: ['Cancel', 'Open'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return response === 1;
}
