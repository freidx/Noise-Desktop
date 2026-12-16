// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

export type PluginManifest = Readonly<{
  /** `builtin:<name>` or `user:<file name without .js>` */
  id: string;
  name: string;
  description: string;
  author?: string;
  version?: string;
}>;

export type PluginSource = 'builtin' | 'user';

/**
 * Permissions a user plugin asks for with `// @grant name` in its header:
 * `messages` for `onMessage`, `send` for `onBeforeSend` and `addCommand`, and
 * `state` for `getReduxState`. Built-in plugins have all of them.
 */
export const PLUGIN_GRANTS = ['messages', 'send', 'state'] as const;
export type PluginGrant = (typeof PLUGIN_GRANTS)[number];

export type PluginInfo = PluginManifest &
  Readonly<{
    source: PluginSource;
    /** Absolute path for user plugins */
    path?: string;
    /** Set when the plugin file couldn't be parsed */
    error?: string;
    /** Why a turned-on plugin failed this session, e.g. a missing @grant */
    runtimeError?: string;
    /** SHA-256 of a user plugin's code */
    sha256?: string;
    /** The user plugin's code differs from what the user enabled */
    changed?: boolean;
    /** Permissions a user plugin asks for */
    grants?: ReadonlyArray<PluginGrant>;
  }>;

export type PluginMessage = Readonly<{
  id: string;
  conversationId: string;
  conversationTitle: string;
  isConversationMuted: boolean;
  type: 'incoming' | 'outgoing' | 'other';
  body: string;
  sentAt: number | undefined;
}>;

export type BeforeSendContext = Readonly<{
  conversationId: string;
  text: string;
}>;

/** Return a new string to replace the text, or nothing to leave it as is. */
export type BeforeSendHook = (
  context: BeforeSendContext
) => string | undefined | void | Promise<string | undefined | void>;

export type CommandContext = Readonly<{
  conversationId: string;
  /** Everything typed after the command name, trimmed */
  args: string;
}>;

export type CommandStyle =
  | 'bold'
  | 'italic'
  | 'spoiler'
  | 'strikethrough'
  | 'monospace';

/** Text with formatting, in UTF-16 offsets like `String.prototype.slice`. */
export type CommandResult = Readonly<{
  text: string;
  styles?: ReadonlyArray<
    Readonly<{ start: number; length: number; style: CommandStyle }>
  >;
}>;

export type CommandDefinition = Readonly<{
  /** Lowercase letters, digits, `-` and `_`; typed as `/name` */
  name: string;
  description: string;
  /** Shown after the name in the command list, e.g. `[text]` */
  usage?: string;
  /**
   * Put the result in the message box for the user to review instead of
   * sending it.
   */
  replaceInput?: boolean;
  /** Returns the text to send instead, or nothing to send it as typed. */
  run: (
    context: CommandContext
  ) =>
    | string
    | CommandResult
    | undefined
    | void
    | Promise<string | CommandResult | undefined | void>;
}>;

export type MessageHook = (message: PluginMessage) => void;

export type Unsubscribe = () => void;

export type PluginAPI = Readonly<{
  id: string;
  log: Readonly<{
    info: (...args: Array<unknown>) => void;
    warn: (...args: Array<unknown>) => void;
    error: (...args: Array<unknown>) => void;
  }>;
  /** Inject a stylesheet; returns a function that removes it. */
  addStyle: (css: string) => Unsubscribe;
  /** Transform outgoing message text. Skipped for messages with mentions or formatting. */
  onBeforeSend: (hook: BeforeSendHook) => Unsubscribe;
  /** Register a `/command` that shows up in the composer's command list. */
  addCommand: (command: CommandDefinition) => Unsubscribe;
  /** Called after every new message (incoming or synced outgoing) is saved. */
  onMessage: (hook: MessageHook) => Unsubscribe;
  /** Calls `callback` for every current and future element matching `selector`. */
  observe: (
    selector: string,
    callback: (element: Element) => void
  ) => Unsubscribe;
  /** Show a desktop notification. */
  notify: (title: string, body?: string) => void;
  /** Small per-plugin key/value store (JSON, local to this device). */
  storage: Readonly<{
    get: <T = unknown>(key: string) => T | undefined;
    set: (key: string, value: unknown) => void;
    remove: (key: string) => void;
  }>;
  /** Read-only snapshot of the app's redux state. Shape may change between versions. */
  getReduxState: () => unknown;
}>;

/**
 * What crosses into a user plugin's isolated world. `addStyle` and `observe`
 * work on the page directly, so they're defined inside the world instead.
 */
export type PluginBridge = Omit<PluginAPI, 'addStyle' | 'observe'>;

/** A `.js` file from the plugins folder, read by the main process. */
export type UserPluginFile = Readonly<{
  file: string;
  path: string;
  code?: string;
  error?: string;
}>;

export type UserPluginFiles = Readonly<{
  /** `NOISE_DISABLE_PLUGINS` is set */
  disabled: boolean;
  files: ReadonlyArray<UserPluginFile>;
}>;

export type BuiltinPlugin = PluginManifest &
  Readonly<{
    start: (api: PluginAPI) => void | Unsubscribe;
  }>;
