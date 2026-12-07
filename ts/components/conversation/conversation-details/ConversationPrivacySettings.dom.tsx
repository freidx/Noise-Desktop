// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useCallback, useMemo, type JSX } from 'react';

import type { LocalizerType } from '../../../types/Util.std.ts';
import type { AxoSymbol } from '../../../../packages/axo/src/AxoSymbol.dom.tsx';
import { AxoList } from '../../../../packages/axo/src/items/AxoList.dom.tsx';
import { AxoItem } from '../../../../packages/axo/src/items/AxoItem.dom.tsx';
import { AxoSelectItem } from '../../../../packages/axo/src/items/AxoSelectItem.dom.tsx';
import { AxoContainer } from '../../../../packages/axo/src/AxoContainer.dom.tsx';
import type { ConversationPrivacyKey } from '../../../util/conversationPrivacy.std.ts';

export type ConversationPrivacyValues = Readonly<
  Record<ConversationPrivacyKey, boolean | undefined>
>;

export type PropsType = {
  i18n: LocalizerType;
  globalValues: Readonly<Record<ConversationPrivacyKey, boolean>>;
  overrides: ConversationPrivacyValues;
  setPrivacyOverride: (
    key: ConversationPrivacyKey,
    value: boolean | undefined
  ) => unknown;
};

const DEFAULT_VALUE = 'default';
const ON_VALUE = 'on';
const OFF_VALUE = 'off';

export function ConversationPrivacySettings({
  i18n,
  globalValues,
  overrides,
  setPrivacyOverride,
}: PropsType): JSX.Element {
  return (
    <AxoContainer.Root>
      <AxoList.Root
        accessibilityLabel={i18n('icu:ConversationDetails--privacy')}
      >
        <AxoList.Body>
          <AxoItem.Group>
            <PrivacySelect
              i18n={i18n}
              settingKey="readReceipts"
              symbol="check-circle-on-check-circle"
              label={i18n('icu:Preferences--read-receipts')}
              description={i18n(
                'icu:ConversationPrivacy__read-receipts--description'
              )}
              globalValue={globalValues.readReceipts}
              value={overrides.readReceipts}
              setPrivacyOverride={setPrivacyOverride}
            />
            <PrivacySelect
              i18n={i18n}
              settingKey="typingIndicators"
              symbol="keyboard"
              label={i18n('icu:Preferences--typing-indicators')}
              description={i18n(
                'icu:ConversationPrivacy__typing-indicators--description'
              )}
              globalValue={globalValues.typingIndicators}
              value={overrides.typingIndicators}
              setPrivacyOverride={setPrivacyOverride}
            />
            <PrivacySelect
              i18n={i18n}
              settingKey="linkPreviews"
              symbol="link"
              label={i18n('icu:Preferences__link-previews--title')}
              description={i18n(
                'icu:ConversationPrivacy__link-previews--description'
              )}
              globalValue={globalValues.linkPreviews}
              value={overrides.linkPreviews}
              setPrivacyOverride={setPrivacyOverride}
            />
          </AxoItem.Group>
        </AxoList.Body>
      </AxoList.Root>
    </AxoContainer.Root>
  );
}

type PrivacySelectProps = Readonly<{
  i18n: LocalizerType;
  settingKey: ConversationPrivacyKey;
  symbol: AxoSymbol.Name;
  label: string;
  description: string;
  globalValue: boolean;
  value: boolean | undefined;
  setPrivacyOverride: PropsType['setPrivacyOverride'];
}>;

function PrivacySelect({
  i18n,
  settingKey,
  symbol,
  label,
  description,
  globalValue,
  value,
  setPrivacyOverride,
}: PrivacySelectProps): JSX.Element {
  const options = useMemo(
    () => [
      {
        value: DEFAULT_VALUE,
        label: globalValue
          ? i18n('icu:ConversationPrivacy__default--on')
          : i18n('icu:ConversationPrivacy__default--off'),
      },
      { value: ON_VALUE, label: i18n('icu:on') },
      { value: OFF_VALUE, label: i18n('icu:off') },
    ],
    [globalValue, i18n]
  );

  const handleValueChange = useCallback(
    (newValue: string) => {
      if (newValue === ON_VALUE) {
        setPrivacyOverride(settingKey, true);
      } else if (newValue === OFF_VALUE) {
        setPrivacyOverride(settingKey, false);
      } else {
        setPrivacyOverride(settingKey, undefined);
      }
    },
    [settingKey, setPrivacyOverride]
  );

  let selectedValue: string;
  if (value === true) {
    selectedValue = ON_VALUE;
  } else if (value === false) {
    selectedValue = OFF_VALUE;
  } else {
    selectedValue = DEFAULT_VALUE;
  }

  return (
    <AxoSelectItem.Root
      symbol={symbol}
      label={label}
      description={description}
      placeholder=""
      value={selectedValue}
      onValueChange={handleValueChange}
      options={options}
    />
  );
}
