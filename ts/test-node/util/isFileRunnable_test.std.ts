// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import {
  isContentRunnable,
  isFileRunnable,
} from '../../util/isFileRunnable.std.ts';

describe('isFileRunnable', () => {
  it('returns false for documents and media', () => {
    assert.isFalse(isFileRunnable('notes.txt'));
    assert.isFalse(isFileRunnable('cat.jpg'));
    assert.isFalse(isFileRunnable('archive.tar.zst'));
    assert.isFalse(isFileRunnable('shell.pdf'));
  });

  it('returns true for launchers, scripts and packages', () => {
    assert.isTrue(isFileRunnable('firefox.desktop'));
    assert.isTrue(isFileRunnable('Tool-x86_64.AppImage'));
    assert.isTrue(isFileRunnable('setup.run'));
    assert.isTrue(isFileRunnable('install.sh'));
    assert.isTrue(isFileRunnable('script.py'));
    assert.isTrue(isFileRunnable('app.flatpakref'));
    assert.isTrue(isFileRunnable('tool_1.0_amd64.deb'));
    assert.isTrue(isFileRunnable('tool-1.0-1-x86_64.pkg.tar.zst'));
  });

  it('ignores trailing dots and spaces', () => {
    assert.isTrue(isFileRunnable('install.sh.'));
    assert.isTrue(isFileRunnable('install.sh '));
  });
});

describe('isContentRunnable', () => {
  const text = (value: string) => new TextEncoder().encode(value);

  it('detects ELF binaries', () => {
    assert.isTrue(
      isContentRunnable(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2]))
    );
  });

  it('detects scripts', () => {
    assert.isTrue(isContentRunnable(text('#!/bin/sh\necho hi\n')));
    assert.isTrue(isContentRunnable(text('\uFEFF#!/usr/bin/env python3\n')));
  });

  it('detects launchers, even after comments', () => {
    assert.isTrue(isContentRunnable(text('[Desktop Entry]\nExec=x\n')));
    assert.isTrue(
      isContentRunnable(text('# made by hand\n\n[Desktop Entry]\nExec=x\n'))
    );
  });

  it('ignores ordinary files', () => {
    assert.isFalse(isContentRunnable(text('Hello there')));
    assert.isFalse(isContentRunnable(text('# Notes\nnot a script')));
    assert.isFalse(isContentRunnable(new Uint8Array([0x89, 0x50, 0x4e, 0x47])));
    assert.isFalse(isContentRunnable(new Uint8Array(0)));
  });
});
