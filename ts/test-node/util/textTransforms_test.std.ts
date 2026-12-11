// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { HOUR, MINUTE, WEEK } from '../../util/durations/constants.std.ts';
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
} from '../../util/textTransforms.std.ts';

describe('textTransforms', () => {
  describe('Morse', () => {
    it('encodes letters and words', () => {
      assert.strictEqual(toMorse('SOS help'), '... --- ... / .... . .-.. .--.');
    });

    it('round-trips', () => {
      assert.strictEqual(
        fromMorse(toMorse('Hello, world 42!')),
        'HELLO, WORLD 42!'
      );
    });

    it('accepts look-alike dots and dashes', () => {
      assert.strictEqual(fromMorse('··· −−− ··· | ..'), 'SOS I');
    });

    it('throws on unknown input', () => {
      assert.throws(() => toMorse('héllo'));
      assert.throws(() => fromMorse('.-.-.-.-.-'));
    });
  });

  it('encodes and decodes', async () => {
    assert.strictEqual(rot13('Hello'), 'Uryyb');
    assert.strictEqual(toBase64('héllo'), 'aMOpbGxv');
    assert.strictEqual(fromBase64('aMOpbGxv'), 'héllo');
    assert.strictEqual(fromBase64('aGk_'), 'hi?');
    assert.throws(() => fromBase64('-_8'));
    assert.strictEqual(toHex('hi'), '6869');
    assert.strictEqual(fromHex('0x68 69'), 'hi');
    assert.throws(() => fromHex('6'));
    assert.strictEqual(
      await sha256('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('flips text upside down', () => {
    assert.strictEqual(toUpsideDown('Hello!'), '¡ollǝH');
    assert.strictEqual(toUpsideDown('a 😀 b'), 'q 😀 ɐ');
  });

  it('makes superscript text', () => {
    assert.strictEqual(toSuperscript('Tiny 42'), 'ᵗⁱⁿʸ ⁴²');
  });

  it('makes fullwidth text', () => {
    assert.strictEqual(toFullwidth('Wide 1!'), 'Ｗｉｄｅ　１！');
  });

  describe('parseDuration', () => {
    it('parses units', () => {
      assert.strictEqual(parseDuration('10m'), 10 * MINUTE);
      assert.strictEqual(parseDuration('8 hours'), 8 * HOUR);
      assert.strictEqual(parseDuration('2W'), 2 * WEEK);
    });

    it('rejects anything else', () => {
      assert.isUndefined(parseDuration(''));
      assert.isUndefined(parseDuration('0h'));
      assert.isUndefined(parseDuration('1 month'));
      assert.isUndefined(parseDuration('1h30m'));
      assert.isUndefined(parseDuration(`${'9'.repeat(400)}w`));
    });
  });
});
