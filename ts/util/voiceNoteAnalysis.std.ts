// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

export type Silence = { start: number; end: number };

export type VoiceNoteAnalysis = {
  /** Gain that brings the speech level to TARGET_DB */
  gainDb: number;
  /** Spans to jump over, already trimmed so some pause is kept */
  silences: ReadonlyArray<Silence>;
};

const FRAME_SECONDS = 0.02;
const TARGET_DB = -20;
const MAX_BOOST_DB = 18;
const MAX_CUT_DB = 12;
// Frames within this much of the loudest one count as speech
const SPEECH_RANGE_DB = 30;
// Below the speech level by this much counts as silence
const SILENCE_BELOW_SPEECH_DB = 25;
const SILENCE_FLOOR_DB = -60;
const SILENCE_CEILING_DB = -35;
const MIN_SILENCE_SECONDS = 0.8;
// Kept at each side of a skipped pause so speech isn't clipped
const KEEP_SECONDS = 0.25;
const NEAR_ZERO = 1e-12;

const toDb = (power: number) => 10 * Math.log10(power + NEAR_ZERO);
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Measures the speech level and finds long pauses in mono PCM samples.
 */
export function analyzeVoiceNote(
  samples: Float32Array,
  sampleRate: number
): VoiceNoteAnalysis {
  const frameSize = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const frameSeconds = frameSize / sampleRate;
  const frameCount = Math.floor(samples.length / frameSize);
  const powers = new Float64Array(frameCount);
  let peakDb = -Infinity;

  for (let frame = 0; frame < frameCount; frame += 1) {
    let sum = 0;
    const offset = frame * frameSize;
    for (let i = 0; i < frameSize; i += 1) {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      const sample = samples[offset + i]!;
      sum += sample * sample;
    }
    powers[frame] = sum / frameSize;
    peakDb = Math.max(peakDb, toDb(sum / frameSize));
  }

  if (frameCount === 0 || peakDb < SILENCE_FLOOR_DB) {
    return { gainDb: 0, silences: [] };
  }

  let speechPower = 0;
  let speechFrames = 0;
  for (const power of powers) {
    if (toDb(power) > peakDb - SPEECH_RANGE_DB) {
      speechPower += power;
      speechFrames += 1;
    }
  }
  const speechDb = toDb(speechPower / speechFrames);
  const gainDb = clamp(TARGET_DB - speechDb, -MAX_CUT_DB, MAX_BOOST_DB);

  const thresholdDb = clamp(
    speechDb - SILENCE_BELOW_SPEECH_DB,
    SILENCE_FLOOR_DB,
    SILENCE_CEILING_DB
  );
  const silences: Array<Silence> = [];
  let runStart: number | undefined;
  for (let frame = 0; frame <= frameCount; frame += 1) {
    const isSilent =
      frame < frameCount && toDb(powers[frame] ?? 0) < thresholdDb;
    if (isSilent) {
      runStart ??= frame;
      continue;
    }
    if (runStart !== undefined) {
      const start = runStart * frameSeconds;
      const end = frame * frameSeconds;
      if (end - start >= MIN_SILENCE_SECONDS) {
        silences.push({ start: start + KEEP_SECONDS, end: end - KEEP_SECONDS });
      }
      runStart = undefined;
    }
  }

  return { gainDb, silences };
}
