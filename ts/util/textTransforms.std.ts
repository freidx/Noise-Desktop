// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { DAY, HOUR, MINUTE, SECOND, WEEK } from './durations/constants.std.ts';

/** Pairs up the characters of two strings, which may contain astral ones. */
function zipMap(from: string, to: string): Map<string, string> {
  const keys = Array.from(from);
  const values = Array.from(to);
  if (keys.length !== values.length) {
    throw new Error('zipMap: lengths differ');
  }
  return new Map(keys.map((key, index) => [key, values[index] ?? key]));
}

const MORSE: ReadonlyMap<string, string> = new Map([
  ['A', '.-'],
  ['B', '-...'],
  ['C', '-.-.'],
  ['D', '-..'],
  ['E', '.'],
  ['F', '..-.'],
  ['G', '--.'],
  ['H', '....'],
  ['I', '..'],
  ['J', '.---'],
  ['K', '-.-'],
  ['L', '.-..'],
  ['M', '--'],
  ['N', '-.'],
  ['O', '---'],
  ['P', '.--.'],
  ['Q', '--.-'],
  ['R', '.-.'],
  ['S', '...'],
  ['T', '-'],
  ['U', '..-'],
  ['V', '...-'],
  ['W', '.--'],
  ['X', '-..-'],
  ['Y', '-.--'],
  ['Z', '--..'],
  ['0', '-----'],
  ['1', '.----'],
  ['2', '..---'],
  ['3', '...--'],
  ['4', '....-'],
  ['5', '.....'],
  ['6', '-....'],
  ['7', '--...'],
  ['8', '---..'],
  ['9', '----.'],
  ['.', '.-.-.-'],
  [',', '--..--'],
  ['?', '..--..'],
  ["'", '.----.'],
  ['!', '-.-.--'],
  ['/', '-..-.'],
  ['(', '-.--.'],
  [')', '-.--.-'],
  ['&', '.-...'],
  [':', '---...'],
  [';', '-.-.-.'],
  ['=', '-...-'],
  ['+', '.-.-.'],
  ['-', '-....-'],
  ['_', '..--.-'],
  ['"', '.-..-.'],
  ['$', '...-..-'],
  ['@', '.--.-.'],
]);

const FROM_MORSE: ReadonlyMap<string, string> = new Map(
  [...MORSE].map(([letter, code]) => [code, letter])
);

/** Letters are separated by spaces and words by ` / `. */
export function toMorse(text: string): string {
  return text
    .trim()
    .toUpperCase()
    .split(/\s+/)
    .map(word =>
      Array.from(word, char => {
        const code = MORSE.get(char);
        if (code == null) {
          throw new Error(`No Morse code for ${char}`);
        }
        return code;
      }).join(' ')
    )
    .join(' / ');
}

/** Also accepts `·`, `•` and dash look-alikes, and `|` between words. */
export function fromMorse(text: string): string {
  return text
    .replace(/[·•]/g, '.')
    .replace(/[−–—_]/g, '-')
    .trim()
    .split(/\s*[/|]\s*/)
    .map(word =>
      word
        .split(/\s+/)
        .filter(Boolean)
        .map(code => {
          const letter = FROM_MORSE.get(code);
          if (letter == null) {
            throw new Error(`Not a Morse letter: ${code}`);
          }
          return letter;
        })
        .join('')
    )
    .join(' ');
}

const UPSIDE_DOWN = zipMap(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,\'"?!()[]{}<>_&;',
  "ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz∀ꓭƆꓷƎℲ⅁HIſꓘ˥WNOԀΌꓤS⊥∩ΛMX⅄ZƖᄅƐㄣϛ9ㄥ860˙',„¿¡)(][}{><‾⅋؛"
);

/** Flips text so it reads upside down: mirrored letters in reverse order. */
export function toUpsideDown(text: string): string {
  return Array.from(text, char => UPSIDE_DOWN.get(char) ?? char)
    .reverse()
    .join('');
}

// Unicode has no superscript q, so it borrows a look-alike
const SUPERSCRIPT = zipMap(
  'abcdefghijklmnopqrstuvwxyz0123456789+-=()',
  'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖᑫʳˢᵗᵘᵛʷˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾'
);

/** Superscript letters. Most capitals have none, so it lowercases first. */
export function toSuperscript(text: string): string {
  return Array.from(
    text.toLowerCase(),
    char => SUPERSCRIPT.get(char) ?? char
  ).join('');
}

/** Fullwidth forms of printable ASCII, with an ideographic space. */
export function toFullwidth(text: string): string {
  return text.replace(/[!-~ ]/g, char =>
    char === ' ' ? '　' : String.fromCharCode(char.charCodeAt(0) + 0xfee0)
  );
}

const DURATION_UNITS: ReadonlyArray<[RegExp, number]> = [
  [/^(?:s|secs?|seconds?)$/, SECOND],
  [/^(?:m|mins?|minutes?)$/, MINUTE],
  [/^(?:h|hrs?|hours?)$/, HOUR],
  [/^(?:d|days?)$/, DAY],
  [/^(?:w|wks?|weeks?)$/, WEEK],
];

/** Parses `30s`, `10m`, `8h`, `1d`, `2w` (or `2 weeks`) into milliseconds. */
export function parseDuration(text: string): number | undefined {
  const match = text
    .trim()
    .toLowerCase()
    .match(/^(\d+)\s*([a-z]+)$/);
  if (!match) {
    return undefined;
  }
  const [, amount = '', unit = ''] = match;
  const scale = DURATION_UNITS.find(([pattern]) => pattern.test(unit))?.[1];
  const duration = Number(amount) * (scale ?? 0);
  return Number.isSafeInteger(duration) && duration > 0 ? duration : undefined;
}

export function rot13(text: string): string {
  return text.replace(/[a-z]/gi, letter => {
    const base = letter <= 'Z' ? 65 : 97;
    return String.fromCharCode(
      ((letter.charCodeAt(0) - base + 13) % 26) + base
    );
  });
}

function decodeUtf8(bytes: Uint8Array<ArrayBuffer>): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}

export function fromBase64(text: string): string {
  // Also accepts the URL-safe alphabet and missing padding
  const normalized = text
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const binary = atob(
    normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  );
  return decodeUtf8(Uint8Array.from(binary, char => char.charCodeAt(0)));
}

export function toHex(text: string): string {
  return Array.from(new TextEncoder().encode(text), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

export function fromHex(text: string): string {
  const hex = text.replace(/\s+|0x/gi, '');
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) {
    throw new Error('Not a hex string');
  }
  const pairs = hex.match(/../g) ?? [];
  return decodeUtf8(Uint8Array.from(pairs, pair => parseInt(pair, 16)));
}

/** Lowercase hex SHA-256 of the UTF-8 text. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text)
  );
  return Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}
