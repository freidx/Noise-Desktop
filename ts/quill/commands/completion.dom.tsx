// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import _ from 'lodash';
import Emitter from '@signalapp/quill-cjs/core/emitter.js';
import type Quill from '@signalapp/quill-cjs';
import { useLayoutEffect, useRef } from 'react';
import type { JSX, ReactNode } from 'react';
import { Popover } from 'radix-ui';
import classNames from 'classnames';

import type { CommandDefinition } from '../../plugins/types.std.ts';
import { getCommands, onCommandsChanged } from '../../plugins/hooks.std.ts';
import {
  clearActiveCompletionOption,
  setActiveCompletionOption,
} from '../util.dom.ts';
import { strictAssert } from '../../util/assert.std.ts';

export type CommandCompletionOptions = {
  /** Results sit above it at the same width. A getter since Quill clones options before mount */
  getAnchorElement: () => HTMLElement | null;
  setCommandPickerElement: (element: JSX.Element | null) => void;
};

// Commands only count at the very start of the message
const COMMAND_REGEX = /^\/([a-z0-9_-]*)$/i;

type CommandCompletionOptionProps = Readonly<{
  id: string;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}>;

function CommandCompletionOption(
  props: CommandCompletionOptionProps
): ReactNode {
  const { selected } = props;
  const ref = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (selected) {
      ref.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  return (
    <button
      ref={ref}
      type="button"
      id={props.id}
      role="option"
      aria-selected={selected}
      onClick={props.onClick}
      className={classNames(
        'module-composition-input__suggestions__row',
        'module-composition-input__suggestions__row--command',
        selected ? 'module-composition-input__suggestions__row--selected' : null
      )}
    >
      {props.children}
    </button>
  );
}

// oxlint-disable-next-line react/prefer-function-component
export class CommandCompletion {
  results: ReadonlyArray<CommandDefinition>;

  index: number;

  quill: Quill;

  options: CommandCompletionOptions;

  removeCommandsListener: () => void;

  readonly #listId = `command-completion-${crypto.randomUUID()}`;

  constructor(quill: Quill, options: CommandCompletionOptions) {
    this.results = [];
    this.index = 0;
    this.options = options;
    this.quill = quill;

    const changeIndex = (by: number) => (): boolean => {
      if (this.results.length) {
        this.changeIndex(by);
        return false;
      }

      return true;
    };

    this.quill.keyboard.addBinding({ key: 38 }, changeIndex(-1)); // Up Arrow
    this.quill.keyboard.addBinding({ key: 40 }, changeIndex(1)); // Down Arrow

    const onTextChange = _.debounce(this.onTextChange.bind(this), 0);
    this.quill.on(Emitter.events.TEXT_CHANGE, onTextChange);
    this.quill.root.addEventListener('compositionupdate', onTextChange);
    this.quill.on(Emitter.events.SELECTION_CHANGE, (range: unknown) => {
      if (range == null) {
        this.clearResults();
      } else {
        onTextChange();
      }
    });
    this.removeCommandsListener = onCommandsChanged(onTextChange);
  }

  destroy(): void {
    this.removeCommandsListener();
  }

  readonly #handleOpenChange = (open: boolean): void => {
    if (!open) {
      this.clearResults();
    }
  };

  changeIndex(by: number): void {
    this.index = (this.index + by + this.results.length) % this.results.length;
    this.render();
  }

  getTypedName(): string | undefined {
    const range = this.quill.getSelection();
    if (range == null || range.length > 0) {
      return undefined;
    }
    const match = this.quill.getText(0, range.index).match(COMMAND_REGEX);
    return match?.[1]?.toLowerCase();
  }

  onTextChange(): void {
    const typed = this.getTypedName();
    const results =
      typed == null
        ? []
        : getCommands().filter(command => command.name.startsWith(typed));

    // Nothing left to complete once the full name is typed
    if (
      results.length === 0 ||
      (results.length === 1 && results[0]?.name === typed)
    ) {
      if (this.results.length) {
        this.clearResults();
      }
      return;
    }

    const selected = this.results[this.index]?.name;
    this.results = results;
    this.index = Math.max(
      0,
      results.findIndex(command => command.name === selected)
    );
    this.render();
  }

  completeCommand(resultIndex = this.index): void {
    const command = this.results[resultIndex];
    const range = this.quill.getSelection();
    if (command == null || range == null) {
      return;
    }

    this.quill.deleteText(0, range.index, 'user');
    this.quill.insertText(0, `/${command.name} `, 'user');
    this.quill.setSelection(command.name.length + 2, 0, 'user');

    this.clearResults();
  }

  clearResults(): void {
    this.results = [];
    this.index = 0;

    this.render();
  }

  onUnmount(): void {
    clearActiveCompletionOption(this.quill.root, this.#listId);
    this.options.setCommandPickerElement(null);
  }

  render(): void {
    const { results, index: selectedIndex } = this;

    if (results.length === 0) {
      this.onUnmount();
      return;
    }

    const anchor = this.options.getAnchorElement();
    strictAssert(anchor, 'CommandCompletion: Missing anchor element');

    const element = (
      <Popover.Root open onOpenChange={this.#handleOpenChange} modal={false}>
        <Popover.Anchor virtualRef={{ current: anchor }} />
        <Popover.Portal>
          <Popover.Content
            asChild
            side="top"
            align="start"
            // Focus stays in the editor
            onOpenAutoFocus={event => event.preventDefault()}
            onCloseAutoFocus={event => event.preventDefault()}
            onFocusOutside={event => event.preventDefault()}
          >
            <div
              id={this.#listId}
              className="module-composition-input__suggestions"
              style={{ width: 'var(--radix-popper-anchor-width)' }}
              role="listbox"
            >
              <div className="module-composition-input__suggestions--scroller">
                {results.map((command, index) => (
                  <CommandCompletionOption
                    key={command.name}
                    id={`${this.#listId}-${index}`}
                    selected={selectedIndex === index}
                    onClick={() => {
                      this.completeCommand(index);
                    }}
                  >
                    <div className="module-composition-input__suggestions__title">
                      <strong>/{command.name}</strong>
                      {command.usage ? ` ${command.usage}` : null}
                    </div>
                    <div className="module-composition-input__suggestions__description">
                      {command.description}
                    </div>
                  </CommandCompletionOption>
                ))}
              </div>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );

    setActiveCompletionOption(
      this.quill.root,
      this.#listId,
      `${this.#listId}-${selectedIndex}`
    );
    this.options.setCommandPickerElement(element);
  }
}
