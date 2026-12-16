// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { MuteExpiration } from '@signalapp/types';

import { setNativeCommands } from '../plugins/hooks.std.ts';
import type { CommandDefinition } from '../plugins/types.std.ts';
import { getConversationSelector } from '../state/selectors/conversations.dom.ts';
import { getUserConversationId } from '../state/selectors/user.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import { appLockClient } from '../util/appLockClient.preload.ts';
import { WEEK } from '../util/durations/constants.std.ts';
import { DurationInSeconds } from '../util/durations/duration-in-seconds.std.ts';
import {
  fromBase64,
  fromHex,
  fromMorse,
  parseDuration,
  rot13,
  sha256,
  toBase64,
  toFullwidth,
  toHex,
  toMorse,
  toSuperscript,
  toUpsideDown,
} from '../util/textTransforms.std.ts';

const TEXT_SHORTCUTS: ReadonlyArray<[string, string]> = [
  ['shrug', '¯\\_(ツ)_/¯'],
  ['tableflip', '(╯°□°)╯︵ ┻━┻'],
  ['unflip', '┬─┬ノ( º _ ºノ)'],
  ['lenny', '( ͡° ͜ʖ ͡°)'],
  ['disapprove', 'ಠ_ಠ'],
];

// These put their result in the message box instead of sending it
const TEXT_TRANSFORMS: ReadonlyArray<
  [
    name: string,
    description: string,
    convert: (text: string) => string | Promise<string>,
  ]
> = [
  ['rot13', 'Encodes or decodes ROT13', rot13],
  ['b64', 'Encodes as Base64', toBase64],
  ['unb64', 'Decodes Base64', fromBase64],
  ['hex', 'Encodes as hex', toHex],
  ['unhex', 'Decodes hex', fromHex],
  ['url', 'Percent-encodes for use in a URL', encodeURIComponent],
  ['unurl', 'Decodes percent-encoding', decodeURIComponent],
  ['morse', 'Encodes as Morse code', toMorse],
  ['unmorse', 'Decodes Morse code', fromMorse],
  ['sha256', 'Replaces the text with its SHA-256 hash', sha256],
  ['upside', 'Turns text upside down', toUpsideDown],
  ['small', 'Makes text superscript', toSuperscript],
  ['wide', 'Makes text fullwidth', toFullwidth],
];

// Signal's own custom timer goes up to 4 weeks
const MAX_TIMER = 4 * WEEK;

// None of these send a message: /lock, /search and /mute stay on this
// device, and /timer changes the chat's timer like the menu does, which
// everyone in it sees. Each returns an empty string to clear the message
// box, or throws to leave it as typed.
const CHAT_COMMANDS: ReadonlyArray<CommandDefinition> = [
  {
    name: 'lock',
    description: 'Locks Noise now (needs the app lock)',
    replaceInput: true,
    run: async () => {
      const { enabled } = await appLockClient.getStatus();
      if (!enabled) {
        throw new Error('The app lock is off');
      }
      await appLockClient.lockNow();
      return '';
    },
  },
  {
    name: 'search',
    description: 'Searches this chat',
    usage: '[text]',
    replaceInput: true,
    run: ({ conversationId, args }) => {
      const { search } = window.reduxActions;
      search.searchInConversation(conversationId);
      if (args) {
        search.updateSearchTerm(args);
      }
      return '';
    },
  },
  {
    name: 'mute',
    description: 'Mutes this chat, for a time like 8h or 1w, or off',
    usage: '[time|off]',
    replaceInput: true,
    run: ({ conversationId, args }) => {
      const value = args.toLowerCase();
      let expiration: MuteExpiration;
      if (!value || value === 'always') {
        expiration = MuteExpiration.ALWAYS;
      } else if (value === 'off') {
        expiration = MuteExpiration.UNMUTED;
      } else {
        const duration = parseDuration(args);
        if (duration == null) {
          throw new Error(`Not a time: ${args}`);
        }
        expiration = MuteExpiration.fromNumber(Date.now() + duration);
      }
      window.reduxActions.conversations.setMuteExpiration(
        conversationId,
        expiration
      );
      return '';
    },
  },
  {
    name: 'timer',
    description:
      'Sets the disappearing message timer for everyone, like 1h or off',
    usage: '<time|off>',
    replaceInput: true,
    run: ({ conversationId, args }) => {
      const conversation =
        window.reduxStore.getState().conversations.conversationLookup[
          conversationId
        ];
      if (!conversation?.canChangeTimer) {
        throw new Error("Can't change the timer in this chat");
      }
      const duration = args.toLowerCase() === 'off' ? 0 : parseDuration(args);
      if (duration == null || duration > MAX_TIMER) {
        throw new Error(`Not a timer: ${args}`);
      }
      window.reduxActions.conversations.setDisappearingMessages(
        conversationId,
        DurationInSeconds.fromMillis(duration)
      );
      return '';
    },
  },
];

const MESSAGE_COMMANDS: ReadonlyArray<CommandDefinition> = [
  {
    name: 'me',
    description: 'Sends an action, like “Alex waves”',
    usage: '<action>',
    run: ({ args }) => {
      if (!args) {
        throw new Error('No action given');
      }
      const state = window.reduxStore.getState();
      const me = getConversationSelector(state)(getUserConversationId(state));
      // The profile name is what others see; the title could come from
      // your own address book
      const text = `${me.profileName || me.title} ${args}`;
      return {
        text,
        styles: [{ start: 0, length: text.length, style: 'italic' }],
      };
    },
  },
  {
    name: 'spoiler',
    description: 'Sends the message as a spoiler',
    usage: '<message>',
    run: ({ args }) => {
      if (!args) {
        throw new Error('No message given');
      }
      return {
        text: args,
        styles: [{ start: 0, length: args.length, style: 'spoiler' }],
      };
    },
  },
];

const SLASH_COMMANDS: ReadonlyArray<CommandDefinition> = [
  ...TEXT_SHORTCUTS.map(
    ([name, face]): CommandDefinition => ({
      name,
      description: `Appends ${face} to your message`,
      usage: '[message]',
      run: ({ args }) => (args ? `${args} ${face}` : face),
    })
  ),
  ...MESSAGE_COMMANDS,
  ...TEXT_TRANSFORMS.map(
    ([name, description, convert]): CommandDefinition => ({
      name,
      description,
      usage: '<text>',
      replaceInput: true,
      run: ({ args }) => {
        if (!args) {
          throw new Error(`Type the text after /${name}`);
        }
        return convert(args);
      },
    })
  ),
  ...CHAT_COMMANDS,
];

export function initializeSlashCommands(): void {
  setNativeCommands(SLASH_COMMANDS, () =>
    itemStorage.get(
      'noise-slash-commands',
      STORAGE_KEY_DEFAULTS['noise-slash-commands']
    )
  );
}
