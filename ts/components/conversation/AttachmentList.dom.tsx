// Copyright 2018 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import { useMemo, type JSX } from 'react';

import { CurveType, Image } from './Image.dom.tsx';
import { StagedGenericAttachment } from './StagedGenericAttachment.dom.tsx';
import { StagedPlaceholderAttachment } from './StagedPlaceholderAttachment.dom.tsx';
import type { LocalizerType } from '../../types/Util.std.ts';
import type {
  AttachmentForUIType,
  AttachmentDraftType,
} from '../../types/Attachment.std.ts';
import {
  areAllAttachmentsVisual,
  areDimensionsDisplayable,
  isImageAttachment,
  isVideoAttachment,
} from '../../util/Attachment.std.ts';
import { hasAttachmentMetadata } from '../../util/attachmentMetadata.std.ts';
import type { AttachmentMetadataReport } from '../../util/attachmentMetadata.std.ts';
import { AxoSymbol } from '../../../packages/axo/src/AxoSymbol.dom.tsx';

export type Props<T extends AttachmentForUIType | AttachmentDraftType> =
  Readonly<{
    attachments: ReadonlyArray<T>;
    canEditImages?: boolean;
    i18n: LocalizerType;
    onAddAttachment?: () => void;
    onClickAttachment?: (attachment: T) => void;
    onClose?: () => void;
    onCloseAttachment: (attachment: T) => void;
    onShowMetadata?: (attachment: T) => void;
  }>;

const IMAGE_WIDTH = 120;
const IMAGE_HEIGHT = 120;

// This is a 1x1 black square.
const BLANK_VIDEO_THUMBNAIL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQAAAAA3bvkkAAAACklEQVR42mNiAAAABgADm78GJQAAAABJRU5ErkJggg==';

function getUrl(
  attachment: AttachmentForUIType | AttachmentDraftType
): string | undefined {
  if (attachment.pending) {
    return undefined;
  }

  if ('screenshot' in attachment) {
    return attachment.screenshot?.url || attachment.url;
  }

  return attachment.url;
}

function getMetadataReport(
  attachment: AttachmentForUIType | AttachmentDraftType
): AttachmentMetadataReport | undefined {
  if (attachment.pending || !('metadataReport' in attachment)) {
    return undefined;
  }
  return attachment.metadataReport;
}

function MetadataBadge({
  i18n,
  report,
  onClick,
}: {
  i18n: LocalizerType;
  report: AttachmentMetadataReport;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="module-attachments__metadata-button"
      aria-label={i18n('icu:AttachmentMetadata__button')}
      title={i18n('icu:AttachmentMetadata__button')}
      onClick={event => {
        event.stopPropagation();
        onClick();
      }}
    >
      <AxoSymbol.Icon
        size={16}
        symbol={report.outcome === 'removed' ? 'shield-check' : 'shield-error'}
        label={null}
      />
    </button>
  );
}

export function AttachmentList<
  T extends AttachmentForUIType | AttachmentDraftType,
>({
  attachments,
  canEditImages,
  i18n,
  onAddAttachment,
  onClickAttachment,
  onCloseAttachment,
  onClose,
  onShowMetadata,
}: Props<T>): JSX.Element | null {
  const attachmentsForUI = useMemo(() => {
    return attachments.map((attachment: T): AttachmentForUIType => {
      // Already ForUI attachment
      if ('isPermanentlyUndownloadable' in attachment) {
        return attachment;
      }

      // Draft
      return {
        ...attachment,
        isPermanentlyUndownloadable: false,
      };
    });
  }, [attachments]);

  if (!attachments.length) {
    return null;
  }

  const allVisualAttachments = areAllAttachmentsVisual(
    attachmentsForUI,
    'transcodable'
  );

  return (
    <div>
      {onClose && attachments.length > 1 ? (
        <div className="module-attachments__header">
          <button
            type="button"
            onClick={onClose}
            className="module-attachments__close-button"
            aria-label={i18n('icu:close')}
          />
        </div>
      ) : null}
      <div className="module-attachments__rail">
        {attachments.map((attachment, index) => {
          const url = getUrl(attachment);
          // oxlint-disable-next-line typescript/no-non-null-assertion
          const forUI = attachmentsForUI[index]!;

          const key =
            attachment.clientUuid ||
            url ||
            attachment.path ||
            attachment.fileName ||
            index;

          const isImage = isImageAttachment(forUI);
          const isVideo = isVideoAttachment(forUI, 'transcodable');
          const closeAttachment = () => onCloseAttachment(attachment);

          const report = getMetadataReport(attachment);
          const metadataBadge =
            onShowMetadata && hasAttachmentMetadata(report) ? (
              <MetadataBadge
                i18n={i18n}
                report={report}
                onClick={() => onShowMetadata(attachment)}
              />
            ) : null;

          if (
            (isImage && areDimensionsDisplayable(forUI)) ||
            isVideo ||
            attachment.pending
          ) {
            const imageUrl =
              url || (isVideo ? BLANK_VIDEO_THUMBNAIL : undefined);

            const clickAttachment = onClickAttachment
              ? () => onClickAttachment(attachment)
              : undefined;

            const imgElement = (
              <Image
                key={key}
                alt={i18n('icu:stagedImageAttachment', {
                  path: attachment.fileName || url || index.toString(),
                })}
                className="module-staged-attachment"
                i18n={i18n}
                attachment={forUI}
                curveBottomLeft={CurveType.Tiny}
                curveBottomRight={CurveType.Tiny}
                curveTopLeft={CurveType.Tiny}
                curveTopRight={CurveType.Tiny}
                playIconOverlay={isVideo}
                height={IMAGE_HEIGHT}
                width={IMAGE_WIDTH}
                url={imageUrl}
                closeButton
                showVisualAttachment={clickAttachment}
                onClickClose={closeAttachment}
                onError={closeAttachment}
              />
            );

            if (isImage && canEditImages) {
              return (
                <div className="module-attachments--editable" key={key}>
                  {imgElement}
                  <div className="module-attachments__edit-icon" />
                  {metadataBadge}
                </div>
              );
            }

            if (metadataBadge) {
              return (
                <div className="module-attachments__item" key={key}>
                  {imgElement}
                  {metadataBadge}
                </div>
              );
            }

            return imgElement;
          }

          const genericElement = (
            <StagedGenericAttachment
              key={key}
              attachment={forUI}
              i18n={i18n}
              onClose={closeAttachment}
            />
          );

          if (metadataBadge) {
            return (
              <div className="module-attachments__item" key={key}>
                {genericElement}
                {metadataBadge}
              </div>
            );
          }

          return genericElement;
        })}
        {allVisualAttachments && onAddAttachment ? (
          <StagedPlaceholderAttachment onClick={onAddAttachment} i18n={i18n} />
        ) : null}
      </div>
    </div>
  );
}
