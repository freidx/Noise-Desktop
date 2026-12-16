// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import type { MessageAttributesType } from '../model-types.std.ts';
import type { ConversationModel } from '../models/conversations.preload.ts';
import { isConversationMuted } from '../util/isConversationMuted.std.ts';
import { BodyRange } from '../types/BodyRange.std.ts';
import type {
  BeforeSendHook,
  CommandDefinition,
  CommandResult,
  CommandStyle,
  MessageHook,
  PluginMessage,
  Unsubscribe,
} from './types.std.ts';

const log = createLogger('plugins');

// A hook or command that never settles would keep the composer disabled
const HOOK_TIMEOUT = 15 * 1000;

async function withTimeout<T>(
  value: T | Promise<T>,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      value,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out`)),
          HOOK_TIMEOUT
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

type Registered<T> = { pluginId: string; hook: T };

const beforeSendHooks = new Set<Registered<BeforeSendHook>>();
const messageHooks = new Set<Registered<MessageHook>>();
const commands = new Map<string, Registered<CommandDefinition>>();
const commandListeners = new Set<() => void>();

// Noise's own commands, behind the slash commands setting. Their names stay
// reserved while the setting is off, so plugins can't stand in for them.
const NATIVE_COMMANDS_ID = 'noise';
const nativeCommands = new Map<string, Registered<CommandDefinition>>();
let areNativeCommandsEnabled = (): boolean => false;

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
  const existing = commands.get(name) ?? nativeCommands.get(name);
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

/** Registers Noise's own commands. They only count while `isEnabled()`. */
export function setNativeCommands(
  definitions: ReadonlyArray<CommandDefinition>,
  isEnabled: () => boolean
): void {
  nativeCommands.clear();
  for (const command of definitions) {
    const name = command.name.toLowerCase();
    if (!COMMAND_NAME.test(name) || nativeCommands.has(name)) {
      throw new Error(`Invalid or duplicate command name: ${command.name}`);
    }
    nativeCommands.set(name, {
      pluginId: NATIVE_COMMANDS_ID,
      hook: { ...command, name },
    });
  }
  areNativeCommandsEnabled = isEnabled;
  notifyCommandListeners();
}

function getCommandEntry(
  name: string
): Registered<CommandDefinition> | undefined {
  const native = nativeCommands.get(name);
  if (native) {
    return areNativeCommandsEnabled() ? native : undefined;
  }
  return commands.get(name);
}

export function getCommands(): ReadonlyArray<CommandDefinition> {
  const native = areNativeCommandsEnabled() ? [...nativeCommands.values()] : [];
  return [...native, ...commands.values()]
    .map(({ hook }) => hook)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function onCommandsChanged(listener: () => void): Unsubscribe {
  commandListeners.add(listener);
  return () => commandListeners.delete(listener);
}

type CommandOutput = Readonly<{
  text: string;
  bodyRanges?: ReadonlyArray<BodyRange<BodyRange.Formatting>>;
}>;

const COMMAND_STYLES: Record<CommandStyle, BodyRange.Style> = {
  bold: BodyRange.Style.BOLD,
  italic: BodyRange.Style.ITALIC,
  spoiler: BodyRange.Style.SPOILER,
  strikethrough: BodyRange.Style.STRIKETHROUGH,
  monospace: BodyRange.Style.MONOSPACE,
};

function toCommandOutput(result: string | CommandResult): CommandOutput {
  if (typeof result === 'string') {
    return { text: result };
  }
  const { text, styles = [] } = result;
  // Plugins can hand back anything, so ranges outside the text are dropped
  const bodyRanges = styles.flatMap(({ start, length, style }) =>
    Number.isInteger(start) &&
    Number.isInteger(length) &&
    start >= 0 &&
    length > 0 &&
    start + length <= text.length &&
    Object.hasOwn(COMMAND_STYLES, style)
      ? [{ start, length, style: COMMAND_STYLES[style] }]
      : []
  );
  return bodyRanges.length ? { text, bodyRanges } : { text };
}

export type CommandMatch = Readonly<{
  name: string;
  args: string;
  /** Unset when no turned-on command has this name */
  command?: CommandDefinition;
}>;

/**
 * Matches `/name` at the very start of the text. Callers check that the
 * typed text had no leading whitespace, so ` / ` can still be sent as a word.
 */
export function matchCommand(text: string): CommandMatch | undefined {
  const match = text.trimEnd().match(COMMAND_INVOCATION);
  if (!match) {
    return undefined;
  }
  const [, typed = '', args = ''] = match;
  const name = typed.toLowerCase();
  return { name, args: args.trim(), command: getCommandEntry(name)?.hook };
}

type CommandRun =
  | Readonly<{ ok: true; output?: CommandOutput }>
  | Readonly<{ ok: false }>;

/**
 * Runs a matched command. `output` is what it expands to, unset if it
 * returned nothing. Not ok if it threw, so nothing should be sent.
 */
export async function runCommand(
  conversationId: string,
  { name, args }: CommandMatch
): Promise<CommandRun> {
  const entry = getCommandEntry(name);
  if (!entry) {
    return { ok: false };
  }
  try {
    const result = await withTimeout(
      entry.hook.run({ conversationId, args }),
      `/${entry.hook.name}`
    );
    return typeof result === 'string' ||
      (typeof result === 'object' && typeof result.text === 'string')
      ? { ok: true, output: toCommandOutput(result) }
      : { ok: true };
  } catch (error) {
    log.error(
      `${entry.pluginId}: /${entry.hook.name} threw`,
      Errors.toLogFormat(error)
    );
    return { ok: false };
  }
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
      const next = await withTimeout(
        hook({ conversationId, text: result }),
        'onBeforeSend'
      );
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
