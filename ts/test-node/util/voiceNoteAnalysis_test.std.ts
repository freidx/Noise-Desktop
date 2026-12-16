// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { analyzeVoiceNote } from '../../util/voiceNoteAnalysis.std.ts';

const RATE = 8000;

function tone(seconds: number, amplitude: number): Array<number> {
  return Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => amplitude * Math.sin((2 * Math.PI * 220 * i) / RATE)
  );
}

function silence(seconds: number): Array<number> {
  return new Array(Math.round(seconds * RATE)).fill(0);
}

describe('analyzeVoiceNote', () => {
  it('finds long pauses and keeps some pause on each side', () => {
    const samples = Float32Array.from([
      ...tone(1, 0.1),
      ...silence(2),
      ...tone(1, 0.1),
      ...silence(0.5),
      ...tone(1, 0.1),
    ]);
    const { silences } = analyzeVoiceNote(samples, RATE);
    assert.strictEqual(silences.length, 1);
    const [only] = silences;
    assert.approximately(only?.start ?? 0, 1.25, 0.03);
    assert.approximately(only?.end ?? 0, 2.75, 0.03);
  });

  it('boosts quiet speech and cuts loud speech, within limits', () => {
    const quiet = analyzeVoiceNote(Float32Array.from(tone(2, 0.02)), RATE);
    const loud = analyzeVoiceNote(Float32Array.from(tone(2, 0.9)), RATE);
    const whisper = analyzeVoiceNote(Float32Array.from(tone(2, 0.002)), RATE);
    assert.isAbove(quiet.gainDb, 0);
    assert.isBelow(loud.gainDb, 0);
    assert.strictEqual(whisper.gainDb, 18);
  });

  it('leaves an all-silent note alone', () => {
    const result = analyzeVoiceNote(Float32Array.from(silence(3)), RATE);
    assert.deepEqual(result, { gainDb: 0, silences: [] });
  });
});
