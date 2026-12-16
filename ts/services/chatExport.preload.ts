// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
// TODO: Move these IPC calls into phase0-sandbox.sandbox.ts like upstream's
// oxlint-disable signal-desktop/enforce-file-suffix
import { ipcRenderer } from 'electron';

import { DataReader } from '../sql/Client.dom.ts';
import type { MessageAttributesType } from '../model-types.std.ts';
import type { AttachmentType } from '../types/Attachment.std.ts';
import { createLogger } from '../logging/log.std.ts';
import { applyRangesToText } from '../types/BodyRange.std.ts';
import { hydrateRanges } from '../util/BodyRange.node.ts';
import { findAndFormatContact } from '../util/findAndFormatContact.dom.ts';
import { getNotificationDataForMessage } from '../util/getNotificationDataForMessage.preload.ts';
import {
  isAttachmentRunnable,
  saveAttachment,
} from '../util/attachments.preload.ts';
import { getSuggestedFilename } from '../util/Attachment.std.ts';
import { isFileDangerous } from '../util/isFileDangerous.std.ts';
import { getAuthor } from '../messages/sources.dom.ts';
import { isOutgoing } from '../messages/helpers.std.ts';
import { isNormalBubble } from '../state/selectors/message.preload.ts';
import { strictAssert } from '../util/assert.std.ts';
import * as Errors from '../types/errors.std.ts';
import { ToastType } from '../types/Toast.std.ts';
import type { AppLockResult } from '../types/AppLock.std.ts';
import { appLockClient } from '../util/appLockClient.preload.ts';
import { promptOSAuth } from '../util/promptOSAuth.sandbox.ts';
import { hidePhoneNumberIfEnabled } from '../util/hidePhoneNumber.dom.ts';
import {
  getChatExportFileName,
  getSafeFolderName,
  renderChatExport,
} from '../util/chatExport.std.ts';
import type {
  ChatExportOptions,
  ExportedAttachment,
  ExportedMessage,
} from '../util/chatExport.std.ts';

const log = createLogger('chatExport');

const PAGE_SIZE = 500;
const ATTACHMENTS_FOLDER = 'attachments';

function getText(
  body: string | undefined,
  bodyRanges: MessageAttributesType['bodyRanges']
): string {
  if (!body) {
    return '';
  }
  // Mentions become names; spoilers stay readable, it's your own export
  return (
    applyRangesToText(
      {
        body,
        bodyRanges: hydrateRanges(bodyRanges, findAndFormatContact) ?? [],
      },
      { replaceMentions: true, replaceSpoilers: false }
    ).body ?? ''
  );
}

function getTitleForId(id: string | undefined): string | undefined {
  return id ? window.ConversationController.get(id)?.getTitle() : undefined;
}

async function exportAttachment(
  attachment: AttachmentType,
  attachmentsDir: string | undefined,
  timestamp: number
): Promise<ExportedAttachment> {
  const exported = {
    contentType: attachment.contentType,
    fileName: attachment.fileName,
    size: attachment.size,
  };
  if (
    !attachmentsDir ||
    attachment.path == null ||
    attachment.localKey == null
  ) {
    return exported;
  }
  try {
    // Files the normal save asks about (programs, launchers, scripts) are
    // only listed, so the export folder never holds one ready to run
    const suggestedName = getSuggestedFilename({ attachment, timestamp });
    if (
      isFileDangerous(suggestedName) ||
      (await isAttachmentRunnable(attachment, suggestedName))
    ) {
      return exported;
    }
    const fullPath = await saveAttachment({
      attachment,
      timestamp,
      baseDir: attachmentsDir,
    });
    return fullPath
      ? { ...exported, path: `${ATTACHMENTS_FOLDER}/${basename(fullPath)}` }
      : exported;
  } catch (error) {
    log.warn('could not export an attachment', error);
    return exported;
  }
}

async function exportMessage(
  message: MessageAttributesType,
  attachmentsDir: string | undefined,
  skippedSentAts: ReadonlySet<number>
): Promise<ExportedMessage | undefined> {
  const base = {
    id: message.id,
    outgoing: isOutgoing(message),
    sentAt: message.sent_at,
    attachments: [],
    reactions: [],
    edited: false,
    deleted: false,
    viewOnce: false,
    expireTimer: message.expireTimer,
  };

  if (!isNormalBubble(message)) {
    let text: string;
    try {
      const data = getNotificationDataForMessage(message);
      text = getText(data.text, data.bodyRanges);
    } catch (error) {
      log.warn(`no text for ${message.type} notification`, error);
      return undefined;
    }
    return text ? { ...base, kind: 'event', text } : undefined;
  }

  const viewOnce = Boolean(message.isViewOnce);
  // Opened view-once media is erased too, but it's still view-once media
  const deleted = Boolean(
    message.deletedForEveryone || (message.isErased && !viewOnce)
  );
  const files = new Array<AttachmentType>();
  if (!deleted && !viewOnce) {
    files.push(...(message.attachments ?? []));
    if (message.sticker?.data) {
      files.push(message.sticker.data);
    }
  }
  const attachments = new Array<ExportedAttachment>();
  for (const attachment of files) {
    // One at a time keeps the disk and the decryption from piling up
    // oxlint-disable-next-line no-await-in-loop
    const exported = await exportAttachment(
      attachment,
      attachmentsDir,
      message.sent_at
    );
    attachments.push(exported);
  }

  let text = deleted ? '' : getText(message.body, message.bodyRanges);
  if (!text && !deleted && !attachments.length) {
    // Polls, contacts, payments and the like
    try {
      text = getNotificationDataForMessage(message).text;
    } catch {
      // Nothing to show
    }
  }

  const { quote } = message;
  // A quote of a skipped disappearing message would carry its text along
  const isQuoteSkipped = quote?.id != null && skippedSentAts.has(quote.id);
  return {
    ...base,
    kind: 'message',
    author: getAuthor(message)?.getTitle(),
    text,
    quote:
      quote && !deleted && !isQuoteSkipped
        ? {
            author: getTitleForId(
              quote.authorAci
                ? (window.ConversationController.getConversationId(
                    quote.authorAci
                  ) ?? undefined)
                : undefined
            ),
            text: getText(quote.text, quote.bodyRanges),
          }
        : undefined,
    attachments,
    reactions: deleted
      ? []
      : (message.reactions ?? []).flatMap(({ emoji, fromId }) =>
          emoji ? [{ emoji, from: getTitleForId(fromId) }] : []
        ),
    edited: Boolean(message.editHistory?.length) && !deleted,
    deleted,
    viewOnce,
  };
}

async function makeExportFolder(
  targetDir: string,
  title: string,
  exportedAt: number
): Promise<string> {
  const date = new Date(exportedAt).toISOString().slice(0, 10);
  const name = `${getSafeFolderName(hidePhoneNumberIfEnabled(title))} ${date}`;
  for (let attempt = 1; attempt < 100; attempt += 1) {
    const dir = join(targetDir, attempt === 1 ? name : `${name} (${attempt})`);
    try {
      // oxlint-disable-next-line no-await-in-loop
      await mkdir(dir);
      return dir;
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error;
      }
    }
  }
  throw new Error('chatExport: could not find a free folder name');
}

/**
 * Writes one chat to a new folder inside `targetDir` and returns the path of
 * the main file.
 */
export async function exportChat({
  conversationId,
  options,
  targetDir,
  abortSignal,
  onProgress,
}: {
  conversationId: string;
  options: ChatExportOptions;
  targetDir: string;
  abortSignal: AbortSignal;
  onProgress: (messageCount: number) => void;
}): Promise<string> {
  const conversation = window.ConversationController.get(conversationId);
  strictAssert(conversation, 'chatExport: conversation not found');
  const { i18n } = window.SignalContext;

  const title = conversation.getTitle();
  const exportedAt = Date.now();
  const exportDir = await makeExportFolder(targetDir, title, exportedAt);

  try {
    let attachmentsDir: string | undefined;
    if (options.includeAttachments) {
      attachmentsDir = join(exportDir, ATTACHMENTS_FOLDER);
      await mkdir(attachmentsDir);
    }

    const messages = new Array<ExportedMessage>();
    const skippedSentAts = new Set<number>();
    let receivedAt = 0;
    let sentAt = 0;
    let lastId: string | undefined;
    for (;;) {
      if (abortSignal.aborted) {
        throw new Error('chatExport: canceled');
      }
      // oxlint-disable-next-line no-await-in-loop
      const page = await DataReader.getNewerMessagesByConversation({
        conversationId,
        includeStoryReplies: false,
        limit: PAGE_SIZE,
        messageId: lastId,
        receivedAt,
        sentAt,
        storyId: undefined,
      });
      for (const message of page) {
        if (abortSignal.aborted) {
          throw new Error('chatExport: canceled');
        }
        if (!options.includeDisappearing && message.expireTimer) {
          skippedSentAts.add(message.sent_at);
          continue;
        }
        // oxlint-disable-next-line no-await-in-loop
        const exported = await exportMessage(
          message,
          attachmentsDir,
          skippedSentAts
        );
        if (exported) {
          messages.push(exported);
        }
      }
      onProgress(messages.length);

      const last = page.at(-1);
      if (!last || page.length < PAGE_SIZE) {
        break;
      }
      receivedAt = last.received_at;
      sentAt = last.sent_at;
      lastId = last.id;
    }

    const dateFormat = new Intl.DateTimeFormat(i18n.getLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const content = renderChatExport(
      { title, exportedAt, messages },
      options.format,
      {
        title: i18n('icu:ChatExport__file-title', { title }),
        exportedAt: i18n('icu:ChatExport__exported-at', {
          date: dateFormat.format(exportedAt),
        }),
        you: i18n('icu:you'),
        edited: i18n('icu:MessageMetadata__edited'),
        deleted: i18n('icu:ChatExport__deleted'),
        viewOnce: i18n('icu:ChatExport__view-once'),
        attachmentNotExported: i18n('icu:ChatExport__attachment-missing'),
        reactions: i18n('icu:ChatExport__reactions'),
      },
      timestamp => dateFormat.format(timestamp)
    );
    const filePath = join(exportDir, getChatExportFileName(options.format));
    await writeFile(filePath, content, { mode: 0o600 });

    log.info(`exported ${messages.length} messages`);
    return filePath;
  } catch (error) {
    await rm(exportDir, { recursive: true, force: true });
    throw error;
  }
}

export type ChatExportResult =
  | Readonly<{ type: 'done' }>
  | Readonly<{ type: 'canceled' }>
  /** The app lock password was wrong or tried too often */
  | Readonly<{ type: 'denied'; result: AppLockResult }>;

/** Whether exporting needs the app lock password */
export async function isChatExportPasswordRequired(): Promise<boolean> {
  return (await appLockClient.getStatus()).enabled;
}

// An export writes the chat out unencrypted, so whoever is at an unlocked
// Noise has to prove it's you. With the app lock on that's its password,
// checked here rather than trusted from the dialog. Without it, this is
// Signal's OS prompt, which Linux doesn't have, so there's nothing to ask.
async function authorizeExport(
  password: string | undefined
): Promise<ChatExportResult | undefined> {
  if (await isChatExportPasswordRequired()) {
    const result = await appLockClient.verify(password ?? '');
    return result.ok ? undefined : { type: 'denied', result };
  }
  const osResult = await promptOSAuth('plaintext-export');
  switch (osResult) {
    case 'success':
    case 'unsupported':
      return undefined;
    default:
      log.warn(`OS auth: ${osResult}`);
      return { type: 'canceled' };
  }
}

/**
 * Checks the password, asks where to save, exports and shows the result as
 * a toast.
 */
export async function exportChatToChosenFolder(
  conversationId: string,
  options: ChatExportOptions,
  password: string | undefined,
  abortSignal: AbortSignal,
  onProgress: (messageCount: number) => void
): Promise<ChatExportResult> {
  const denied = await authorizeExport(password);
  if (denied) {
    return denied;
  }

  const { i18n } = window.SignalContext;
  const { canceled, dirPath } = await ipcRenderer.invoke(
    'show-open-folder-dialog',
    {
      useMainWindow: true,
      title: i18n('icu:ChatExport__folder-dialog-title'),
      buttonLabel: i18n('icu:ChatExport__export'),
    }
  );
  if (canceled || !dirPath) {
    return { type: 'canceled' };
  }

  onProgress(0);
  try {
    const fullPath = await exportChat({
      conversationId,
      options,
      targetDir: dirPath,
      abortSignal,
      onProgress,
    });
    window.reduxActions.toast.showToast({
      toastType: ToastType.FileSaved,
      parameters: { fullPath },
    });
  } catch (error) {
    if (abortSignal.aborted) {
      log.info('canceled');
      return { type: 'done' };
    }
    log.error('failed', Errors.toLogFormat(error));
    window.reduxActions.toast.showToast({ toastType: ToastType.Error });
  }
  return { type: 'done' };
}
