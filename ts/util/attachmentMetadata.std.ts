// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

// Reads the metadata embedded in an attachment so the composer can show what
// it carries before it's sent. Parsing is best-effort and never throws: a
// malformed section is skipped and the rest of the file is still inspected.

export type AttachmentMetadataCategory =
  | 'location'
  | 'device'
  | 'time'
  | 'people'
  | 'software'
  | 'other';

export type AttachmentMetadataField = Readonly<{
  category: AttachmentMetadataCategory;
  // Container the value was found in, e.g. "EXIF", "XMP", "PDF"
  source: string;
  // Tag name as written by the spec, e.g. "DateTimeOriginal"
  name: string;
  value: string;
}>;

// What happens to the metadata when the attachment is sent:
// - removed: the file is re-encoded, which drops all of it
// - removedIfConverted: videos are converted on send, but the original goes
//   out with its metadata if conversion fails
// - kept: the file is sent byte-for-byte
export type AttachmentMetadataOutcome =
  | 'removed'
  | 'removedIfConverted'
  | 'kept';

export type AttachmentMetadataReport = Readonly<{
  outcome: AttachmentMetadataOutcome;
  fields: ReadonlyArray<AttachmentMetadataField>;
  // Technical tags (exposure, color, lens settings, ...) that aren't listed
  otherTagCount: number;
}>;

export type ByteSource = Readonly<{
  size: number;
  read: (start: number, end: number) => Promise<Uint8Array<ArrayBuffer>>;
}>;

export function byteSourceFromBytes(
  bytes: Uint8Array<ArrayBuffer>
): ByteSource {
  return {
    size: bytes.byteLength,
    read: async (start, end) => bytes.subarray(start, end),
  };
}

export function byteSourceFromBlob(blob: Blob): ByteSource {
  return {
    size: blob.size,
    read: async (start, end) =>
      new Uint8Array(await blob.slice(start, end).arrayBuffer()),
  };
}

export function hasAttachmentMetadata(
  report: AttachmentMetadataReport | undefined
): report is AttachmentMetadataReport {
  return (
    report != null && (report.fields.length > 0 || report.otherTagCount > 0)
  );
}

const MiB = 1024 * 1024;
// How much of a file is scanned for formats that need a linear read
const SCAN_LIMIT = 16 * MiB;
const MAX_MOOV_SIZE = 32 * MiB;
const MAX_INFLATED_SIZE = 4 * MiB;
const MAX_VALUE_LENGTH = 500;

type Collector = {
  fields: Array<AttachmentMetadataField>;
  seen: Set<string>;
  // Tags that aren't listed individually, only counted
  otherTags: Array<string>;
};

function add(
  out: Collector,
  category: AttachmentMetadataCategory,
  source: string,
  name: string,
  rawValue: string
): void {
  let value = rawValue.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
  if (!value) {
    return;
  }
  if (value.length > MAX_VALUE_LENGTH) {
    value = `${value.slice(0, MAX_VALUE_LENGTH)}…`;
  }
  const key = `${source}\n${name}\n${value}`;
  if (out.seen.has(key)) {
    return;
  }
  out.seen.add(key);
  out.fields.push({ category, source, name, value });
}

function attempt(fn: () => void): void {
  try {
    fn();
  } catch {
    // Malformed section, skip it
  }
}

async function attemptAsync(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch {
    // Malformed section, skip it
  }
}

export async function readAttachmentMetadata(
  source: ByteSource
): Promise<Omit<AttachmentMetadataReport, 'outcome'>> {
  const out: Collector = { fields: [], seen: new Set(), otherTags: [] };

  await attemptAsync(async () => {
    const head = await source.read(0, Math.min(source.size, SCAN_LIMIT));
    const format = sniffFormat(head);

    switch (format) {
      case 'jpeg':
        attempt(() => parseJpeg(head, out));
        break;
      case 'png':
        await parsePng(head, out);
        break;
      case 'webp':
        attempt(() => parseWebp(head, out));
        break;
      case 'gif':
        attempt(() => parseGif(head, out));
        break;
      case 'tiff':
        attempt(() => parseTiff(head, 'EXIF', out));
        break;
      case 'pdf':
        await parsePdf(source, head, out);
        break;
      case 'isobmff':
        await parseIsoBmff(source, out);
        // HEIF stores EXIF as an item in mdat
        attempt(() => scanForEmbeddedExif(head, out));
        break;
      case 'zip':
        await parseZip(source, out);
        break;
      default:
        attempt(() => scanForEmbeddedExif(head, out));
        attempt(() => scanForXmp(head, out));
        break;
    }
  });

  return { fields: out.fields, otherTagCount: out.otherTags.length };
}

// Byte helpers

const utf8 = new TextDecoder('utf-8');
const latin1 = new TextDecoder('latin1');

function ascii(
  bytes: Uint8Array<ArrayBuffer>,
  start: number,
  length: number
): string {
  return latin1.decode(bytes.subarray(start, start + length));
}

function startsWith(
  bytes: Uint8Array<ArrayBuffer>,
  offset: number,
  text: string
): boolean {
  if (offset + text.length > bytes.length) {
    return false;
  }
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function indexOf(
  bytes: Uint8Array<ArrayBuffer>,
  text: string,
  from = 0
): number {
  const first = text.charCodeAt(0);
  for (
    let i = bytes.indexOf(first, from);
    i !== -1;
    i = bytes.indexOf(first, i + 1)
  ) {
    if (startsWith(bytes, i, text)) {
      return i;
    }
  }
  return -1;
}

function view(bytes: Uint8Array<ArrayBuffer>): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

async function inflate(
  data: Uint8Array<ArrayBuffer>,
  format: 'deflate' | 'deflate-raw'
): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const chunks: Array<Uint8Array<ArrayBuffer>> = [];
  let total = 0;
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > MAX_INFLATED_SIZE) {
        throw new Error('inflate: output too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

// Format detection

type Format =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'tiff'
  | 'pdf'
  | 'isobmff'
  | 'zip'
  | 'unknown';

const ISOBMFF_FIRST_BOXES = new Set([
  'ftyp',
  'moov',
  'mdat',
  'wide',
  'free',
  'skip',
  'pnot',
]);

function sniffFormat(head: Uint8Array<ArrayBuffer>): Format {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'jpeg';
  }
  if (startsWith(head, 0, '\x89PNG\r\n\x1a\n')) {
    return 'png';
  }
  if (startsWith(head, 0, 'RIFF') && startsWith(head, 8, 'WEBP')) {
    return 'webp';
  }
  if (startsWith(head, 0, 'GIF8')) {
    return 'gif';
  }
  if (startsWith(head, 0, 'II*\0') || startsWith(head, 0, 'MM\0*')) {
    return 'tiff';
  }
  if (startsWith(head, 0, 'PK\x03\x04')) {
    return 'zip';
  }
  if (head.length >= 8 && ISOBMFF_FIRST_BOXES.has(ascii(head, 4, 4))) {
    return 'isobmff';
  }
  const pdf = indexOf(head.subarray(0, 1024), '%PDF-');
  if (pdf !== -1) {
    return 'pdf';
  }
  return 'unknown';
}

// TIFF / EXIF

type TagInfo = Readonly<{
  name: string;
  category: AttachmentMetadataCategory;
}>;

const IFD0_TAGS = new Map<number, TagInfo>([
  [0x010e, { name: 'ImageDescription', category: 'other' }],
  [0x010f, { name: 'Make', category: 'device' }],
  [0x0110, { name: 'Model', category: 'device' }],
  [0x0131, { name: 'Software', category: 'software' }],
  [0x0132, { name: 'DateTime', category: 'time' }],
  [0x013b, { name: 'Artist', category: 'people' }],
  [0x013c, { name: 'HostComputer', category: 'device' }],
  [0x8298, { name: 'Copyright', category: 'people' }],
  [0x9c9b, { name: 'XPTitle', category: 'other' }],
  [0x9c9c, { name: 'XPComment', category: 'other' }],
  [0x9c9d, { name: 'XPAuthor', category: 'people' }],
  [0x9c9e, { name: 'XPKeywords', category: 'other' }],
  [0x9c9f, { name: 'XPSubject', category: 'other' }],
]);

const EXIF_TAGS = new Map<number, TagInfo>([
  [0x9003, { name: 'DateTimeOriginal', category: 'time' }],
  [0x9004, { name: 'DateTimeDigitized', category: 'time' }],
  [0x9010, { name: 'OffsetTime', category: 'time' }],
  [0x9011, { name: 'OffsetTimeOriginal', category: 'time' }],
  [0x9286, { name: 'UserComment', category: 'other' }],
  [0x927c, { name: 'MakerNote', category: 'device' }],
  [0xa420, { name: 'ImageUniqueID', category: 'other' }],
  [0xa430, { name: 'CameraOwnerName', category: 'people' }],
  [0xa431, { name: 'BodySerialNumber', category: 'device' }],
  [0xa433, { name: 'LensMake', category: 'device' }],
  [0xa434, { name: 'LensModel', category: 'device' }],
  [0xa435, { name: 'LensSerialNumber', category: 'device' }],
]);

// Tags that only describe the file's own structure
const STRUCTURAL_TAGS = new Set([
  0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0111, 0x0112, 0x0115, 0x0116,
  0x0117, 0x011a, 0x011b, 0x011c, 0x0128, 0x0201, 0x0202, 0x0213, 0x8769,
  0x8825, 0xa005, 0xa001, 0xa002, 0xa003,
]);

const TYPE_SIZES: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
};

type IfdEntry = Readonly<{
  type: number;
  count: number;
  valueOffset: number;
}>;

class TiffReader {
  readonly #view: DataView;
  readonly #le: boolean;

  readonly bytes: Uint8Array<ArrayBuffer>;

  constructor(bytes: Uint8Array<ArrayBuffer>) {
    this.bytes = bytes;
    this.#view = view(bytes);
    this.#le = bytes[0] === 0x49;
  }

  u16(offset: number): number {
    return this.#view.getUint16(offset, this.#le);
  }

  u32(offset: number): number {
    return this.#view.getUint32(offset, this.#le);
  }

  readIfd(offset: number): {
    entries: Map<number, IfdEntry>;
    next: number;
  } {
    const entries = new Map<number, IfdEntry>();
    const count = this.u16(offset);
    for (let i = 0; i < count; i += 1) {
      const entry = offset + 2 + i * 12;
      const type = this.u16(entry + 2);
      const valueCount = this.u32(entry + 4);
      const size = (TYPE_SIZES[type] ?? 1) * valueCount;
      entries.set(this.u16(entry), {
        type,
        count: valueCount,
        valueOffset: size <= 4 ? entry + 8 : this.u32(entry + 8),
      });
    }
    return { entries, next: this.u32(offset + 2 + count * 12) };
  }

  raw(entry: IfdEntry): Uint8Array<ArrayBuffer> {
    const size = (TYPE_SIZES[entry.type] ?? 1) * entry.count;
    if (entry.valueOffset + size > this.bytes.length) {
      throw new RangeError('TIFF value out of bounds');
    }
    return this.bytes.subarray(entry.valueOffset, entry.valueOffset + size);
  }

  string(entry: IfdEntry): string {
    return utf8.decode(this.raw(entry)).replace(/\0+$/, '');
  }

  numbers(entry: IfdEntry): Array<number> {
    // Throws when the count doesn't fit in the file, so a crafted count
    // can't make this loop billions of times
    this.raw(entry);
    const result = new Array<number>();
    const size = TYPE_SIZES[entry.type] ?? 1;
    for (let i = 0; i < entry.count; i += 1) {
      const at = entry.valueOffset + i * size;
      switch (entry.type) {
        case 1:
        case 7:
          result.push(this.bytes[at] ?? 0);
          break;
        case 3:
          result.push(this.u16(at));
          break;
        case 4:
          result.push(this.u32(at));
          break;
        case 5: {
          const denominator = this.u32(at + 4);
          result.push(denominator ? this.u32(at) / denominator : 0);
          break;
        }
        case 10: {
          const denominator = this.#view.getInt32(at + 4, this.#le);
          result.push(
            denominator ? this.#view.getInt32(at, this.#le) / denominator : 0
          );
          break;
        }
        default:
          break;
      }
    }
    return result;
  }
}

function readTagValue(
  reader: TiffReader,
  tag: number,
  entry: IfdEntry
): string {
  if (tag === 0x927c) {
    return `(${entry.count} bytes)`;
  }
  if (tag >= 0x9c9b && tag <= 0x9c9f) {
    return new TextDecoder('utf-16le')
      .decode(reader.raw(entry))
      .replace(/\0+$/, '');
  }
  if (tag === 0x9286) {
    // 8-byte character code followed by the comment
    const raw = reader.raw(entry);
    const code = ascii(raw, 0, 8);
    const text = raw.subarray(8);
    if (code.startsWith('UNICODE')) {
      return new TextDecoder(
        reader.bytes[0] === 0x49 ? 'utf-16le' : 'utf-16be'
      ).decode(text);
    }
    return utf8.decode(text);
  }
  if (entry.type === 2 || entry.type === 7) {
    return reader.string(entry);
  }
  return reader.numbers(entry).join(', ');
}

function formatCoordinate(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, '');
}

// GPS tags shown above, plus GPSVersionID, which carries no information.
// Refs are listed even when their value is missing, since they mean nothing alone
const GPS_LISTED_TAGS = new Set([
  0x0000, 0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x0010,
  0x0011, 0x001d,
]);

function readGps(reader: TiffReader, offset: number, out: Collector): void {
  const { entries } = reader.readIfd(offset);
  const get = (tag: number) => entries.get(tag);
  const ref = (tag: number) => {
    const entry = get(tag);
    return entry ? reader.string(entry) : '';
  };
  const dms = (tag: number): number | undefined => {
    const entry = get(tag);
    if (!entry) {
      return undefined;
    }
    const [d = 0, m = 0, s = 0] = reader.numbers(entry);
    return d + m / 60 + s / 3600;
  };

  const latitude = dms(0x0002);
  const longitude = dms(0x0004);
  if (latitude != null && longitude != null) {
    const lat = ref(0x0001) === 'S' ? -latitude : latitude;
    const lon = ref(0x0003) === 'W' ? -longitude : longitude;
    add(
      out,
      'location',
      'EXIF',
      'GPSPosition',
      `${formatCoordinate(lat)}, ${formatCoordinate(lon)}`
    );
  }

  const altitude = get(0x0006);
  if (altitude) {
    const [meters = 0] = reader.numbers(altitude);
    const below = get(0x0005);
    const sign = below && reader.numbers(below)[0] === 1 ? -1 : 1;
    add(
      out,
      'location',
      'EXIF',
      'GPSAltitude',
      `${(sign * meters).toFixed(1)} m`
    );
  }

  const direction = get(0x0011);
  if (direction) {
    const [degrees = 0] = reader.numbers(direction);
    add(out, 'location', 'EXIF', 'GPSImgDirection', `${degrees.toFixed(1)}°`);
  }

  const date = get(0x001d);
  const time = get(0x0007);
  if (date || time) {
    const datePart = date ? reader.string(date) : '';
    const timePart = time
      ? reader
          .numbers(time)
          .map(n => String(Math.floor(n)).padStart(2, '0'))
          .join(':')
      : '';
    add(
      out,
      'time',
      'EXIF',
      'GPSDateTime',
      `${datePart} ${timePart} UTC`.trim()
    );
  }

  for (const tag of entries.keys()) {
    if (!GPS_LISTED_TAGS.has(tag)) {
      out.otherTags.push(`GPS ${tag}`);
    }
  }
}

function readTagsFrom(
  reader: TiffReader,
  entries: Map<number, IfdEntry>,
  tags: Map<number, TagInfo>,
  source: string,
  out: Collector
): void {
  for (const [tag, entry] of entries) {
    const info = tags.get(tag);
    if (info) {
      attempt(() =>
        add(
          out,
          info.category,
          source,
          info.name,
          readTagValue(reader, tag, entry)
        )
      );
    } else if (!STRUCTURAL_TAGS.has(tag)) {
      out.otherTags.push(`${source} ${tag}`);
    }
  }
}

function parseTiff(
  bytes: Uint8Array<ArrayBuffer>,
  source: string,
  out: Collector
): void {
  const reader = new TiffReader(bytes);
  const ifd0 = reader.readIfd(reader.u32(4));
  readTagsFrom(reader, ifd0.entries, IFD0_TAGS, source, out);

  const exifPointer = ifd0.entries.get(0x8769);
  if (exifPointer) {
    attempt(() => {
      const [offset = 0] = reader.numbers(exifPointer);
      const exif = reader.readIfd(offset);
      readTagsFrom(reader, exif.entries, EXIF_TAGS, source, out);
    });
  }

  const gpsPointer = ifd0.entries.get(0x8825);
  if (gpsPointer) {
    attempt(() => {
      const [offset = 0] = reader.numbers(gpsPointer);
      readGps(reader, offset, out);
    });
  }

  // IFD1 holds an embedded thumbnail, which can show the uncropped original
  if (ifd0.next !== 0) {
    attempt(() => {
      const ifd1 = reader.readIfd(ifd0.next);
      const length = ifd1.entries.get(0x0202);
      if (length) {
        const [size = 0] = reader.numbers(length);
        add(out, 'other', source, 'ThumbnailImage', `(${size} bytes)`);
      }
    });
  }
}

const EXIF_HEADER = 'Exif\0\0';

function scanForEmbeddedExif(
  bytes: Uint8Array<ArrayBuffer>,
  out: Collector
): void {
  for (
    let at = indexOf(bytes, EXIF_HEADER);
    at !== -1;
    at = indexOf(bytes, EXIF_HEADER, at + 1)
  ) {
    const tiff = at + EXIF_HEADER.length;
    if (startsWith(bytes, tiff, 'II*\0') || startsWith(bytes, tiff, 'MM\0*')) {
      parseTiff(bytes.subarray(tiff), 'EXIF', out);
      return;
    }
  }
}

// XMP

const XMP_PROPERTIES: ReadonlyArray<
  readonly [string, AttachmentMetadataCategory]
> = [
  ['exif:GPSLatitude', 'location'],
  ['exif:GPSLongitude', 'location'],
  ['exif:GPSAltitude', 'location'],
  ['photoshop:City', 'location'],
  ['photoshop:State', 'location'],
  ['photoshop:Country', 'location'],
  ['Iptc4xmpCore:Location', 'location'],
  ['Iptc4xmpCore:CountryCode', 'location'],
  ['tiff:Make', 'device'],
  ['tiff:Model', 'device'],
  ['exifEX:BodySerialNumber', 'device'],
  ['exifEX:LensModel', 'device'],
  ['exifEX:LensSerialNumber', 'device'],
  ['aux:SerialNumber', 'device'],
  ['aux:Lens', 'device'],
  ['aux:LensSerialNumber', 'device'],
  ['exif:DateTimeOriginal', 'time'],
  ['photoshop:DateCreated', 'time'],
  ['xmp:CreateDate', 'time'],
  ['xmp:ModifyDate', 'time'],
  ['xmp:MetadataDate', 'time'],
  ['dc:creator', 'people'],
  ['dc:rights', 'people'],
  ['pdf:Author', 'people'],
  ['exifEX:CameraOwnerName', 'people'],
  ['aux:OwnerName', 'people'],
  ['photoshop:AuthorsPosition', 'people'],
  ['xmpRights:Owner', 'people'],
  ['xmp:CreatorTool', 'software'],
  ['pdf:Producer', 'software'],
  ['dc:title', 'other'],
  ['dc:description', 'other'],
  ['dc:subject', 'other'],
  ['pdf:Keywords', 'other'],
  ['xmpMM:DocumentID', 'other'],
  ['xmpMM:OriginalDocumentID', 'other'],
  ['xmpMM:InstanceID', 'other'],
];

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi,
    (
      match,
      hex: string | undefined,
      dec: string | undefined,
      name: string | undefined
    ) => {
      if (hex) {
        return String.fromCodePoint(parseInt(hex, 16));
      }
      if (dec) {
        return String.fromCodePoint(parseInt(dec, 10));
      }
      switch (name?.toLowerCase()) {
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'amp':
          return '&';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default:
          return match;
      }
    }
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Returns every value of an element or attribute, with rdf:li lists joined
function getXmlValues(xml: string, name: string): Array<string> {
  const escaped = escapeRegExp(name);
  const values = new Array<string>();

  const attribute = new RegExp(
    `\\s${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'g'
  );
  for (const match of xml.matchAll(attribute)) {
    values.push(decodeXmlEntities(match[1] ?? match[2] ?? ''));
  }

  const element = new RegExp(
    `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`,
    'g'
  );
  for (const match of xml.matchAll(element)) {
    const inner = match[1] ?? '';
    const items = [
      ...inner.matchAll(/<rdf:li(?:\s[^>]*)?>([\s\S]*?)<\/rdf:li>/g),
    ];
    const parts = items.length ? items.map(item => item[1] ?? '') : [inner];
    values.push(
      parts
        .map(part => decodeXmlEntities(part.replace(/<[^>]*>/g, '')).trim())
        .filter(Boolean)
        .join(', ')
    );
  }

  return values;
}

function parseXmp(xml: string, out: Collector): void {
  for (const [name, category] of XMP_PROPERTIES) {
    for (const value of getXmlValues(xml, name)) {
      add(out, category, 'XMP', name, value);
    }
  }
}

function scanForXmp(bytes: Uint8Array<ArrayBuffer>, out: Collector): void {
  let from = 0;
  for (;;) {
    const start = indexOf(bytes, '<x:xmpmeta', from);
    if (start === -1) {
      return;
    }
    const end = indexOf(bytes, '</x:xmpmeta>', start);
    if (end === -1) {
      return;
    }
    parseXmp(utf8.decode(bytes.subarray(start, end)), out);
    from = end;
  }
}

// JPEG

const IPTC_DATASETS = new Map<number, TagInfo>([
  [5, { name: 'ObjectName', category: 'other' }],
  [25, { name: 'Keywords', category: 'other' }],
  [55, { name: 'DateCreated', category: 'time' }],
  [60, { name: 'TimeCreated', category: 'time' }],
  [80, { name: 'By-line', category: 'people' }],
  [85, { name: 'By-lineTitle', category: 'people' }],
  [90, { name: 'City', category: 'location' }],
  [92, { name: 'Sub-location', category: 'location' }],
  [95, { name: 'Province-State', category: 'location' }],
  [100, { name: 'CountryCode', category: 'location' }],
  [101, { name: 'Country', category: 'location' }],
  [110, { name: 'Credit', category: 'people' }],
  [115, { name: 'Source', category: 'people' }],
  [116, { name: 'CopyrightNotice', category: 'people' }],
  [118, { name: 'Contact', category: 'people' }],
  [120, { name: 'Caption-Abstract', category: 'other' }],
  [122, { name: 'Writer-Editor', category: 'people' }],
]);

function parseIptc(data: Uint8Array<ArrayBuffer>, out: Collector): void {
  const dataView = view(data);
  let at = 0;
  while (at + 5 <= data.length && data[at] === 0x1c) {
    const record = data[at + 1];
    const dataset = data[at + 2] ?? 0;
    const length = dataView.getUint16(at + 3);
    const value = data.subarray(at + 5, at + 5 + length);
    const info = IPTC_DATASETS.get(dataset);
    if (record === 2 && info) {
      add(out, info.category, 'IPTC', info.name, utf8.decode(value));
    } else if (record === 2 && dataset !== 0) {
      out.otherTags.push(`IPTC ${dataset}`);
    }
    at += 5 + length;
  }
}

function parsePhotoshopResources(
  data: Uint8Array<ArrayBuffer>,
  out: Collector
): void {
  const dataView = view(data);
  let at = 0;
  while (at + 12 <= data.length && startsWith(data, at, '8BIM')) {
    const id = dataView.getUint16(at + 4);
    const nameLength = data[at + 6] ?? 0;
    // Pascal string padded to an even length, including the length byte
    const nameSize = nameLength + 1 + ((nameLength + 1) % 2);
    const sizeAt = at + 6 + nameSize;
    const size = dataView.getUint32(sizeAt);
    const start = sizeAt + 4;
    if (id === 0x0404) {
      parseIptc(data.subarray(start, start + size), out);
    }
    at = start + size + (size % 2);
  }
}

function parseJpeg(bytes: Uint8Array<ArrayBuffer>, out: Collector): void {
  const dataView = view(bytes);
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) {
      return;
    }
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Start of scan or end of image: no more metadata segments
    if (marker === 0xda || marker === 0xd9) {
      return;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    const length = dataView.getUint16(at + 2);
    const segment = bytes.subarray(at + 4, at + 2 + length);

    if (marker === 0xe1 && startsWith(segment, 0, EXIF_HEADER)) {
      attempt(() =>
        parseTiff(segment.subarray(EXIF_HEADER.length), 'EXIF', out)
      );
    } else if (
      marker === 0xe1 &&
      startsWith(segment, 0, 'http://ns.adobe.com/xap/1.0/\0')
    ) {
      attempt(() => parseXmp(utf8.decode(segment.subarray(29)), out));
    } else if (marker === 0xed && startsWith(segment, 0, 'Photoshop 3.0\0')) {
      attempt(() => parsePhotoshopResources(segment.subarray(14), out));
    } else if (marker === 0xfe) {
      add(out, 'other', 'JPEG', 'Comment', utf8.decode(segment));
    }

    at += 2 + length;
  }
}

// PNG

function pngTextCategory(keyword: string): AttachmentMetadataCategory {
  const lower = keyword.toLowerCase();
  if (/author|artist|copyright|creator|owner/.test(lower)) {
    return 'people';
  }
  if (/time|date/.test(lower)) {
    return 'time';
  }
  if (/software|generator|source/.test(lower)) {
    return 'software';
  }
  if (/location|gps/.test(lower)) {
    return 'location';
  }
  return 'other';
}

function handlePngText(keyword: string, text: string, out: Collector): void {
  if (keyword === 'XML:com.adobe.xmp') {
    parseXmp(text, out);
    return;
  }
  // ImageMagick stores EXIF as hex: "\nexif\n   <length>\n<hex>"
  if (/^Raw profile type (exif|APP1)$/i.test(keyword)) {
    const hex = text.split('\n').slice(3).join('').replace(/\s+/g, '');
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    const tiff = startsWith(bytes, 0, EXIF_HEADER) ? bytes.subarray(6) : bytes;
    parseTiff(tiff, 'EXIF', out);
    return;
  }
  add(out, pngTextCategory(keyword), 'PNG', keyword, text);
}

async function parsePng(
  bytes: Uint8Array<ArrayBuffer>,
  out: Collector
): Promise<void> {
  const dataView = view(bytes);
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = dataView.getUint32(at);
    const type = ascii(bytes, at + 4, 4);
    const data = bytes.subarray(at + 8, at + 8 + length);
    at += 12 + length;

    if (type === 'IEND') {
      return;
    }

    // oxlint-disable-next-line no-await-in-loop
    await attemptAsync(async () => {
      if (type === 'tEXt') {
        const nul = data.indexOf(0);
        handlePngText(
          latin1.decode(data.subarray(0, nul)),
          latin1.decode(data.subarray(nul + 1)),
          out
        );
      } else if (type === 'zTXt') {
        const nul = data.indexOf(0);
        const text = await inflate(data.subarray(nul + 2), 'deflate');
        handlePngText(
          latin1.decode(data.subarray(0, nul)),
          latin1.decode(text),
          out
        );
      } else if (type === 'iTXt') {
        const keywordEnd = data.indexOf(0);
        const compressed = data[keywordEnd + 1] === 1;
        const languageEnd = data.indexOf(0, keywordEnd + 3);
        const translatedEnd = data.indexOf(0, languageEnd + 1);
        let text = data.subarray(translatedEnd + 1);
        if (compressed) {
          text = await inflate(text, 'deflate');
        }
        handlePngText(
          latin1.decode(data.subarray(0, keywordEnd)),
          utf8.decode(text),
          out
        );
      } else if (type === 'eXIf') {
        parseTiff(data, 'EXIF', out);
      } else if (type === 'tIME' && data.length >= 7) {
        const dateView = view(data);
        const pad = (n: number) => String(n).padStart(2, '0');
        add(
          out,
          'time',
          'PNG',
          'tIME',
          `${dateView.getUint16(0)}-${pad(data[2] ?? 0)}-${pad(data[3] ?? 0)} ` +
            `${pad(data[4] ?? 0)}:${pad(data[5] ?? 0)}:${pad(data[6] ?? 0)} UTC`
        );
      }
    });
  }
}

// WebP

function parseWebp(bytes: Uint8Array<ArrayBuffer>, out: Collector): void {
  const dataView = view(bytes);
  let at = 12;
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at, 4);
    const size = dataView.getUint32(at + 4, true);
    const data = bytes.subarray(at + 8, at + 8 + size);
    if (type === 'EXIF') {
      attempt(() =>
        parseTiff(
          startsWith(data, 0, EXIF_HEADER) ? data.subarray(6) : data,
          'EXIF',
          out
        )
      );
    } else if (type === 'XMP ') {
      attempt(() => parseXmp(utf8.decode(data), out));
    }
    at += 8 + size + (size % 2);
  }
}

// GIF

function skipSubBlocks(
  bytes: Uint8Array<ArrayBuffer>,
  at: number
): {
  end: number;
  data: Array<Uint8Array<ArrayBuffer>>;
} {
  const data = new Array<Uint8Array<ArrayBuffer>>();
  let offset = at;
  for (;;) {
    const size = bytes[offset];
    if (size == null) {
      throw new RangeError('GIF: unexpected end');
    }
    offset += 1;
    if (size === 0) {
      return { end: offset, data };
    }
    data.push(bytes.subarray(offset, offset + size));
    offset += size;
  }
}

function parseGif(bytes: Uint8Array<ArrayBuffer>, out: Collector): void {
  const packed = bytes[10] ?? 0;
  let at = 13;
  // Global color table flag and size
  if (packed >= 0x80) {
    at += 3 * 2 ** ((packed % 8) + 1);
  }

  while (at < bytes.length) {
    const block = bytes[at];
    if (block === 0x3b) {
      return;
    }
    if (block === 0x2c) {
      const localPacked = bytes[at + 9] ?? 0;
      at += 10;
      if (localPacked >= 0x80) {
        at += 3 * 2 ** ((localPacked % 8) + 1);
      }
      // LZW minimum code size, then the image data
      at = skipSubBlocks(bytes, at + 1).end;
    } else if (block === 0x21) {
      const label = bytes[at + 1];
      const { end, data } = skipSubBlocks(bytes, at + 2);
      if (label === 0xfe) {
        add(out, 'other', 'GIF', 'Comment', latin1.decode(concat(data)));
      } else if (
        label === 0xff &&
        data[0] &&
        ascii(data[0], 0, 11) === 'XMP DataXMP'
      ) {
        // XMP is stored raw, so read the packet out of the original bytes
        const start = indexOf(bytes, '<x:xmpmeta', at);
        const stop = start === -1 ? -1 : indexOf(bytes, '</x:xmpmeta>', start);
        if (stop !== -1) {
          parseXmp(utf8.decode(bytes.subarray(start, stop)), out);
        }
      }
      at = end;
    } else {
      return;
    }
  }
}

function concat(
  parts: ReadonlyArray<Uint8Array<ArrayBuffer>>
): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

// PDF

const PDF_INFO_KEYS = new Map<string, AttachmentMetadataCategory>([
  ['Title', 'other'],
  ['Author', 'people'],
  ['Subject', 'other'],
  ['Keywords', 'other'],
  ['Creator', 'software'],
  ['Producer', 'software'],
  ['CreationDate', 'time'],
  ['ModDate', 'time'],
]);

function readPdfString(text: string, start: number): string | undefined {
  let at = start;
  while (/\s/.test(text[at] ?? '')) {
    at += 1;
  }

  const bytes = new Array<number>();
  if (text[at] === '(') {
    let depth = 1;
    at += 1;
    while (at < text.length) {
      const char = text[at] ?? '';
      at += 1;
      if (char === '\\') {
        const next = text[at] ?? '';
        at += 1;
        const escapes: Record<string, number> = {
          n: 10,
          r: 13,
          t: 9,
          b: 8,
          f: 12,
          '(': 40,
          ')': 41,
          '\\': 92,
        };
        if (next in escapes) {
          bytes.push(escapes[next] ?? 0);
        } else if (/[0-7]/.test(next)) {
          let octal = next;
          while (octal.length < 3 && /[0-7]/.test(text[at] ?? '')) {
            octal += text[at];
            at += 1;
          }
          bytes.push(parseInt(octal, 8) % 256);
        } else if (next === '\r' && text[at] === '\n') {
          at += 1;
        }
        continue;
      }
      if (char === '(') {
        depth += 1;
      } else if (char === ')') {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
      bytes.push(char.charCodeAt(0) % 256);
    }
  } else if (text[at] === '<' && text[at + 1] !== '<') {
    const end = text.indexOf('>', at);
    const hex = text.slice(at + 1, end).replace(/\s+/g, '');
    for (let i = 0; i < hex.length; i += 2) {
      bytes.push(parseInt(hex.slice(i, i + 2).padEnd(2, '0'), 16));
    }
  } else {
    return undefined;
  }

  const data = new Uint8Array(bytes);
  if (data[0] === 0xfe && data[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(data.subarray(2));
  }
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    return utf8.decode(data.subarray(3));
  }
  return latin1.decode(data);
}

function formatPdfDate(value: string): string {
  const match = value.match(
    /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+-])?(\d{2})?'?(\d{2})?/
  );
  if (!match) {
    return value;
  }
  const [
    ,
    year,
    month = '01',
    day = '01',
    hour = '00',
    minute = '00',
    second = '00',
    zone,
    zh,
    zm,
  ] = match;
  let result = `${year}-${month}-${day} ${hour}:${minute}:${second}`;
  if (zone === 'Z') {
    result += ' UTC';
  } else if (zone && zh) {
    result += ` ${zone}${zh}:${zm ?? '00'}`;
  }
  return result;
}

function parsePdfInfo(text: string, out: Collector): void {
  // Encrypted strings can't be read without the key
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(text)) {
    return;
  }

  // Incremental updates append a new trailer; the last one wins
  const references = [...text.matchAll(/\/Info\s+(\d+)\s+(\d+)\s+R/g)];
  const last = references.at(-1);
  if (!last) {
    return;
  }
  const objects = [
    ...text.matchAll(
      new RegExp(`(?:^|[^\\d])${last[1]}\\s+${last[2]}\\s+obj\\b`, 'g')
    ),
  ];
  const object = objects.at(-1);
  if (object?.index == null) {
    return;
  }
  const start = object.index + object[0].length;
  const end = text.indexOf('endobj', start);
  const dictionary = text.slice(start, end === -1 ? undefined : end);

  for (const [key, category] of PDF_INFO_KEYS) {
    const match = new RegExp(`/${key}(?![A-Za-z])`).exec(dictionary);
    if (!match) {
      continue;
    }
    const value = readPdfString(dictionary, match.index + match[0].length);
    if (value != null) {
      add(
        out,
        category,
        'PDF',
        key,
        category === 'time' ? formatPdfDate(value) : value
      );
    }
  }
}

async function parsePdf(
  source: ByteSource,
  head: Uint8Array<ArrayBuffer>,
  out: Collector
): Promise<void> {
  let bytes = head;
  if (source.size > head.length) {
    // The trailer and Info dictionary usually live at the end
    const tail = await source.read(
      Math.max(head.length, source.size - SCAN_LIMIT),
      source.size
    );
    bytes = concat([head, tail]);
  }
  attempt(() => parsePdfInfo(latin1.decode(bytes), out));
  attempt(() => scanForXmp(bytes, out));
}

// MP4 / MOV / HEIF

type Box = Readonly<{
  type: string;
  start: number;
  end: number;
}>;

function* iterateBoxes(
  bytes: Uint8Array<ArrayBuffer>,
  start: number,
  end: number
): Generator<Box> {
  const dataView = view(bytes);
  let at = start;
  while (at + 8 <= end) {
    let size = dataView.getUint32(at);
    const type = ascii(bytes, at + 4, 4);
    let header = 8;
    if (size === 1) {
      size = Number(dataView.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) {
      return;
    }
    yield { type, start: at + header, end: at + size };
    at += size;
  }
}

async function findTopLevelBox(
  source: ByteSource,
  wanted: string
): Promise<Box | undefined> {
  let at = 0;
  while (at + 8 <= source.size) {
    // oxlint-disable-next-line no-await-in-loop
    const header = await source.read(at, Math.min(at + 16, source.size));
    const dataView = view(header);
    let size = dataView.getUint32(0);
    const type = ascii(header, 4, 4);
    let headerSize = 8;
    if (size === 1 && header.length >= 16) {
      size = Number(dataView.getBigUint64(8));
      headerSize = 16;
    } else if (size === 0) {
      size = source.size - at;
    }
    if (size < headerSize) {
      return undefined;
    }
    if (type === wanted) {
      return {
        type,
        start: at + headerSize,
        end: Math.min(at + size, source.size),
      };
    }
    at += size;
  }
  return undefined;
}

const QUICKTIME_ITEMS = new Map<string, TagInfo>([
  ['©xyz', { name: '©xyz', category: 'location' }],
  ['©mak', { name: '©mak', category: 'device' }],
  ['©mod', { name: '©mod', category: 'device' }],
  ['©swr', { name: '©swr', category: 'software' }],
  ['©too', { name: '©too', category: 'software' }],
  ['©enc', { name: '©enc', category: 'software' }],
  ['©day', { name: '©day', category: 'time' }],
  ['©ART', { name: '©ART', category: 'people' }],
  ['©aut', { name: '©aut', category: 'people' }],
  ['©cpy', { name: '©cpy', category: 'people' }],
  ['©nam', { name: '©nam', category: 'other' }],
  ['©cmt', { name: '©cmt', category: 'other' }],
  ['©des', { name: '©des', category: 'other' }],
]);

function formatIso6709(value: string): string {
  const match = value.match(
    /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?/
  );
  if (!match) {
    return value;
  }
  const [, lat = '', lon = '', altitude] = match;
  const position = `${formatCoordinate(Number(lat))}, ${formatCoordinate(Number(lon))}`;
  return altitude ? `${position} (${Number(altitude).toFixed(1)} m)` : position;
}

function mdtaCategory(key: string): AttachmentMetadataCategory {
  // Classify by the part after the vendor prefix, so "com.apple.quicktime.make"
  // isn't mistaken for a time because of "quicktime"
  const lower = key
    .toLowerCase()
    .replace(/^(?:com|org|net)\.[^.]+\.(?:quicktime\.)?/, '');
  if (/location|iso6709|gps/.test(lower)) {
    return 'location';
  }
  if (/date|time/.test(lower)) {
    return 'time';
  }
  if (/make|model|lens|camera|device|manufacturer|serial/.test(lower)) {
    return 'device';
  }
  if (/software|version|encoder/.test(lower)) {
    return 'software';
  }
  if (/author|artist|owner|copyright/.test(lower)) {
    return 'people';
  }
  return 'other';
}

// Reads the value from an iTunes-style item box that contains a `data` box
function readDataBox(
  bytes: Uint8Array<ArrayBuffer>,
  item: Box
): string | undefined {
  for (const box of iterateBoxes(bytes, item.start, item.end)) {
    if (box.type === 'data') {
      // 4 bytes type, 4 bytes locale
      return utf8.decode(bytes.subarray(box.start + 8, box.end));
    }
  }
  return undefined;
}

function addQuickTimeItem(
  out: Collector,
  info: TagInfo,
  value: string,
  source = 'QuickTime'
): void {
  add(
    out,
    info.category,
    source,
    info.name,
    info.category === 'location' ? formatIso6709(value) : value
  );
}

function parseMetaBox(
  bytes: Uint8Array<ArrayBuffer>,
  meta: Box,
  out: Collector
): void {
  // ISO `meta` is a full box with 4 bytes of version and flags; QuickTime's isn't
  const start = startsWith(bytes, meta.start + 4, 'hdlr')
    ? meta.start
    : meta.start + 4;
  const keys = new Array<string>();

  for (const box of iterateBoxes(bytes, start, meta.end)) {
    if (box.type === 'keys') {
      const dataView = view(bytes);
      const count = dataView.getUint32(box.start + 4);
      let at = box.start + 8;
      for (let i = 0; i < count && at + 8 <= box.end; i += 1) {
        const size = dataView.getUint32(at);
        keys.push(utf8.decode(bytes.subarray(at + 8, at + size)));
        at += Math.max(size, 8);
      }
    } else if (box.type === 'ilst') {
      for (const item of iterateBoxes(bytes, box.start, box.end)) {
        const value = readDataBox(bytes, item);
        if (value == null) {
          continue;
        }
        // mdta items are typed by their 1-based index into `keys`
        const index = view(bytes).getUint32(item.start - 4);
        const key = keys[index - 1];
        const known = QUICKTIME_ITEMS.get(item.type);
        if (key != null) {
          addQuickTimeItem(
            out,
            { name: key, category: mdtaCategory(key) },
            value
          );
        } else if (known) {
          addQuickTimeItem(out, known, value);
        } else {
          out.otherTags.push(`QuickTime ${key ?? item.type}`);
        }
      }
    }
  }
}

const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac';

function toHex(bytes: Uint8Array<ArrayBuffer>): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

// 3GPP location: version and flags, language, place name, role, then
// longitude, latitude and altitude as signed 16.16 fixed point
function parseLocationBox(
  bytes: Uint8Array<ArrayBuffer>,
  loci: Box,
  out: Collector
): void {
  const nameStart = loci.start + 6;
  const nameEnd = bytes.indexOf(0, nameStart);
  if (nameEnd === -1 || nameEnd + 14 > loci.end) {
    return;
  }
  const name = utf8.decode(bytes.subarray(nameStart, nameEnd));
  const dataView = view(bytes);
  const fixed = (at: number) => dataView.getInt32(at) / 0x10000;
  const longitude = fixed(nameEnd + 2);
  const latitude = fixed(nameEnd + 6);
  const altitude = fixed(nameEnd + 10);
  add(out, 'location', '3GPP', 'loci', name);
  add(
    out,
    'location',
    '3GPP',
    'loci',
    `${formatCoordinate(latitude)}, ${formatCoordinate(longitude)}` +
      (altitude ? ` (${altitude.toFixed(1)} m)` : '')
  );
}

function parseUserData(
  bytes: Uint8Array<ArrayBuffer>,
  udta: Box,
  out: Collector
): void {
  for (const box of iterateBoxes(bytes, udta.start, udta.end)) {
    attempt(() => {
      const known = QUICKTIME_ITEMS.get(box.type);
      if (box.type === 'meta') {
        parseMetaBox(bytes, box, out);
      } else if (box.type === 'XMP_') {
        parseXmp(utf8.decode(bytes.subarray(box.start, box.end)), out);
      } else if (box.type === 'loci') {
        parseLocationBox(bytes, box, out);
      } else if (known) {
        // QuickTime text: 2 bytes length, 2 bytes language, then the text
        const length = view(bytes).getUint16(box.start);
        addQuickTimeItem(
          out,
          known,
          utf8.decode(bytes.subarray(box.start + 4, box.start + 4 + length))
        );
      } else if (box.type.charCodeAt(0) === 0xa9) {
        out.otherTags.push(`QuickTime ${box.type}`);
      }
    });
  }
}

function parseMovie(bytes: Uint8Array<ArrayBuffer>, out: Collector): void {
  for (const box of iterateBoxes(bytes, 0, bytes.length)) {
    attempt(() => {
      if (box.type === 'mvhd') {
        const dataView = view(bytes);
        const version = bytes[box.start];
        const seconds =
          version === 1
            ? Number(dataView.getBigUint64(box.start + 4))
            : dataView.getUint32(box.start + 4);
        if (seconds > 0) {
          // Seconds since 1904-01-01
          const date = new Date((seconds - 2082844800) * 1000);
          add(
            out,
            'time',
            'QuickTime',
            'CreationTime',
            date
              .toISOString()
              .replace('T', ' ')
              .replace(/\.\d+Z$/, ' UTC')
          );
        }
      } else if (box.type === 'udta') {
        parseUserData(bytes, box, out);
      } else if (box.type === 'meta') {
        parseMetaBox(bytes, box, out);
      } else if (box.type === 'trak') {
        for (const child of iterateBoxes(bytes, box.start, box.end)) {
          if (child.type === 'udta') {
            parseUserData(bytes, child, out);
          }
        }
      } else if (
        box.type === 'uuid' &&
        toHex(bytes.subarray(box.start, box.start + 16)) === XMP_UUID
      ) {
        parseXmp(utf8.decode(bytes.subarray(box.start + 16, box.end)), out);
      }
    });
  }
}

async function parseIsoBmff(source: ByteSource, out: Collector): Promise<void> {
  await attemptAsync(async () => {
    const moov = await findTopLevelBox(source, 'moov');
    if (moov && moov.end - moov.start <= MAX_MOOV_SIZE) {
      parseMovie(await source.read(moov.start, moov.end), out);
    }
  });
  await attemptAsync(async () => {
    const uuid = await findTopLevelBox(source, 'uuid');
    if (uuid && uuid.end - uuid.start <= MAX_MOOV_SIZE) {
      const data = await source.read(uuid.start, uuid.end);
      if (toHex(data.subarray(0, 16)) === XMP_UUID) {
        parseXmp(utf8.decode(data.subarray(16)), out);
      }
    }
  });
}

// Office Open XML and OpenDocument

const ZIP_ENTRIES = new Map<
  string,
  Readonly<{
    source: string;
    elements: ReadonlyArray<readonly [string, AttachmentMetadataCategory]>;
  }>
>([
  [
    'docProps/core.xml',
    {
      source: 'Office',
      elements: [
        ['dc:creator', 'people'],
        ['cp:lastModifiedBy', 'people'],
        ['dcterms:created', 'time'],
        ['dcterms:modified', 'time'],
        ['cp:lastPrinted', 'time'],
        ['dc:title', 'other'],
        ['dc:subject', 'other'],
        ['dc:description', 'other'],
        ['cp:keywords', 'other'],
        ['cp:category', 'other'],
      ],
    },
  ],
  [
    'docProps/app.xml',
    {
      source: 'Office',
      elements: [
        ['Application', 'software'],
        ['AppVersion', 'software'],
        ['Company', 'people'],
        ['Manager', 'people'],
        ['Template', 'other'],
        ['TotalTime', 'time'],
      ],
    },
  ],
  [
    'meta.xml',
    {
      source: 'ODF',
      elements: [
        ['meta:initial-creator', 'people'],
        ['dc:creator', 'people'],
        ['meta:printed-by', 'people'],
        ['meta:creation-date', 'time'],
        ['dc:date', 'time'],
        ['meta:print-date', 'time'],
        ['meta:editing-duration', 'time'],
        ['meta:generator', 'software'],
        ['dc:title', 'other'],
        ['dc:subject', 'other'],
        ['dc:description', 'other'],
        ['meta:keyword', 'other'],
      ],
    },
  ],
]);

async function parseZip(source: ByteSource, out: Collector): Promise<void> {
  // End of central directory: 22 bytes plus a comment of up to 64KiB
  const tailStart = Math.max(0, source.size - 22 - 0xffff);
  const tail = await source.read(tailStart, source.size);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (startsWith(tail, i, 'PK\x05\x06')) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) {
    return;
  }
  const tailView = view(tail);
  const count = tailView.getUint16(eocd + 10, true);
  const directorySize = tailView.getUint32(eocd + 12, true);
  const directoryOffset = tailView.getUint32(eocd + 16, true);
  if (directorySize > 4 * MiB) {
    return;
  }
  const directory = await source.read(
    directoryOffset,
    directoryOffset + directorySize
  );
  const dirView = view(directory);

  let at = 0;
  for (
    let i = 0;
    i < count && startsWith(directory, at, 'PK\x01\x02');
    i += 1
  ) {
    const method = dirView.getUint16(at + 10, true);
    const compressedSize = dirView.getUint32(at + 20, true);
    const size = dirView.getUint32(at + 24, true);
    const nameLength = dirView.getUint16(at + 28, true);
    const extraLength = dirView.getUint16(at + 30, true);
    const commentLength = dirView.getUint16(at + 32, true);
    const localOffset = dirView.getUint32(at + 42, true);
    const name = utf8.decode(directory.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;

    const entry = ZIP_ENTRIES.get(name);
    if (!entry || size > MAX_INFLATED_SIZE || (method !== 0 && method !== 8)) {
      continue;
    }

    // oxlint-disable-next-line no-await-in-loop
    await attemptAsync(async () => {
      const local = await source.read(localOffset, localOffset + 30);
      const localView = view(local);
      const dataStart =
        localOffset +
        30 +
        localView.getUint16(26, true) +
        localView.getUint16(28, true);
      const compressed = await source.read(
        dataStart,
        dataStart + compressedSize
      );
      const data =
        method === 8 ? await inflate(compressed, 'deflate-raw') : compressed;
      const xml = utf8.decode(data);
      for (const [element, category] of entry.elements) {
        for (const value of getXmlValues(xml, element)) {
          add(out, category, entry.source, element, value);
        }
      }
    });
  }
}
