// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { randomizeFileName } from '../../util/randomFileName.std.ts';

const ID = '3f2a9c1e-8b7d-4e6f-a5c4-1d2e3f4a5b6c';

describe('randomizeFileName', () => {
  it('keeps the extension', () => {
    assert.strictEqual(
      randomizeFileName('Holiday Berlin 2026-07-14.PDF', ID),
      `${ID}.pdf`
    );
  });

  it('keeps only the last extension', () => {
    assert.strictEqual(randomizeFileName('notes.tar.gz', ID), `${ID}.gz`);
  });

  it('drops anything that is not a plain extension', () => {
    assert.strictEqual(randomizeFileName('README', ID), ID);
    assert.strictEqual(randomizeFileName('report.final draft', ID), ID);
    assert.strictEqual(randomizeFileName('photo.from-alices-phone', ID), ID);
  });

  it('treats a dotfile name as having no extension', () => {
    assert.strictEqual(randomizeFileName('.bashrc', ID), ID);
  });
});
