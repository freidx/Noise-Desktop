// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';

import { detectSecrets, passesLuhn } from '../../util/detectSecrets.std.ts';

describe('detectSecrets', () => {
  it('finds nothing in ordinary messages', () => {
    for (const text of [
      '',
      'See you at 7, bring the cake!',
      'My number is +49 151 23456789',
      'Order 1234 5678 9012 3456 has shipped',
      'The password is in the usual place',
      'https://example.com/watch?v=dQw4w9WgXcQ&t=42',
      'This is a long sentence about the weather and why we should all go outside today',
    ]) {
      assert.deepEqual(detectSecrets(text), [], text);
    }
  });

  it('finds private keys', () => {
    for (const text of [
      '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA',
      '-----BEGIN PRIVATE KEY-----',
      '-----BEGIN PGP PRIVATE KEY BLOCK-----',
      `[Interface]\nPrivateKey = ${'A'.repeat(43)}=`,
      `AGE-SECRET-KEY-1${'Q'.repeat(58)}`,
    ]) {
      assert.deepEqual(detectSecrets(text), ['private-key'], text);
    }
    assert.deepEqual(detectSecrets('-----BEGIN PUBLIC KEY-----'), []);
  });

  it('finds access tokens', () => {
    for (const text of [
      `token: ghp_${'a1B2'.repeat(9)}`,
      `sk-ant-api03-${'x'.repeat(40)}`,
      'AKIAIOSFODNN7EXAMPLE',
      `AIza${'b'.repeat(35)}`,
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    ]) {
      assert.deepEqual(detectSecrets(text), ['access-token'], text);
    }
  });

  it('finds recovery phrases, numbered or not', () => {
    const phrase =
      'abandon ability able about above absent absorb abstract absurd abuse access accident';
    assert.deepEqual(detectSecrets(phrase), ['recovery-phrase']);
    const numbered = phrase
      .split(' ')
      .map((word, i) => `${i + 1}. ${word}`)
      .join('\n');
    assert.deepEqual(detectSecrets(numbered), ['recovery-phrase']);
    const short = phrase.split(' ').slice(0, 11).join(' ');
    assert.deepEqual(detectSecrets(short), []);
  });

  it('finds card numbers that pass the Luhn check', () => {
    assert.deepEqual(detectSecrets('4111 1111 1111 1111'), ['card-number']);
    assert.deepEqual(detectSecrets('card 5500-0000-0000-0004 exp 12/29'), [
      'card-number',
    ]);
    assert.deepEqual(detectSecrets('378282246310005'), ['card-number']);
    assert.deepEqual(detectSecrets('4111 1111 1111 1112'), []);
  });

  it('finds passwords written as key and value', () => {
    assert.deepEqual(detectSecrets('wifi password: hunter22'), ['password']);
    assert.deepEqual(detectSecrets('pwd=s3cret!'), ['password']);
  });

  it('finds links that carry secrets', () => {
    for (const text of [
      'https://example.com/reset?token=abcdef123456',
      'https://user:hunter22@example.com/',
      'https://app.example.com/cb#access_token=abcdefgh1234',
      `https://discord.com/api/webhooks/123/${'z'.repeat(20)}`,
      'https://example.com/file?X-Amz-Signature=0123456789abcdef&sig=0123456789',
    ]) {
      assert.deepEqual(detectSecrets(text), ['secret-link'], text);
    }
    assert.deepEqual(detectSecrets('https://example.com/?token=short'), []);
  });

  it('reports each kind once', () => {
    assert.deepEqual(
      detectSecrets('password: one123 and password: two456, 4111111111111111'),
      ['card-number', 'password']
    );
  });
});

describe('detectSecrets with contact info', () => {
  const options = { includeContactInfo: true, regionCode: 'DE' };

  it('only reports contact info when asked to', () => {
    assert.deepEqual(detectSecrets('mail me at alice@example.org'), []);
    assert.deepEqual(detectSecrets('call +1 415 555 2671'), []);
  });

  it('finds email addresses', () => {
    assert.deepEqual(detectSecrets('mail me at alice@example.org', options), [
      'email-address',
    ]);
  });

  it('finds phone numbers, with or without a country code', () => {
    for (const text of [
      'call +1 (415) 555-2671',
      'my number is +49 151 23456789',
      'ring 0151 23456789',
    ]) {
      assert.deepEqual(detectSecrets(text, options), ['phone-number'], text);
    }
  });

  it('ignores dates, short numbers and card numbers', () => {
    for (const text of [
      'see you on 2026-12-10',
      'meet 10.12.2026',
      'meet 2026-12-10 15:30',
      'meet 10.12.2026 15:30',
      'order 12345 shipped',
      'it costs 1,299.00',
    ]) {
      assert.deepEqual(detectSecrets(text, options), [], text);
    }
    assert.deepEqual(detectSecrets('4111 1111 1111 1111', options), [
      'card-number',
    ]);
  });
});

describe('detectSecrets on long input', () => {
  it('stays fast without spaces', () => {
    const options = { includeContactInfo: true, regionCode: 'DE' };
    for (const text of ['a'.repeat(65536), '1'.repeat(65536)]) {
      const start = Date.now();
      detectSecrets(text, options);
      assert.isBelow(Date.now() - start, 500);
    }
  });
});

describe('passesLuhn', () => {
  it('validates check digits', () => {
    assert.isTrue(passesLuhn('79927398713'));
    assert.isFalse(passesLuhn('79927398710'));
  });
});
