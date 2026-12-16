// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { STORAGE_KEY_DEFAULTS } from '../types/StorageKeys.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import { createLogger } from '../logging/log.std.ts';
import * as Errors from '../types/errors.std.ts';
import { drop } from '../util/drop.std.ts';
import { globalMessageAudio } from './globalMessageAudio.std.ts';
import type {
  Silence,
  VoiceNoteAnalysis,
} from '../util/voiceNoteAnalysis.std.ts';
import { analyzeVoiceNote } from '../util/voiceNoteAnalysis.std.ts';

const log = createLogger('voiceNoteEnhancer');

// Speech doesn't need more for level and pause detection, and it keeps the
// decoded copy small
const ANALYSIS_SAMPLE_RATE = 8000;
const MAX_ANALYSIS_BYTES = 8 * 1024 * 1024;
const MAX_CACHED = 10;
const SKIP_CHECK_MS = 50;

async function analyze(url: string): Promise<VoiceNoteAnalysis | undefined> {
  const response = await fetch(url);
  const raw = await response.arrayBuffer();
  if (raw.byteLength > MAX_ANALYSIS_BYTES) {
    return undefined;
  }

  const context = new OfflineAudioContext(1, 1, ANALYSIS_SAMPLE_RATE);
  const buffer = await context.decodeAudioData(raw);
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      mono[i] = (mono[i] ?? 0) + (data[i] ?? 0) / buffer.numberOfChannels;
    }
  }
  return analyzeVoiceNote(mono, buffer.sampleRate);
}

/**
 * Skips long pauses and evens out loudness while voice messages play. Audio
 * is analyzed and processed locally with Web Audio; nothing is stored beyond
 * a small in-memory cache.
 *
 * Once the audio element has been routed through Web Audio it stays that
 * way, so with both settings off the graph is just source → destination.
 */
class VoiceNoteEnhancer {
  #audio: HTMLAudioElement | undefined;
  #context: AudioContext | undefined;
  #source: MediaElementAudioSourceNode | undefined;
  #gain: GainNode | undefined;

  #url: string | undefined;
  #silences: ReadonlyArray<Silence> = [];
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #cache = new Map<string, Promise<VoiceNoteAnalysis | undefined>>();

  /** Must run before the element's `src` changes (CORS mode is set here). */
  prepare(url: string): void {
    const skipSilence = itemStorage.get(
      'noise-voice-skip-silence',
      STORAGE_KEY_DEFAULTS['noise-voice-skip-silence']
    );
    const evenLoudness = itemStorage.get(
      'noise-voice-even-loudness',
      STORAGE_KEY_DEFAULTS['noise-voice-even-loudness']
    );

    this.#url = url;
    this.#silences = [];

    if (!skipSilence && !evenLoudness && !this.#source) {
      return;
    }

    try {
      this.#ensureGraph();
    } catch (error) {
      log.error('Failed to set up Web Audio', Errors.toLogFormat(error));
      return;
    }
    this.#route(evenLoudness);

    if (!skipSilence && !evenLoudness) {
      return;
    }
    drop(this.#apply(url, { skipSilence, evenLoudness }));
  }

  #ensureGraph(): void {
    if (this.#audio) {
      return;
    }
    const audio = globalMessageAudio.element;
    // Attachment URLs are another origin; without CORS mode Web Audio would
    // only get silence from the element. fetch() of the same URLs works.
    audio.crossOrigin = 'anonymous';

    const context = new AudioContext();
    const source = context.createMediaElementSource(audio);

    const gain = context.createGain();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -28;
    compressor.knee.value = 6;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.2;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.05;
    gain.connect(compressor).connect(limiter).connect(context.destination);

    audio.addEventListener('play', () => {
      drop(context.resume());
      this.#startSkipping();
    });
    audio.addEventListener('pause', () => this.#stopSkipping());
    audio.addEventListener('ended', () => this.#stopSkipping());

    this.#audio = audio;
    this.#context = context;
    this.#source = source;
    this.#gain = gain;
  }

  #route(evenLoudness: boolean): void {
    const source = this.#source;
    const context = this.#context;
    const gain = this.#gain;
    if (!source || !context || !gain) {
      return;
    }
    source.disconnect();
    // Setting `value` is ignored while the last note's ramp is scheduled
    gain.gain.cancelScheduledValues(0);
    gain.gain.setValueAtTime(1, context.currentTime);
    source.connect(evenLoudness ? gain : context.destination);
  }

  async #apply(
    url: string,
    {
      skipSilence,
      evenLoudness,
    }: { skipSilence: boolean; evenLoudness: boolean }
  ): Promise<void> {
    let pending = this.#cache.get(url);
    if (!pending) {
      pending = analyze(url);
      this.#cache.set(url, pending);
      if (this.#cache.size > MAX_CACHED) {
        const oldest = this.#cache.keys().next().value;
        if (oldest !== undefined) {
          this.#cache.delete(oldest);
        }
      }
    }

    let analysis: VoiceNoteAnalysis | undefined;
    try {
      analysis = await pending;
    } catch (error) {
      this.#cache.delete(url);
      log.warn('Failed to analyze voice note', Errors.toLogFormat(error));
      return;
    }
    if (!analysis || this.#url !== url) {
      return;
    }

    if (evenLoudness && this.#gain && this.#context) {
      this.#gain.gain.setTargetAtTime(
        10 ** (analysis.gainDb / 20),
        this.#context.currentTime,
        0.05
      );
    }
    if (skipSilence) {
      this.#silences = analysis.silences;
      if (this.#audio && !this.#audio.paused) {
        this.#startSkipping();
      }
    }
  }

  #startSkipping(): void {
    if (this.#timer !== undefined || !this.#silences.length) {
      return;
    }
    this.#timer = setInterval(() => this.#skip(), SKIP_CHECK_MS);
  }

  #stopSkipping(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  #skip(): void {
    const audio = this.#audio;
    if (!audio || audio.paused || !this.#silences.length) {
      this.#stopSkipping();
      return;
    }
    const time = audio.currentTime;
    const silence = this.#silences.find(
      ({ start, end }) => time >= start && time < end
    );
    if (silence) {
      audio.currentTime = silence.end;
    }
  }
}

export const voiceNoteEnhancer = new VoiceNoteEnhancer();
