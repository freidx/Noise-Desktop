// Copyright 2021 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import { blobToArrayBuffer } from 'blob-util';
import { Readable } from 'node:stream';

import { createLogger } from '../logging/log.std.ts';
import { scaleImageToLevel } from './scaleImageToLevel.dom.ts';
import { dropNull } from './dropNull.std.ts';
import { getLocalAttachmentUrl } from './getLocalAttachmentUrl.std.ts';
import type {
  AttachmentType,
  UploadedAttachmentType,
} from '../types/Attachment.std.ts';
import { canBeTranscoded } from './Attachment.std.ts';
import * as Errors from '../types/errors.std.ts';
import * as Bytes from '../Bytes.std.ts';
import { sha256 } from '../Crypto.node.ts';
import {
  maybeDeleteAttachmentFile,
  writeNewAttachmentData,
  getUnusedFilename,
  saveAttachmentToDisk,
} from './migrations.preload.ts';
import { toNumber } from './toNumber.std.ts';
import { getExistingAttachmentDataForReuse } from './attachments/deduplicateAttachment.preload.ts';
import { strictAssert } from './assert.std.ts';
import { getSuggestedFilename } from './Attachment.std.ts';
import { readAttachment } from './readAttachment.dom.ts';
import {
  isContentRunnable,
  isFileRunnable,
  RUNNABLE_SNIFF_LENGTH,
} from './isFileRunnable.std.ts';

const log = createLogger('attachments');

// All outgoing images go through handleImageAttachment before being sent and thus have
// already been scaled to high-quality level, stripped of exif data, and saved. This
// should be called just before message send to downscale the attachment further if
// needed.
export const downscaleOutgoingAttachment = async (
  attachment: AttachmentType
): Promise<AttachmentType> => {
  if (!canBeTranscoded(attachment)) {
    return attachment;
  }

  const { path, size } = attachment;

  if (!path) {
    return attachment;
  }
  const scaleTarget = getLocalAttachmentUrl(attachment);

  try {
    const { blob: xcodedDataBlob } = await scaleImageToLevel({
      fileOrBlobOrURL: scaleTarget,
      contentType: attachment.contentType,
      size,
      highQuality: false,
    });
    const xcodedData = new Uint8Array(await blobToArrayBuffer(xcodedDataBlob));
    const plaintextHash = Bytes.toHex(sha256(xcodedData));

    const existing = await getExistingAttachmentDataForReuse({
      plaintextHash,
      contentType: attachment.contentType,
    });

    let xcodedAttachment: AttachmentType;
    if (existing == null) {
      xcodedAttachment = {
        ...attachment,
        ...(await writeNewAttachmentData(xcodedData)),
      };
    } else {
      xcodedAttachment = {
        ...attachment,
        size: xcodedData.byteLength,
        ...existing,
      };
    }

    // Delete old attachment
    await maybeDeleteAttachmentFile(path);

    return xcodedAttachment;
  } catch (error: unknown) {
    const errorString = Errors.toLogFormat(error);
    log.error(
      'downscaleOutgoingAttachment: Failed to scale attachment',
      errorString
    );

    return attachment;
  }
};

export type CdnFieldsType = Pick<
  AttachmentType,
  | 'cdnId'
  | 'cdnKey'
  | 'cdnNumber'
  | 'digest'
  | 'incrementalMac'
  | 'chunkSize'
  | 'isReencryptableToSameDigest'
  | 'iv'
  | 'key'
  | 'plaintextHash'
  | 'uploadTimestamp'
>;

export function copyCdnFields(
  uploaded?: UploadedAttachmentType
): CdnFieldsType {
  if (!uploaded) {
    return {};
  }
  return {
    cdnId: undefined,
    cdnKey: uploaded.attachmentIdentifier.cdnKey,
    cdnNumber: dropNull(uploaded.cdnNumber),
    digest: Bytes.toBase64(uploaded.digest),
    incrementalMac: uploaded.incrementalMac
      ? Bytes.toBase64(uploaded.incrementalMac)
      : undefined,
    chunkSize: dropNull(uploaded.chunkSize),
    key: Bytes.toBase64(uploaded.key),
    plaintextHash: uploaded.plaintextHash,
    uploadTimestamp: toNumber(uploaded.uploadTimestamp) ?? undefined,
  };
}

/**
 * Noise: whether a local attachment is a launcher, script or package, by its
 * name or its first bytes.
 */
export async function isAttachmentRunnable(
  attachment: AttachmentType,
  fileName: string
): Promise<boolean> {
  if (isFileRunnable(fileName)) {
    return true;
  }
  if (attachment.path == null || attachment.localKey == null) {
    return false;
  }
  try {
    return isContentRunnable(
      await readAttachmentStart(attachment, RUNNABLE_SNIFF_LENGTH)
    );
  } catch (error) {
    // Saving decrypts it again and reports the problem
    log.warn('Could not check attachment contents', Errors.toLogFormat(error));
    return false;
  }
}

/**
 * Decrypts only the first `length` bytes of a local attachment. Stopping is
 * reported as an AbortError, which the decryption doesn't log.
 */
export async function readAttachmentStart(
  attachment: AttachmentType,
  length: number
): Promise<Uint8Array<ArrayBuffer>> {
  strictAssert(attachment.path != null, 'Attachment must be on disk');
  strictAssert(attachment.localKey != null, 'Attachment must be encrypted');

  const chunks: Array<Uint8Array<ArrayBuffer>> = [];
  let received = 0;
  let failure: unknown;
  const sink = new WritableStream<Uint8Array<ArrayBuffer>>({
    write(chunk, controller) {
      chunks.push(chunk);
      received += chunk.byteLength;
      if (received >= length) {
        const done = new Error('Read enough');
        done.name = 'AbortError';
        controller.error(done);
      }
    },
    // readAttachment aborts the sink instead of throwing when reading fails
    abort(reason) {
      failure = reason ?? new Error('Failed to read attachment');
    },
  });

  try {
    await readAttachment({
      size: attachment.size,
      path: attachment.path,
      localKey: attachment.localKey,
      sink,
    });
  } catch (error) {
    if (received < length) {
      throw error;
    }
  }
  if (failure != null && received < length) {
    throw new Error(
      `Could not read attachment: ${Errors.toLogFormat(failure)}`
    );
  }
  return Bytes.concatenate(chunks).subarray(0, length);
}

export async function saveAttachment({
  attachment,
  index,
  timestamp,
  baseDir,
}: {
  attachment: AttachmentType;
  index?: number;
  timestamp?: number;
  /**
   * Base directory for saving the attachment.
   * If omitted, a dialog will be opened to let the user choose a directory
   */
  baseDir?: string;
}): Promise<string | null> {
  strictAssert(attachment.path != null, 'Attachment must be on disk');
  strictAssert(attachment.localKey != null, 'Attachment must be encrypted');

  const suggestedFilename = getSuggestedFilename({
    attachment,
    timestamp,
    index,
  });

  /**
   * When baseDir is provided, saveAttachmentToDisk() will save without prompting
   * and may overwrite existing files, so we need to append a suffix
   */
  const name = getUnusedFilename({ filename: suggestedFilename, baseDir });

  const transform = new TransformStream();

  try {
    const [result] = await Promise.all([
      saveAttachmentToDisk({
        data: { type: 'stream', stream: Readable.from(transform.readable) },
        name,
        baseDir,
      }),
      readAttachment({
        size: attachment.size,
        path: attachment.path,
        localKey: attachment.localKey,
        sink: transform.writable,
      }),
    ]);

    if (!result) {
      return null;
    }

    return result.fullPath;
  } catch (error) {
    if (error.name === 'AbortError') {
      return null;
    }
    throw error;
  }
}
