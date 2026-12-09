// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useEffect, useId, useRef, useState, type JSX } from 'react';

import { AxoDialog } from '../../axo/dialogs/AxoDialog.dom.tsx';
import { AxoList } from '../../axo/items/AxoList.dom.tsx';
import { AxoItem } from '../../axo/items/AxoItem.dom.tsx';
import { AxoRadioGroupList } from '../../axo/items/AxoRadioGroupList.dom.tsx';
import { AxoSwitchItem } from '../../axo/items/AxoSwitchItem.dom.tsx';
import { AxoFieldList } from '../../axo/items/AxoFieldList.dom.tsx';
import { AxoPasswordField } from '../../axo/fields/AxoPasswordField.dom.tsx';
import { MAX_SECRET_LENGTH } from '../../types/AppLock.std.ts';
import { missingCaseError } from '../../util/missingCaseError.std.ts';
import { tw } from '../../axo/tw.dom.tsx';
import type { LocalizerType } from '../../types/Util.std.ts';
import { CHAT_EXPORT_FORMATS } from '../../util/chatExport.std.ts';
import type {
  ChatExportFormat,
  ChatExportOptions,
} from '../../util/chatExport.std.ts';

export type ChatExportOutcome =
  | 'done'
  /** The password prompt or folder picker was canceled */
  | 'canceled'
  | 'wrong-password'
  | 'rate-limited';

/**
 * Checks the password, asks for a folder, then exports. `onProgress` is
 * first called once the export starts.
 */
export type ChatExportHandler = (
  options: ChatExportOptions,
  password: string | undefined,
  abortSignal: AbortSignal,
  onProgress: (messageCount: number) => void
) => Promise<ChatExportOutcome>;

export type PropsType = Readonly<{
  i18n: LocalizerType;
  /** Set when the app lock is on */
  isPasswordRequired: boolean;
  onClose: () => void;
  onExport: ChatExportHandler;
}>;

function getFormatLabel(i18n: LocalizerType, format: ChatExportFormat) {
  switch (format) {
    case 'html':
      return {
        label: i18n('icu:ChatExport__format--html'),
        description: i18n('icu:ChatExport__format--html-description'),
      };
    case 'json':
      return {
        label: i18n('icu:ChatExport__format--json'),
        description: i18n('icu:ChatExport__format--json-description'),
      };
    case 'text':
      return {
        label: i18n('icu:ChatExport__format--text'),
        description: i18n('icu:ChatExport__format--text-description'),
      };
    default:
      return format satisfies never;
  }
}

export function ChatExportDialog({
  i18n,
  isPasswordRequired,
  onClose,
  onExport,
}: PropsType): JSX.Element {
  const passwordId = useId();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isPending, setIsPending] = useState(false);
  const [format, setFormat] = useState<ChatExportFormat>('html');
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [includeDisappearing, setIncludeDisappearing] = useState(false);
  const [progress, setProgress] = useState<number | undefined>();
  const abortControllerRef = useRef<AbortController | undefined>(undefined);

  const isExporting = progress != null;

  // Closing the dialog (or the chat) stops an export that's still running
  useEffect(() => {
    return () => abortControllerRef.current?.abort();
  }, []);

  const startExport = async () => {
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    setError(undefined);
    setIsPending(true);
    // The handler reports its own errors, so a failure just closes the dialog
    const outcome = await onExport(
      { format, includeAttachments, includeDisappearing },
      isPasswordRequired ? password : undefined,
      abortController.signal,
      count => {
        if (!abortController.signal.aborted) {
          setProgress(count);
        }
      }
    ).catch((): ChatExportOutcome => 'done');
    abortControllerRef.current = undefined;
    if (abortController.signal.aborted) {
      return;
    }
    setProgress(undefined);
    setIsPending(false);
    switch (outcome) {
      case 'done':
        onClose();
        break;
      case 'wrong-password':
        setError(i18n('icu:ChatExport__error--wrong-password'));
        break;
      case 'rate-limited':
        setError(i18n('icu:AppLockPage__error--rate-limited'));
        break;
      case 'canceled':
        break;
      default:
        throw missingCaseError(outcome);
    }
  };

  return (
    <AxoDialog.Root
      open
      onOpenChange={open => {
        if (!open) {
          onClose();
        }
      }}
    >
      <AxoDialog.Content size="sm" escape="cancel-is-noop">
        <AxoDialog.Header>
          <AxoDialog.Title>{i18n('icu:ChatExport__title')}</AxoDialog.Title>
          <AxoDialog.Close />
        </AxoDialog.Header>
        <AxoDialog.Body padding="md">
          <AxoDialog.Description>
            <span className={tw('type-body-medium text-secondary')}>
              {i18n('icu:ChatExport__description')}
            </span>
          </AxoDialog.Description>
          <AxoList.Group>
            <AxoRadioGroupList.Root
              title={i18n('icu:ChatExport__format')}
              value={format}
              disabled={isPending}
              onValueChange={value => {
                const next = CHAT_EXPORT_FORMATS.find(item => item === value);
                if (next) {
                  setFormat(next);
                }
              }}
            >
              {CHAT_EXPORT_FORMATS.map(item => {
                const { label, description } = getFormatLabel(i18n, item);
                return (
                  <AxoRadioGroupList.Item key={item} value={item}>
                    <AxoRadioGroupList.Label>{label}</AxoRadioGroupList.Label>
                    <AxoRadioGroupList.Description>
                      {description}
                    </AxoRadioGroupList.Description>
                  </AxoRadioGroupList.Item>
                );
              })}
            </AxoRadioGroupList.Root>
            <AxoList.Root>
              <AxoList.Body>
                <AxoItem.Group>
                  <AxoSwitchItem.Root
                    symbol="attach"
                    label={i18n('icu:ChatExport__include-attachments')}
                    description={i18n(
                      'icu:ChatExport__include-attachments--description'
                    )}
                    disabled={isPending}
                    checked={includeAttachments}
                    onCheckedChange={setIncludeAttachments}
                  />
                  <AxoSwitchItem.Root
                    symbol="timer"
                    label={i18n('icu:ChatExport__include-disappearing')}
                    description={i18n(
                      'icu:ChatExport__include-disappearing--description'
                    )}
                    disabled={isPending}
                    checked={includeDisappearing}
                    onCheckedChange={setIncludeDisappearing}
                  />
                </AxoItem.Group>
              </AxoList.Body>
            </AxoList.Root>
          </AxoList.Group>
          {isPasswordRequired ? (
            <div className={tw('pt-3')}>
              <AxoFieldList.Root
                footerDescription={i18n('icu:ChatExport__password-description')}
              >
                <AxoFieldList.Item>
                  <label htmlFor={passwordId} className={tw('sr-only')}>
                    {i18n('icu:ChatExport__password')}
                  </label>
                  <AxoPasswordField.Root
                    id={passwordId}
                    value={password}
                    onValueChange={setPassword}
                    maxGraphemes={MAX_SECRET_LENGTH}
                    maxBytes={MAX_SECRET_LENGTH * 4}
                  >
                    <AxoPasswordField.Input
                      placeholder={i18n('icu:ChatExport__password')}
                      autoComplete="current-password"
                      autoFocus
                    />
                    <AxoPasswordField.Reveal />
                  </AxoPasswordField.Root>
                </AxoFieldList.Item>
              </AxoFieldList.Root>
            </div>
          ) : (
            <p className={tw('pt-3 type-body-small text-secondary')}>
              {i18n('icu:ChatExport__no-password')}
            </p>
          )}
          {error && (
            <p
              className={tw('pt-2 type-body-small text-destructive')}
              role="alert"
            >
              {error}
            </p>
          )}
          {isExporting && (
            <p
              className={tw('pt-3 type-body-small text-secondary')}
              aria-live="polite"
            >
              {i18n('icu:ChatExport__progress', { count: progress })}
            </p>
          )}
        </AxoDialog.Body>
        <AxoDialog.Footer>
          <AxoDialog.Actions>
            <AxoDialog.Action variant="subtle-secondary" onClick={onClose}>
              {i18n('icu:cancel')}
            </AxoDialog.Action>
            <AxoDialog.Action
              variant="strong-primary"
              pending={isPending}
              disabled={isPasswordRequired && !password}
              onClick={() => {
                void startExport();
              }}
            >
              {i18n('icu:ChatExport__export')}
            </AxoDialog.Action>
          </AxoDialog.Actions>
        </AxoDialog.Footer>
      </AxoDialog.Content>
    </AxoDialog.Root>
  );
}
