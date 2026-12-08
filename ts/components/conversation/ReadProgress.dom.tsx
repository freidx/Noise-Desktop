// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import type { JSX } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import classNames from 'classnames';

import type { ConversationType } from '../../state/ducks/conversations.preload.ts';
import type { LocalizerType } from '../../types/Util.std.ts';
import { Avatar, AvatarSize } from '../Avatar.dom.tsx';
import { TypingAnimation } from './TypingAnimation.dom.tsx';

export type ReadProgressReader = Readonly<{
  contact: Pick<
    ConversationType,
    'avatarUrl' | 'color' | 'id' | 'phoneNumber' | 'profileName' | 'title'
  >;
  messageId: string;
  isTyping: boolean;
}>;

export type PropsType = Readonly<{
  i18n: LocalizerType;
  readers: ReadonlyArray<ReadProgressReader>;
  onShowContact: (contactId: string) => void;
}>;

// Keep in sync with stylesheets/components/ReadProgress.scss
const AVATAR_SIZE = 16;
const AVATAR_STEP = 12;
const MOVE_DURATION = 450;
const MAX_AVATARS = 3;

/** How many avatar places a message with this many readers reserves */
export function getReadProgressSlotSize(readerCount: number): number {
  return Math.min(readerCount, MAX_AVATARS);
}

type Group = {
  messageId: string;
  visible: Array<ReadProgressReader>;
  hidden: Array<ReadProgressReader>;
};

type Placement = { x: number; y: number; animate: boolean };

// Each message with readers renders an empty `.ReadProgress__slot`, laid out
// by the timeline's own CSS (a line under the bubble, or the end of an IRC
// line). This overlay measures the slots and positions one avatar per person
// on top of them, so when someone reads further their avatar slides down to
// the new message instead of jumping.
export function ReadProgress({
  i18n,
  readers,
  onShowContact,
}: PropsType): JSX.Element {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [placements, setPlacements] = useState<ReadonlyMap<string, Placement>>(
    () => new Map()
  );
  const previousRef = useRef(
    new Map<string, { messageId: string; animateUntil: number }>()
  );

  const groups = useMemo(() => {
    const byMessageId = new Map<string, Group>();
    for (const reader of readers) {
      let group = byMessageId.get(reader.messageId);
      if (!group) {
        group = { messageId: reader.messageId, visible: [], hidden: [] };
        byMessageId.set(reader.messageId, group);
      }
      group.visible.push(reader);
    }
    for (const group of byMessageId.values()) {
      if (group.visible.length > MAX_AVATARS) {
        group.hidden = group.visible.splice(MAX_AVATARS - 1);
      }
    }
    return [...byMessageId.values()];
  }, [readers]);

  const measure = useCallback(() => {
    const overlay = overlayRef.current;
    const container = overlay?.parentElement;
    if (!overlay || !container) {
      return;
    }
    const origin = overlay.getBoundingClientRect();
    const isRtl = getComputedStyle(overlay).direction === 'rtl';
    const now = Date.now();
    const previous = previousRef.current;
    const next = new Map<string, Placement>();
    const nextPrevious = new Map<
      string,
      { messageId: string; animateUntil: number }
    >();

    for (const { messageId, visible, hidden } of groups) {
      const slot = container.querySelector(
        `[data-message-id="${CSS.escape(messageId)}"] > .ReadProgress__slot`
      );
      if (!slot) {
        continue;
      }
      const rect = slot.getBoundingClientRect();
      const keys = visible.map(reader => reader.contact.id);
      if (hidden.length) {
        keys.push(getOverflowKey(messageId));
      }
      keys.forEach((key, index) => {
        const last = previous.get(key);
        const animateUntil =
          last && last.messageId !== messageId
            ? now + MOVE_DURATION
            : (last?.animateUntil ?? 0);
        nextPrevious.set(key, { messageId, animateUntil });
        next.set(key, {
          x: isRtl
            ? rect.left - origin.left + index * AVATAR_STEP
            : rect.right - origin.left - AVATAR_SIZE - index * AVATAR_STEP,
          y: rect.top - origin.top + (rect.height - AVATAR_SIZE) / 2,
          animate: now < animateUntil,
        });
      });
    }

    previousRef.current = nextPrevious;
    setPlacements(next);
  }, [groups]);

  useLayoutEffect(measure, [measure]);

  // Rows change height as images load, messages arrive or the window resizes
  useEffect(() => {
    const container = overlayRef.current?.parentElement;
    if (!container) {
      return;
    }
    let frame: number | undefined;
    const schedule = () => {
      if (frame == null) {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          measure();
        });
      }
    };
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(container);
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(container, { childList: true });
    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      if (frame != null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [measure]);

  const items = new Array<{ key: string; element: JSX.Element }>();
  for (const { messageId, visible, hidden } of groups) {
    visible.forEach((reader, index) => {
      const { contact, isTyping } = reader;
      const placement = placements.get(contact.id);
      if (!placement) {
        return;
      }
      items.push({
        key: contact.id,
        element: (
          <div
            key={contact.id}
            className={classNames(
              'ReadProgress__reader',
              placement.animate && 'ReadProgress__reader--moving'
            )}
            style={getStyle(placement, index + 1)}
            title={i18n(
              isTyping
                ? 'icu:ReadProgress__typing'
                : 'icu:ReadProgress__read-by',
              { name: contact.title }
            )}
          >
            <Avatar
              avatarUrl={contact.avatarUrl}
              badge={undefined}
              className="ReadProgress__avatar"
              color={contact.color}
              conversationType="direct"
              i18n={i18n}
              onClick={event => {
                event.stopPropagation();
                event.preventDefault();
                onShowContact(contact.id);
              }}
              phoneNumber={contact.phoneNumber}
              profileName={contact.profileName}
              size={AvatarSize.TWENTY}
              title={contact.title}
            />
            {isTyping && (
              <div className="ReadProgress__typing">
                <TypingAnimation i18n={i18n} />
              </div>
            )}
          </div>
        ),
      });
    });

    const overflowKey = getOverflowKey(messageId);
    const placement = placements.get(overflowKey);
    if (hidden.length && placement) {
      items.push({
        key: overflowKey,
        element: (
          <div
            key={overflowKey}
            className="ReadProgress__reader ReadProgress__reader--overflow"
            style={getStyle(placement, MAX_AVATARS + 1)}
            title={i18n('icu:ReadProgress__read-by', {
              name: hidden.map(reader => reader.contact.title).join(', '),
            })}
          >
            +{hidden.length}
          </div>
        ),
      });
    }
  }

  // A stable order, since moving an element in the DOM would skip its
  // transition
  items.sort((a, b) => (a.key < b.key ? -1 : 1));

  return (
    <div className="ReadProgress" ref={overlayRef}>
      {items.map(item => item.element)}
    </div>
  );
}

function getOverflowKey(messageId: string): string {
  return `overflow:${messageId}`;
}

// Earlier readers are further left and drawn on top, like the typing bubble
function getStyle(placement: Placement, zIndex: number) {
  return {
    transform: `translate(${placement.x}px, ${placement.y}px)`,
    zIndex,
  };
}
