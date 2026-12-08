// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import type { MessageAttributesType } from '../model-types.std.ts';
import type { ConversationModel } from '../models/conversations.preload.ts';
import { isConversationMuted } from '../util/isConversationMuted.std.ts';
import type {
  BeforeSendHook,
  CommandDefinition,
  MessageHook,
  PluginMessage,
  Unsubscribe,
} from './types.std.ts';

const log = createLogger('plugins');

type Registered<T> = { pluginId: string; hook: T };

const beforeSendHooks = new Set<Registered<BeforeSendHook>>();
const messageHooks = new Set<Registered<MessageHook>>();
const commands = new Map<string, Registered<CommandDefinition>>();
const commandListeners = new Set<() => void>();

const COMMAND_NAME = /^[a-z0-9][a-z0-9_-]*$/;
// `/name` at the very start of the message, optionally followed by arguments
const COMMAND_INVOCATION = /^\/([a-z0-9][a-z0-9_-]*)(?:\s+([\s\S]*))?$/i;

function notifyCommandListeners(): void {
  for (const listener of commandListeners) {
    listener();
  }
}

export function addCommand(
  pluginId: string,
  command: CommandDefinition
): Unsubscribe {
  const name = command.name.toLowerCase();
  if (!COMMAND_NAME.test(name)) {
    throw new Error(`Invalid command name: ${command.name}`);
  }
  const existing = commands.get(name);
  if (existing) {
    throw new Error(`/${name} is already registered by ${existing.pluginId}`);
  }
  const entry = { pluginId, hook: { ...command, name } };
  commands.set(name, entry);
  notifyCommandListeners();
  return () => {
    if (commands.get(name) === entry) {
      commands.delete(name);
      notifyCommandListeners();
    }
  };
}

export function getCommands(): ReadonlyArray<CommandDefinition> {
  return [...commands.values()]
    .map(({ hook }) => hook)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function onCommandsChanged(listener: () => void): Unsubscribe {
  commandListeners.add(listener);
  return () => commandListeners.delete(listener);
}

async function runMatchingCommand(
  conversationId: string,
  text: string,
  replaceInput: boolean
): Promise<string | undefined> {
  const match = text.trim().match(COMMAND_INVOCATION);
  if (!match) {
    return undefined;
  }
  const [, name = '', args = ''] = match;
  const entry = commands.get(name.toLowerCase());
  if (!entry || Boolean(entry.hook.replaceInput) !== replaceInput) {
    return undefined;
  }
  try {
    const result = await entry.hook.run({ conversationId, args: args.trim() });
    return typeof result === 'string' ? result : undefined;
  } catch (error) {
    log.error(
      `${entry.pluginId}: /${entry.hook.name} threw`,
      Errors.toLogFormat(error)
    );
    return undefined;
  }
}

/**
 * If the text starts with a registered `/command`, returns what it expands
 * to. Unknown commands are sent as typed.
 */
export async function runCommand(
  conversationId: string,
  text: string
): Promise<string> {
  return (await runMatchingCommand(conversationId, text, false)) ?? text;
}

/**
 * If the text starts with a `replaceInput` command, returns the new message
 * box contents. Returns nothing if the message should be sent as usual.
 */
export function runInputCommand(
  conversationId: string,
  text: string
): Promise<string | undefined> {
  return runMatchingCommand(conversationId, text, true);
}

export function isInputCommand(text: string): boolean {
  const name = text.trim().match(COMMAND_INVOCATION)?.[1]?.toLowerCase();
  return name != null && Boolean(commands.get(name)?.hook.replaceInput);
}

export function hasCommands(): boolean {
  return commands.size > 0;
}

export function addBeforeSendHook(
  pluginId: string,
  hook: BeforeSendHook
): Unsubscribe {
  const entry = { pluginId, hook };
  beforeSendHooks.add(entry);
  return () => beforeSendHooks.delete(entry);
}

export function addMessageHook(
  pluginId: string,
  hook: MessageHook
): Unsubscribe {
  const entry = { pluginId, hook };
  messageHooks.add(entry);
  return () => messageHooks.delete(entry);
}

export async function runBeforeSendHooks(
  conversationId: string,
  text: string
): Promise<string> {
  let result = text;
  for (const { pluginId, hook } of beforeSendHooks) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      const next = await hook({ conversationId, text: result });
      if (typeof next === 'string') {
        result = next;
      }
    } catch (error) {
      log.error(`${pluginId}: onBeforeSend threw`, Errors.toLogFormat(error));
    }
  }
  return result;
}

export function hasBeforeSendHooks(): boolean {
  return beforeSendHooks.size > 0;
}

export function notifyPluginsOfMessage(
  message: Readonly<MessageAttributesType>,
  conversation: ConversationModel
): void {
  if (!messageHooks.size) {
    return;
  }

  const pluginMessage: PluginMessage = {
    id: message.id,
    conversationId: message.conversationId,
    conversationTitle: conversation.getTitle(),
    isConversationMuted: isConversationMuted(conversation.attributes),
    type:
      message.type === 'incoming' || message.type === 'outgoing'
        ? message.type
        : 'other',
    body: message.body ?? '',
    sentAt: message.sent_at,
  };

  for (const { pluginId, hook } of messageHooks) {
    try {
      hook(pluginMessage);
    } catch (error) {
      log.error(`${pluginId}: onMessage threw`, Errors.toLogFormat(error));
    }
  }
}
