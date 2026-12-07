// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { Meta } from '@storybook/react';
import { useState, type JSX } from 'react';
import { action } from '@storybook/addon-actions';

import { AttachmentMetadataDialog } from './AttachmentMetadataDialog.dom.tsx';
import type { AttachmentMetadataReport } from '../../util/attachmentMetadata.std.ts';

const { i18n } = window.SignalContext;

export default {
  title: 'Components/Conversation/AttachmentMetadataDialog',
} satisfies Meta;

const PHOTO_REPORT: AttachmentMetadataReport = {
  outcome: 'removed',
  otherTagCount: 38,
  fields: [
    {
      category: 'location',
      source: 'EXIF',
      name: 'GPSPosition',
      value: '52.520008, 13.404954',
    },
    {
      category: 'location',
      source: 'EXIF',
      name: 'GPSAltitude',
      value: '34.0 m',
    },
    { category: 'device', source: 'EXIF', name: 'Make', value: 'Pixelcorp' },
    { category: 'device', source: 'EXIF', name: 'Model', value: 'Phone 9 Pro' },
    {
      category: 'device',
      source: 'EXIF',
      name: 'BodySerialNumber',
      value: 'PX9-0042-7781',
    },
    {
      category: 'time',
      source: 'EXIF',
      name: 'DateTimeOriginal',
      value: '2026:11:28 18:42:07',
    },
    {
      category: 'software',
      source: 'EXIF',
      name: 'Software',
      value: 'Firmware 9.1.3',
    },
  ],
};

const DOCUMENT_REPORT: AttachmentMetadataReport = {
  outcome: 'kept',
  otherTagCount: 0,
  fields: [
    {
      category: 'people',
      source: 'Office',
      name: 'dc:creator',
      value: 'Jane Doe',
    },
    {
      category: 'people',
      source: 'Office',
      name: 'cp:lastModifiedBy',
      value: 'John Roe',
    },
    {
      category: 'people',
      source: 'Office',
      name: 'Company',
      value: 'Acme Pty Ltd',
    },
    {
      category: 'time',
      source: 'Office',
      name: 'dcterms:created',
      value: '2026-11-02T09:14:00Z',
    },
    {
      category: 'software',
      source: 'Office',
      name: 'Application',
      value: 'Microsoft Office Word',
    },
  ],
};

const VIDEO_REPORT: AttachmentMetadataReport = {
  outcome: 'removedIfConverted',
  otherTagCount: 2,
  fields: [
    {
      category: 'location',
      source: 'QuickTime',
      name: 'com.apple.quicktime.location.ISO6709',
      value: '52.5200, 13.4050 (34.0 m)',
    },
    {
      category: 'device',
      source: 'QuickTime',
      name: 'com.apple.quicktime.model',
      value: 'Phone 9 Pro',
    },
    {
      category: 'time',
      source: 'QuickTime',
      name: 'CreationTime',
      value: '2026-11-28 18:42:07 UTC',
    },
  ],
};

function Story(props: {
  report: AttachmentMetadataReport;
  fileName?: string;
}): JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <AttachmentMetadataDialog
      i18n={i18n}
      open={open}
      onOpenChange={setOpen}
      report={props.report}
      fileName={props.fileName}
      onRemoveAttachment={action('onRemoveAttachment')}
    />
  );
}

export function Photo(): JSX.Element {
  return <Story report={PHOTO_REPORT} />;
}

export function Document(): JSX.Element {
  return (
    <Story report={DOCUMENT_REPORT} fileName="Quarterly plan (draft 3).docx" />
  );
}

export function Video(): JSX.Element {
  return <Story report={VIDEO_REPORT} />;
}
