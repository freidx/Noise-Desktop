// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { createRef } from 'react';
import _ from 'lodash';
import Emitter from '@signalapp/quill-cjs/core/emitter.js';
import type Quill from '@signalapp/quill-cjs';
import type { RefObject, JSX } from 'react';
import { Popper } from 'react-popper';
import classNames from 'classnames';
import { createPortal } from 'react-dom';

import type { CommandDefinition } from '../../plugins/types.std.ts';
import { getCommands, onCommandsChanged } from '../../plugins/hooks.std.ts';
import { handleOutsideClick } from '../../util/handleOutsideClick.dom.ts';
import { sameWidthModifier } from '../../util/popperUtil.std.ts';

export type CommandCompletionOptions = {
  setCommandPickerElement: (element: JSX.Element | null) => void;
};

// Commands only count at the very start of the message
const COMMAND_REGEX = /^\/([a-z0-9_-]*)$/i;

// oxlint-disable-next-line react/prefer-function-component
export class CommandCompletion {
  results: ReadonlyArray<CommandDefinition>;

  index: number;

  root: HTMLDivElement;

  quill: Quill;

  options: CommandCompletionOptions;

  suggestionListRef: RefObject<HTMLDivElement | null>;

  outsideClickDestructor?: () => void;

  removeCommandsListener: () => void;

  constructor(quill: Quill, options: CommandCompletionOptions) {
    this.results = [];
    this.index = 0;
    this.options = options;
    this.root = document.body.appendChild(document.createElement('div'));
    this.quill = quill;
    this.suggestionListRef = createRef<HTMLDivElement>();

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
    this.outsideClickDestructor?.();
    this.outsideClickDestructor = undefined;

    this.root.remove();
  }

  changeIndex(by: number): void {
    this.index = (this.index + by + this.results.length) % this.results.length;
    this.render();
    this.suggestionListRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoViewIfNeeded(false);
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
    this.outsideClickDestructor?.();
    this.outsideClickDestructor = undefined;
    this.options.setCommandPickerElement(null);
  }

  render(): void {
    const { results, index: selectedIndex } = this;

    if (results.length === 0) {
      this.onUnmount();
      return;
    }

    const element = createPortal(
      <Popper placement="top-start" modifiers={[sameWidthModifier]}>
        {({ ref, style }) => (
          <div
            ref={ref}
            className="module-composition-input__suggestions"
            style={style}
            role="listbox"
            aria-expanded
            aria-activedescendant={`command-result--${
              results[selectedIndex]?.name ?? ''
            }`}
            tabIndex={0}
          >
            <div
              ref={this.suggestionListRef}
              className="module-composition-input__suggestions--scroller"
            >
              {results.map((command, index) => (
                <button
                  type="button"
                  key={command.name}
                  id={`command-result--${command.name}`}
                  role="option button"
                  aria-selected={selectedIndex === index}
                  onClick={() => {
                    this.completeCommand(index);
                  }}
                  className={classNames(
                    'module-composition-input__suggestions__row',
                    'module-composition-input__suggestions__row--command',
                    selectedIndex === index
                      ? 'module-composition-input__suggestions__row--selected'
                      : null
                  )}
                >
                  <div className="module-composition-input__suggestions__title">
                    <strong>/{command.name}</strong>
                    {command.usage ? ` ${command.usage}` : null}
                  </div>
                  <div className="module-composition-input__suggestions__description">
                    {command.description}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </Popper>,
      this.root
    );

    this.outsideClickDestructor?.();
    this.outsideClickDestructor = handleOutsideClick(
      () => {
        this.onUnmount();
        return true;
      },
      {
        name: 'quill.commands.completion',
        containerElements: [this.root],
      }
    );

    this.options.setCommandPickerElement(element);
  }
}
