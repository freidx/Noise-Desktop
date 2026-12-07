// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import LinkifyIt from 'linkify-it';

import type { BodyRange } from '../types/BodyRange.std.ts';

const linkify = new LinkifyIt();

// Parameters removed from every URL.
const GLOBAL_PARAMS = new Set([
  '_ga',
  '_gl',
  '_hsenc',
  '_hsmi',
  '_openstat',
  'dclid',
  'fbclid',
  'gbraid',
  'gclid',
  'gclsrc',
  'hsctatracking',
  'igsh',
  'igshid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  'mkt_tok',
  'msclkid',
  'oly_anon_id',
  'oly_enc_id',
  'rb_clickid',
  's_cid',
  'srsltid',
  'ttclid',
  'twclid',
  'vero_id',
  'wbraid',
  'wickedid',
  'yclid',
]);

const GLOBAL_PREFIXES = ['utm_', '__hs', 'pk_', 'mtm_'];

// Parameters that are only tracking on specific sites, since the same name
// can be meaningful elsewhere.
const SITE_PARAMS: ReadonlyArray<{
  hosts: ReadonlyArray<string>;
  params: ReadonlySet<string>;
  prefixes?: ReadonlyArray<string>;
}> = [
  {
    hosts: ['youtube.com', 'youtu.be', 'music.youtube.com'],
    params: new Set(['si', 'feature', 'pp']),
  },
  { hosts: ['spotify.com'], params: new Set(['si', 'context']) },
  { hosts: ['twitter.com', 'x.com'], params: new Set(['s', 't', 'ref_src']) },
  { hosts: ['instagram.com'], params: new Set(['igsh', 'img_index']) },
  { hosts: ['tiktok.com'], params: new Set(['_r', '_t', 'is_from_webapp']) },
  {
    hosts: ['linkedin.com'],
    params: new Set(['trk', 'trackingid', 'lipi', 'refid']),
  },
  { hosts: ['reddit.com'], params: new Set(['share_id', 'ref', 'ref_source']) },
  {
    hosts: ['amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.com.au'],
    params: new Set(['ref', 'ref_', 'crid', 'sprefix', 'qid', 'sr', 'psc']),
    prefixes: ['pd_rd_', 'pf_rd_'],
  },
  { hosts: ['facebook.com'], params: new Set(['mibextid', 'sfnsn']) },
];

function hostMatches(host: string, candidates: ReadonlyArray<string>) {
  return candidates.some(
    candidate => host === candidate || host.endsWith(`.${candidate}`)
  );
}

function isTrackingParam(host: string, rawKey: string): boolean {
  let key: string;
  try {
    key = decodeURIComponent(rawKey).toLowerCase();
  } catch {
    key = rawKey.toLowerCase();
  }

  if (GLOBAL_PARAMS.has(key)) {
    return true;
  }
  if (GLOBAL_PREFIXES.some(prefix => key.startsWith(prefix))) {
    return true;
  }

  return SITE_PARAMS.some(
    ({ hosts, params, prefixes }) =>
      hostMatches(host, hosts) &&
      (params.has(key) ||
        (prefixes?.some(prefix => key.startsWith(prefix)) ?? false))
  );
}

/**
 * Removes tracking parameters from a single URL while keeping the rest of the
 * string byte-for-byte identical (no re-encoding or normalisation).
 */
export function stripTrackingParamsFromUrl(url: string): string {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
  let host: string;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return url;
    }
    host = parsed.hostname.toLowerCase();
  } catch {
    return url;
  }

  const hashIndex = url.indexOf('#');
  const beforeHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);

  const queryIndex = beforeHash.indexOf('?');
  if (queryIndex === -1) {
    return url;
  }

  const base = beforeHash.slice(0, queryIndex);
  const query = beforeHash.slice(queryIndex + 1);
  const pairs = query.split('&');
  const kept = pairs.filter(pair => {
    if (pair === '') {
      return false;
    }
    const key = pair.split('=', 1)[0] ?? '';
    return !isTrackingParam(host, key);
  });

  if (kept.length === pairs.length) {
    return url;
  }

  return kept.length ? `${base}?${kept.join('&')}${hash}` : `${base}${hash}`;
}

type Replacement = { start: number; end: number; text: string };

function shiftRanges<T extends object>(
  ranges: ReadonlyArray<BodyRange<T>>,
  replacements: ReadonlyArray<Replacement>
): Array<BodyRange<T>> {
  return ranges.map(range => {
    let start = range.start;
    let end = range.start + range.length;

    // Walk replacements from last to first so earlier offsets stay valid
    for (let i = replacements.length - 1; i >= 0; i -= 1) {
      // oxlint-disable-next-line typescript/no-non-null-assertion
      const r = replacements[i]!;
      const delta = r.text.length - (r.end - r.start);
      const mapOffset = (offset: number) => {
        if (offset <= r.start) {
          return offset;
        }
        if (offset >= r.end) {
          return offset + delta;
        }
        // Inside the replaced URL: clamp to its new end
        return Math.min(offset, r.start + r.text.length);
      };
      start = mapOffset(start);
      end = mapOffset(end);
    }

    return { ...range, start, length: Math.max(0, end - start) };
  });
}

/**
 * Strips tracking parameters from every link in `text`, adjusting body range
 * offsets (mentions, formatting) to match the new text.
 */
export function stripTrackingParams<T extends object>(
  text: string,
  bodyRanges?: ReadonlyArray<BodyRange<T>>
): { text: string; bodyRanges: ReadonlyArray<BodyRange<T>> | undefined } {
  const matches = linkify.match(text) ?? [];
  const replacements: Array<Replacement> = [];

  for (const match of matches) {
    if (match.schema !== '' && !/^https?:$/i.test(match.schema)) {
      continue;
    }
    const cleaned = stripTrackingParamsFromUrl(match.raw);
    if (cleaned !== match.raw) {
      replacements.push({
        start: match.index,
        end: match.lastIndex,
        text: cleaned,
      });
    }
  }

  if (!replacements.length) {
    return { text, bodyRanges };
  }

  let result = '';
  let cursor = 0;
  for (const { start, end, text: replacement } of replacements) {
    result += text.slice(cursor, start) + replacement;
    cursor = end;
  }
  result += text.slice(cursor);

  return {
    text: result,
    bodyRanges: bodyRanges ? shiftRanges(bodyRanges, replacements) : undefined,
  };
}
