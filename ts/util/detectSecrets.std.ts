// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { getBip39Words } from './bip39Words.std.ts';
import { isValidNumber } from '../types/PhoneNumber.std.ts';

export type SecretKind =
  | 'private-key'
  | 'access-token'
  | 'recovery-phrase'
  | 'card-number'
  | 'password'
  | 'secret-link'
  | 'email-address'
  | 'phone-number';

export type DetectSecretsOptions = Readonly<{
  /** Also report email addresses and phone numbers */
  includeContactInfo?: boolean;
  /** For phone numbers written without a country code */
  regionCode?: string;
}>;

const PRIVATE_KEYS = [
  // PEM, OpenSSH and PGP: "RSA PRIVATE KEY", "PGP PRIVATE KEY BLOCK", …
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/,
  /\bAGE-SECRET-KEY-1[0-9A-Z]{58}\b/,
  // WireGuard config line
  /\bPrivateKey\s*=\s*[A-Za-z0-9+/]{42,43}=/,
  // BIP-32 extended private key
  /\b[xyzt]prv[1-9A-HJ-NP-Za-km-z]{100,}/,
];

const ACCESS_TOKENS = [
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{50,}\b/,
  /\bglpat-[A-Za-z0-9_-]{20,}/, // GitLab
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/, // Anthropic, OpenAI
  /\b[sr]k_live_[A-Za-z0-9]{20,}\b/, // Stripe
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, // AWS
  /\bAIza[A-Za-z0-9_-]{35}\b/, // Google
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/, // Slack
  /\bnpm_[A-Za-z0-9]{36}\b/,
  /\bhf_[A-Za-z0-9]{30,}\b/, // Hugging Face
  /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/, // Telegram bot
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, // JWT
];

const PASSWORD = /\b(?:password|passwd|passcode|pwd)\s*[:=]\s*\S{3,}/i;

const LINK = /\bhttps?:\/\/[^\s<>"]+/gi;

const SECRET_PARAM =
  /^(?:(?:access|auth|id|refresh|reset|session)_?token|token|auth|code_verifier|(?:api|access|secret)_?key|key|password|passwd|pwd|secret|signature|sig|sessionid|sid)$/i;

const WEBHOOKS = [
  { host: /(?:^|\.)discord(?:app)?\.com$/, path: /^\/api\/webhooks\// },
  { host: /^hooks\.slack\.com$/, path: /^\/services\// },
];

// Recovery phrases are 12 to 24 words; numbering like "1." or "3)" is skipped
const MIN_PHRASE_WORDS = 12;
const LIST_NUMBER = /^\d{1,2}[.):]?$/;

const CARD_CANDIDATE = /\b\d(?:[ -]?\d){12,18}\b/g;

// The lookbehind makes matching linear: without it, a long run of letters
// with no @ is rescanned from every position
const EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

const PHONE_CANDIDATE = /(?<![\w+])\+?\(?\d[\d ().-]{5,18}\d(?!\w)/g;
// Also when followed by a time, e.g. "2026-12-10 15:30"
const DATE = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})(?!\d)/;

export function detectSecrets(
  text: string,
  { includeContactInfo = false, regionCode }: DetectSecretsOptions = {}
): ReadonlyArray<SecretKind> {
  const found = new Set<SecretKind>();

  if (PRIVATE_KEYS.some(pattern => pattern.test(text))) {
    found.add('private-key');
  }
  if (ACCESS_TOKENS.some(pattern => pattern.test(text))) {
    found.add('access-token');
  }
  if (hasRecoveryPhrase(text)) {
    found.add('recovery-phrase');
  }
  if (hasCardNumber(text)) {
    found.add('card-number');
  }
  if (PASSWORD.test(text)) {
    found.add('password');
  }
  if (hasSecretLink(text)) {
    found.add('secret-link');
  }
  if (includeContactInfo && EMAIL.test(text)) {
    found.add('email-address');
  }
  if (includeContactInfo && hasPhoneNumber(text, regionCode)) {
    found.add('phone-number');
  }

  return [...found];
}

function hasPhoneNumber(text: string, regionCode: string | undefined): boolean {
  for (const [candidate] of text.matchAll(PHONE_CANDIDATE)) {
    const digits = candidate.replace(/\D/g, '');
    if (
      digits.length < 7 ||
      digits.length > 15 ||
      DATE.test(candidate) ||
      (hasCardPrefix(digits) && passesLuhn(digits))
    ) {
      continue;
    }
    if (isValidNumber(candidate, { regionCode })) {
      return true;
    }
  }
  return false;
}

function hasRecoveryPhrase(text: string): boolean {
  const words = getBip39Words();
  let run = 0;
  for (const token of text.toLowerCase().split(/[\s,;]+/)) {
    if (token === '' || LIST_NUMBER.test(token)) {
      continue;
    }
    if (words.has(token)) {
      run += 1;
      if (run >= MIN_PHRASE_WORDS) {
        return true;
      }
    } else {
      run = 0;
    }
  }
  return false;
}

function hasCardNumber(text: string): boolean {
  for (const [candidate] of text.matchAll(CARD_CANDIDATE)) {
    const digits = candidate.replace(/\D/g, '');
    if (hasCardPrefix(digits) && passesLuhn(digits)) {
      return true;
    }
  }
  return false;
}

function hasCardPrefix(digits: string): boolean {
  const { length } = digits;
  return (
    // Visa
    (digits.startsWith('4') && (length === 16 || length === 19)) ||
    // Mastercard
    (/^(?:5[1-5]|2[2-7])/.test(digits) && length === 16) ||
    // American Express
    (/^3[47]/.test(digits) && length === 15) ||
    // Discover, UnionPay, Maestro
    (/^(?:6011|65|62|6[7-9])/.test(digits) && length >= 16)
  );
}

export function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

function hasSecretLink(text: string): boolean {
  for (const [candidate] of text.matchAll(LINK)) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      continue;
    }
    if (url.password) {
      return true;
    }
    if (
      WEBHOOKS.some(
        ({ host, path }) => host.test(url.hostname) && path.test(url.pathname)
      )
    ) {
      return true;
    }
    // Fragments carry tokens too, e.g. OAuth implicit flow
    const fragment = new URLSearchParams(url.hash.slice(1));
    for (const params of [url.searchParams, fragment]) {
      for (const [name, value] of params) {
        if (SECRET_PARAM.test(name) && value.length >= 8) {
          return true;
        }
      }
    }
  }
  return false;
}
