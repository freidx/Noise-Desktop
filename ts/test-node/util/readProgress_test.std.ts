// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { SendStatus } from '../../messages/MessageSendState.std.ts';
import type { MessageType } from '../../state/ducks/conversations.preload.ts';
import type { ServiceIdString } from '../../types/ServiceId.std.ts';
import { getReadPositions } from '../../util/readProgress.std.ts';

const ALICE_SERVICE_ID = 'alice-aci' as ServiceIdString;

function outgoing(
  id: string,
  statuses: Record<string, SendStatus>
): MessageType {
  return {
    id,
    type: 'outgoing',
    sendStateByConversationId: Object.fromEntries(
      Object.entries(statuses).map(([conversationId, status]) => [
        conversationId,
        { status, updatedAt: 1 },
      ])
    ),
  } as unknown as MessageType;
}

function incoming(id: string, sourceServiceId: ServiceIdString): MessageType {
  return { id, type: 'incoming', sourceServiceId } as unknown as MessageType;
}

describe('getReadPositions', () => {
  const getConversationIdForServiceId = (serviceId: ServiceIdString) =>
    serviceId === ALICE_SERVICE_ID ? 'alice' : undefined;

  function run(
    list: ReadonlyArray<MessageType>,
    typingConversationIds: ReadonlyArray<string> = [],
    haveNewest = true
  ) {
    return getReadPositions({
      getConversationIdForServiceId,
      haveNewest,
      messageIds: list.map(message => message.id),
      messages: Object.fromEntries(list.map(message => [message.id, message])),
      ourConversationId: 'me',
      typingConversationIds,
    });
  }

  it('puts each person on the newest message they read', () => {
    const positions = run([
      outgoing('1', { alice: SendStatus.Read, bob: SendStatus.Read }),
      outgoing('2', { alice: SendStatus.Viewed, bob: SendStatus.Delivered }),
      outgoing('3', { alice: SendStatus.Delivered, bob: SendStatus.Sent }),
    ]);
    assert.deepEqual(positions, [
      { conversationId: 'alice', messageId: '2', isTyping: false },
      { conversationId: 'bob', messageId: '1', isTyping: false },
    ]);
  });

  it('ignores skipped recipients and ourselves', () => {
    const positions = run([
      outgoing('1', { carol: SendStatus.Skipped, me: SendStatus.Read }),
    ]);
    assert.deepEqual(positions, []);
  });

  it('counts sending a message as having read up to it', () => {
    const positions = run([
      outgoing('1', { alice: SendStatus.Delivered }),
      incoming('2', ALICE_SERVICE_ID),
    ]);
    assert.deepEqual(positions, [
      { conversationId: 'alice', messageId: '2', isTyping: false },
    ]);
  });

  it('moves people who are typing to the newest message', () => {
    const positions = run(
      [outgoing('1', { alice: SendStatus.Read }), outgoing('2', {})],
      ['alice']
    );
    assert.deepEqual(positions, [
      { conversationId: 'alice', messageId: '2', isTyping: true },
    ]);
  });

  it('places nobody until the newest messages are loaded', () => {
    const positions = run(
      [
        outgoing('1', { alice: SendStatus.Read }),
        incoming('2', ALICE_SERVICE_ID),
      ],
      ['alice'],
      false
    );
    assert.deepEqual(positions, []);
  });
});
