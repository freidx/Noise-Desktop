// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { ReactNode } from 'react';
import classNames from 'classnames';

import { AxoDialog } from '../../../packages/axo/src/dialogs/AxoDialog.dom.tsx';
import { AxoSymbol } from '../../../packages/axo/src/AxoSymbol.dom.tsx';
import { tw } from '../../../packages/axo/src/tw.dom.tsx';
import type { LocalizerType } from '../../types/Util.std.ts';
import type {
  AttachmentMetadataCategory,
  AttachmentMetadataField,
  AttachmentMetadataReport,
} from '../../util/attachmentMetadata.std.ts';

export type AttachmentMetadataDialogProps = Readonly<{
  i18n: LocalizerType;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: AttachmentMetadataReport;
  // Sent along with non-visual attachments
  fileName: string | undefined;
  onRemoveAttachment: () => void;
}>;

const CATEGORIES: ReadonlyArray<AttachmentMetadataCategory> = [
  'location',
  'people',
  'device',
  'time',
  'software',
  'other',
];

function getCategoryTitle(
  i18n: LocalizerType,
  category: AttachmentMetadataCategory
): string {
  switch (category) {
    case 'location':
      return i18n('icu:AttachmentMetadata__category--location');
    case 'people':
      return i18n('icu:AttachmentMetadata__category--people');
    case 'device':
      return i18n('icu:AttachmentMetadata__category--device');
    case 'time':
      return i18n('icu:AttachmentMetadata__category--time');
    case 'software':
      return i18n('icu:AttachmentMetadata__category--software');
    case 'other':
      return i18n('icu:AttachmentMetadata__category--other');
    default:
      throw new Error(`Unknown metadata category: ${category}`);
  }
}

function getOutcomeDescription(
  i18n: LocalizerType,
  outcome: AttachmentMetadataReport['outcome']
): string {
  switch (outcome) {
    case 'removed':
      return i18n('icu:AttachmentMetadata__outcome--removed');
    case 'removedIfConverted':
      return i18n('icu:AttachmentMetadata__outcome--removedIfConverted');
    case 'kept':
      return i18n('icu:AttachmentMetadata__outcome--kept');
    default:
      throw new Error(`Unknown metadata outcome: ${outcome}`);
  }
}

function MetadataRow(props: { label: string; value: string }) {
  return (
    <li className={tw('py-1.5')}>
      <span className={tw('block type-body-small text-secondary')}>
        {props.label}
      </span>
      <span
        className={tw(
          'block type-body-medium wrap-break-word text-primary select-text'
        )}
      >
        {props.value}
      </span>
    </li>
  );
}

export function AttachmentMetadataDialog(
  props: AttachmentMetadataDialogProps
): ReactNode {
  const { i18n, report, fileName } = props;
  const isRemoved = report.outcome === 'removed';

  const byCategory = new Map<
    AttachmentMetadataCategory,
    Array<AttachmentMetadataField>
  >();
  for (const field of report.fields) {
    const fields = byCategory.get(field.category) ?? [];
    fields.push(field);
    byCategory.set(field.category, fields);
  }

  return (
    <AxoDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AxoDialog.Content size="sm" escape="cancel-is-noop">
        <AxoDialog.Header>
          <AxoDialog.Title>
            {i18n('icu:AttachmentMetadata__title')}
          </AxoDialog.Title>
          <AxoDialog.Close />
        </AxoDialog.Header>
        <AxoDialog.Body>
          <div
            className={classNames(
              'AttachmentMetadataDialog__outcome',
              tw('flex items-start gap-3 pb-3')
            )}
          >
            <span className={tw(isRemoved ? 'text-secondary' : 'text-warning')}>
              <AxoSymbol.Icon
                size={20}
                symbol={isRemoved ? 'shield-check' : 'shield-error'}
                label={null}
              />
            </span>
            <AxoDialog.Description>
              <span className={tw('type-body-medium text-secondary')}>
                {getOutcomeDescription(i18n, report.outcome)}
              </span>
            </AxoDialog.Description>
          </div>

          {CATEGORIES.map(category => {
            const fields = byCategory.get(category) ?? [];
            const showFileName = category === 'other' && fileName != null;
            if (!fields.length && !showFileName) {
              return null;
            }
            return (
              <section key={category} className={tw('pb-3')}>
                <h3 className={tw('type-title-small text-primary')}>
                  {getCategoryTitle(i18n, category)}
                </h3>
                <ul>
                  {showFileName && (
                    <MetadataRow
                      label={i18n('icu:AttachmentMetadata__file-name')}
                      value={fileName}
                    />
                  )}
                  {fields.map(field => (
                    <MetadataRow
                      key={`${field.source}:${field.name}:${field.value}`}
                      label={`${field.source} · ${field.name}`}
                      value={field.value}
                    />
                  ))}
                </ul>
              </section>
            );
          })}

          {report.otherTagCount > 0 && (
            <p className={tw('pb-3 type-body-small text-secondary')}>
              {i18n('icu:AttachmentMetadata__other-tags', {
                count: report.otherTagCount,
              })}
            </p>
          )}
        </AxoDialog.Body>
        <AxoDialog.Footer>
          <AxoDialog.Actions>
            {!isRemoved && (
              <AxoDialog.Action
                variant="subtle-destructive"
                onClick={props.onRemoveAttachment}
              >
                {i18n('icu:AttachmentMetadata__remove')}
              </AxoDialog.Action>
            )}
            <AxoDialog.Action
              variant="strong-primary"
              onClick={() => props.onOpenChange(false)}
            >
              {i18n('icu:ok')}
            </AxoDialog.Action>
          </AxoDialog.Actions>
        </AxoDialog.Footer>
      </AxoDialog.Content>
    </AxoDialog.Root>
  );
}
