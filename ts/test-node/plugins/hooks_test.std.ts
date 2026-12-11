// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { BodyRange } from '../../types/BodyRange.std.ts';
import {
  addCommand,
  getCommands,
  matchCommand,
  runCommand,
  setNativeCommands,
} from '../../plugins/hooks.std.ts';

describe('plugin hooks: commands', () => {
  let enabled = true;
  before(() => {
    setNativeCommands(
      [
        {
          name: 'native',
          description: 'A native command',
          run: ({ args }) => ({
            text: args,
            styles: [
              { start: 0, length: args.length, style: 'spoiler' },
              { start: 0, length: 99, style: 'bold' },
            ],
          }),
        },
        {
          name: 'broken',
          description: 'Always throws',
          run: () => {
            throw new Error('nope');
          },
        },
      ],
      () => enabled
    );
  });
  afterEach(() => {
    enabled = true;
  });

  it('matches only at the very start', () => {
    assert.strictEqual(matchCommand('/native  hi there \n')?.args, 'hi there');
    assert.isUndefined(matchCommand(' /native'));
    assert.isUndefined(matchCommand('/home/me'));
    assert.isUndefined(matchCommand('a / b'));
  });

  it('reports unknown commands without a definition', () => {
    const match = matchCommand('/serch bank');
    assert.strictEqual(match?.name, 'serch');
    assert.isUndefined(match?.command);
  });

  it('hides native commands while turned off', () => {
    enabled = false;
    assert.isUndefined(matchCommand('/native')?.command);
    assert.notInclude(
      getCommands().map(command => command.name),
      'native'
    );
  });

  it("doesn't let plugins take native names, even while off", () => {
    enabled = false;
    assert.throws(() =>
      addCommand('user:test', {
        name: 'Native',
        description: '',
        run: () => '',
      })
    );
  });

  it('keeps only styles inside the text', async () => {
    const match = matchCommand('/native secret');
    assert.isDefined(match);
    const run = await runCommand('conversation', match);
    assert.deepEqual(run, {
      ok: true,
      output: {
        text: 'secret',
        bodyRanges: [{ start: 0, length: 6, style: BodyRange.Style.SPOILER }],
      },
    });
  });

  it('is not ok when a command throws', async () => {
    const match = matchCommand('/broken');
    assert.isDefined(match);
    assert.deepEqual(await runCommand('conversation', match), { ok: false });
  });
});
