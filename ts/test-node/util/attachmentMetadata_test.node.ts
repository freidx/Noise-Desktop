// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { assert } from 'chai';
import { deflateRawSync, deflateSync } from 'node:zlib';

import {
  byteSourceFromBytes,
  readAttachmentMetadata,
} from '../../util/attachmentMetadata.std.ts';
import type { AttachmentMetadataField } from '../../util/attachmentMetadata.std.ts';

const encoder = new TextEncoder();

function bytes(
  ...parts: Array<string | Uint8Array<ArrayBuffer> | ReadonlyArray<number>>
): Uint8Array<ArrayBuffer> {
  const chunks = parts.map(part =>
    typeof part === 'string'
      ? Uint8Array.from(part, char => char.charCodeAt(0))
      : Uint8Array.from(part)
  );
  const result = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function encodeInt(
  size: 2 | 4,
  value: number,
  littleEndian: boolean
): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(size);
  const dataView = new DataView(result.buffer);
  if (size === 2) {
    dataView.setUint16(0, value, littleEndian);
  } else {
    dataView.setUint32(0, value, littleEndian);
  }
  return result;
}

const u16be = (n: number) => encodeInt(2, n, false);
const u32be = (n: number) => encodeInt(4, n, false);
const u16le = (n: number) => encodeInt(2, n, true);
const u32le = (n: number) => encodeInt(4, n, true);

async function read(data: Uint8Array<ArrayBuffer>): Promise<{
  fields: ReadonlyArray<AttachmentMetadataField>;
  otherTagCount: number;
}> {
  return readAttachmentMetadata(byteSourceFromBytes(data));
}

function valueOf(
  fields: ReadonlyArray<AttachmentMetadataField>,
  name: string
): string | undefined {
  return fields.find(field => field.name === name)?.value;
}

// TIFF

type Entry = {
  tag: number;
  type: number;
  count: number;
  data: Uint8Array<ArrayBuffer>;
};

function asciiEntry(tag: number, text: string): Entry {
  const data = bytes(text, [0]);
  return { tag, type: 2, count: data.length, data };
}

function longEntry(tag: number, value: number): Entry {
  return { tag, type: 4, count: 1, data: u32le(value) };
}

function rationalEntry(
  tag: number,
  values: ReadonlyArray<[number, number]>
): Entry {
  return {
    tag,
    type: 5,
    count: values.length,
    data: bytes(...values.flatMap(([n, d]) => [u32le(n), u32le(d)])),
  };
}

// Lays out an IFD at `offset` with out-of-line values right after it
function buildIfd(
  entries: ReadonlyArray<Entry>,
  offset: number
): Uint8Array<ArrayBuffer> {
  const tableSize = 2 + entries.length * 12 + 4;
  let dataOffset = offset + tableSize;
  const table: Array<Uint8Array<ArrayBuffer>> = [u16le(entries.length)];
  const data: Array<Uint8Array<ArrayBuffer>> = [];
  for (const entry of entries) {
    table.push(u16le(entry.tag), u16le(entry.type), u32le(entry.count));
    if (entry.data.length <= 4) {
      const inline = new Uint8Array(4);
      inline.set(entry.data);
      table.push(inline);
    } else {
      table.push(u32le(dataOffset));
      data.push(entry.data);
      dataOffset += entry.data.length;
    }
  }
  table.push(u32le(0));
  return bytes(...table, ...data);
}

function buildTiff(): Uint8Array<ArrayBuffer> {
  const ifd0Entries = (exif: number, gps: number) => [
    asciiEntry(0x010f, 'Pixelcorp'),
    asciiEntry(0x0110, 'Phone 9 Pro'),
    asciiEntry(0x0131, 'Firmware 1.2'),
    // Orientation is structural and shouldn't be counted
    { tag: 0x0112, type: 3, count: 1, data: u16le(1) },
    longEntry(0x8769, exif),
    longEntry(0x8825, gps),
  ];
  const ifd0Size = buildIfd(ifd0Entries(0, 0), 8).length;
  const exifOffset = 8 + ifd0Size;
  const exifEntries = [
    asciiEntry(0x9003, '2024:05:01 12:30:00'),
    asciiEntry(0xa431, 'SN-12345'),
    // ExposureTime, counted as an other tag
    rationalEntry(0x829a, [[1, 125]]),
  ];
  const exif = buildIfd(exifEntries, exifOffset);
  const gpsOffset = exifOffset + exif.length;
  const gps = buildIfd(
    [
      asciiEntry(0x0001, 'N'),
      rationalEntry(0x0002, [
        [52, 1],
        [30, 1],
        [0, 1],
      ]),
      asciiEntry(0x0003, 'W'),
      rationalEntry(0x0004, [
        [0, 1],
        [7, 1],
        [30, 1],
      ]),
      { tag: 0x0005, type: 1, count: 1, data: Uint8Array.of(0) },
      rationalEntry(0x0006, [[355, 10]]),
    ],
    gpsOffset
  );
  return bytes(
    'II*\0',
    u32le(8),
    buildIfd(ifd0Entries(exifOffset, gpsOffset), 8),
    exif,
    gps
  );
}

function buildJpeg(
  segments: ReadonlyArray<Uint8Array<ArrayBuffer>>
): Uint8Array<ArrayBuffer> {
  return bytes([0xff, 0xd8], ...segments, [0xff, 0xda, 0, 2], [0xff, 0xd9]);
}

function jpegSegment(
  marker: number,
  data: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer> {
  return bytes([0xff, marker], u16be(data.length + 2), data);
}

function pngChunk(
  type: string,
  data: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer> {
  return bytes(u32be(data.length), type, data, u32be(0));
}

function box(
  type: string,
  ...children: Array<string | Uint8Array<ArrayBuffer> | ReadonlyArray<number>>
): Uint8Array<ArrayBuffer> {
  const body = bytes(...children);
  return bytes(u32be(body.length + 8), type, body);
}

const XMP_PACKET =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description ' +
  'xmp:CreatorTool="Snapseed 2.0" tiff:Make="Pixelcorp">' +
  '<dc:creator><rdf:Seq><rdf:li>Jane Doe</rdf:li><rdf:li>A &amp; B</rdf:li></rdf:Seq></dc:creator>' +
  '</rdf:Description></rdf:RDF></x:xmpmeta>';

describe('readAttachmentMetadata', () => {
  it('reads EXIF, GPS and comments from a JPEG', async () => {
    const { fields, otherTagCount } = await read(
      buildJpeg([
        jpegSegment(0xe1, bytes('Exif\0\0', buildTiff())),
        jpegSegment(0xfe, bytes('Shot at the cottage')),
      ])
    );

    assert.strictEqual(valueOf(fields, 'Make'), 'Pixelcorp');
    assert.strictEqual(valueOf(fields, 'Model'), 'Phone 9 Pro');
    assert.strictEqual(valueOf(fields, 'Software'), 'Firmware 1.2');
    assert.strictEqual(
      valueOf(fields, 'DateTimeOriginal'),
      '2024:05:01 12:30:00'
    );
    assert.strictEqual(valueOf(fields, 'BodySerialNumber'), 'SN-12345');
    assert.strictEqual(valueOf(fields, 'GPSPosition'), '52.5, -0.125');
    assert.strictEqual(valueOf(fields, 'GPSAltitude'), '35.5 m');
    assert.strictEqual(valueOf(fields, 'Comment'), 'Shot at the cottage');
    assert.strictEqual(otherTagCount, 1);

    const position = fields.find(field => field.name === 'GPSPosition');
    assert.strictEqual(position?.category, 'location');
  });

  it('reads XMP from a JPEG and joins list values', async () => {
    const { fields } = await read(
      buildJpeg([
        jpegSegment(
          0xe1,
          bytes('http://ns.adobe.com/xap/1.0/\0', encoder.encode(XMP_PACKET))
        ),
      ])
    );
    assert.strictEqual(valueOf(fields, 'dc:creator'), 'Jane Doe, A & B');
    assert.strictEqual(valueOf(fields, 'xmp:CreatorTool'), 'Snapseed 2.0');
    assert.strictEqual(valueOf(fields, 'tiff:Make'), 'Pixelcorp');
  });

  it('reads IPTC from a JPEG', async () => {
    const city = bytes([0x1c, 2, 90], u16be(6), 'Berlin');
    const byline = bytes([0x1c, 2, 80], u16be(8), 'Jane Doe');
    const iptc = bytes(city, byline);
    const resource = bytes(
      '8BIM',
      u16be(0x0404),
      [0, 0],
      u32be(iptc.length),
      iptc
    );
    const { fields } = await read(
      buildJpeg([jpegSegment(0xed, bytes('Photoshop 3.0\0', resource))])
    );
    assert.strictEqual(valueOf(fields, 'City'), 'Berlin');
    assert.strictEqual(valueOf(fields, 'By-line'), 'Jane Doe');
  });

  it('finds nothing in a clean JPEG', async () => {
    const { fields, otherTagCount } = await read(buildJpeg([]));
    assert.deepEqual(fields, []);
    assert.strictEqual(otherTagCount, 0);
  });

  it('reads PNG text chunks, compressed iTXt and XMP', async () => {
    const zlibAuthor = deflateSync(encoder.encode('Jane Doe'));

    const { fields } = await read(
      bytes(
        '\x89PNG\r\n\x1a\n',
        pngChunk('IHDR', new Uint8Array(13)),
        pngChunk('tEXt', bytes('Software\0', 'GIMP 2.10')),
        pngChunk('iTXt', bytes('Author\0', [1, 0], 'en\0', '\0', zlibAuthor)),
        pngChunk(
          'iTXt',
          bytes(
            'XML:com.adobe.xmp\0',
            [0, 0],
            '\0',
            '\0',
            encoder.encode(XMP_PACKET)
          )
        ),
        pngChunk('tIME', bytes(u16be(2024), [5, 1, 12, 30, 0])),
        pngChunk('IEND', new Uint8Array())
      )
    );
    assert.strictEqual(valueOf(fields, 'Software'), 'GIMP 2.10');
    assert.strictEqual(valueOf(fields, 'Author'), 'Jane Doe');
    assert.strictEqual(valueOf(fields, 'xmp:CreatorTool'), 'Snapseed 2.0');
    assert.strictEqual(valueOf(fields, 'tIME'), '2024-05-01 12:30:00 UTC');
  });

  it('reads comments from a GIF', async () => {
    const { fields } = await read(
      bytes(
        'GIF89a',
        u16le(1),
        u16le(1),
        [0, 0, 0],
        [0x21, 0xfe, 5],
        'hello',
        [0],
        [0x2c],
        new Uint8Array(8),
        [0, 2, 1, 0, 0],
        [0x3b]
      )
    );
    assert.strictEqual(valueOf(fields, 'Comment'), 'hello');
  });

  it('reads EXIF from a WebP', async () => {
    const exif = buildTiff();
    const chunk = bytes(
      'EXIF',
      u32le(exif.length),
      exif,
      exif.length % 2 ? [0] : []
    );
    const { fields } = await read(
      bytes('RIFF', u32le(4 + chunk.length), 'WEBP', chunk)
    );
    assert.strictEqual(valueOf(fields, 'Model'), 'Phone 9 Pro');
  });

  it('reads the PDF Info dictionary from the last trailer', async () => {
    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Author (Old Name) >> endobj',
      '2 0 obj << /Title (Chapter 1) /Parent 3 0 R >> endobj',
      'trailer << /Info 1 0 R >>',
      '4 0 obj',
      "<< /Author (Jane \\(J\\) Doe) /Producer <FEFF00410042> /CreationDate (D:20240501123000+02'00') >>",
      'endobj',
      'trailer << /Info 4 0 R /Prev 100 >>',
      '%%EOF',
    ].join('\n');
    const { fields } = await read(bytes(pdf));
    assert.strictEqual(valueOf(fields, 'Author'), 'Jane (J) Doe');
    assert.strictEqual(valueOf(fields, 'Producer'), 'AB');
    assert.strictEqual(
      valueOf(fields, 'CreationDate'),
      '2024-05-01 12:30:00 +02:00'
    );
    assert.isUndefined(valueOf(fields, 'Title'));
  });

  it('skips encrypted PDF strings', async () => {
    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Author (garbled) >> endobj',
      'trailer << /Info 1 0 R /Encrypt 2 0 R >>',
    ].join('\n');
    const { fields } = await read(bytes(pdf));
    assert.deepEqual(fields, []);
  });

  it('reads QuickTime location, device and creation time from an MP4', async () => {
    // 2024-05-01 12:30:00 UTC in seconds since 1904
    const created = Date.UTC(2024, 4, 1, 12, 30, 0) / 1000 + 2082844800;
    const location = '+52.5000-000.1250+035.500/';
    const mvhd = box(
      'mvhd',
      [0, 0, 0, 0],
      u32be(created),
      u32be(created),
      new Uint8Array(88)
    );
    const udta = box(
      'udta',
      box('©xyz', u16be(location.length), u16be(0x15c7), location)
    );
    const key = 'com.apple.quicktime.model';
    const meta = box(
      'meta',
      box('hdlr', new Uint8Array(24)),
      box('keys', [0, 0, 0, 0], u32be(1), u32be(key.length + 8), 'mdta', key),
      box(
        'ilst',
        box('\0\0\0\x01', box('data', u32be(1), u32be(0), 'Phone 9 Pro'))
      )
    );
    const { fields } = await read(
      bytes(
        box('ftyp', 'qt  ', u32be(0)),
        box('moov', mvhd, udta, meta),
        box('mdat', new Uint8Array(32))
      )
    );
    assert.strictEqual(valueOf(fields, '©xyz'), '52.5, -0.125 (35.5 m)');
    assert.strictEqual(valueOf(fields, key), 'Phone 9 Pro');
    assert.strictEqual(
      valueOf(fields, 'CreationTime'),
      '2024-05-01 12:30:00 UTC'
    );
    assert.strictEqual(
      fields.find(field => field.name === key)?.category,
      'device'
    );
  });

  it('reads a 3GPP location box from an MP4', async () => {
    const fixed = (degrees: number) =>
      encodeInt(4, Math.round(degrees * 0x10000), false);
    const loci = box(
      'loci',
      [0, 0, 0, 0],
      u16be(0x15c7),
      'Home\0',
      [0],
      fixed(-0.125),
      fixed(52.5),
      fixed(0),
      '\0\0'
    );
    const { fields } = await read(
      bytes(box('ftyp', 'isom', u32be(0)), box('moov', box('udta', loci)))
    );
    assert.deepEqual(
      fields.filter(field => field.name === 'loci').map(field => field.value),
      ['Home', '52.5, -0.125']
    );
  });

  it('reads author fields from a docx', async () => {
    const core = encoder.encode(
      '<cp:coreProperties><dc:creator>Jane Doe</dc:creator>' +
        '<cp:lastModifiedBy>John Roe</cp:lastModifiedBy>' +
        '<dcterms:created xsi:type="dcterms:W3CDTF">2024-05-01T12:30:00Z</dcterms:created>' +
        '</cp:coreProperties>'
    );
    const app = encoder.encode(
      '<Properties><Company>Acme Pty Ltd</Company></Properties>'
    );
    const files = [
      {
        name: 'docProps/core.xml',
        data: deflateRawSync(core),
        method: 8,
        size: core.length,
      },
      { name: 'docProps/app.xml', data: app, method: 0, size: app.length },
    ];

    const locals: Array<Uint8Array<ArrayBuffer>> = [];
    const central: Array<Uint8Array<ArrayBuffer>> = [];
    let offset = 0;
    for (const file of files) {
      const name = bytes(file.name);
      const local = bytes(
        'PK\x03\x04',
        u16le(20),
        u16le(0),
        u16le(file.method),
        u32le(0),
        u32le(0),
        u32le(file.data.length),
        u32le(file.size),
        u16le(name.length),
        u16le(0),
        name,
        file.data
      );
      central.push(
        bytes(
          'PK\x01\x02',
          u16le(20),
          u16le(20),
          u16le(0),
          u16le(file.method),
          u32le(0),
          u32le(0),
          u32le(file.data.length),
          u32le(file.size),
          u16le(name.length),
          u16le(0),
          u16le(0),
          u16le(0),
          u16le(0),
          u32le(0),
          u32le(offset),
          name
        )
      );
      locals.push(local);
      offset += local.length;
    }
    const directory = bytes(...central);
    const zip = bytes(
      ...locals,
      directory,
      'PK\x05\x06',
      u16le(0),
      u16le(0),
      u16le(files.length),
      u16le(files.length),
      u32le(directory.length),
      u32le(offset),
      u16le(0)
    );

    const { fields } = await read(zip);
    assert.strictEqual(valueOf(fields, 'dc:creator'), 'Jane Doe');
    assert.strictEqual(valueOf(fields, 'cp:lastModifiedBy'), 'John Roe');
    assert.strictEqual(
      valueOf(fields, 'dcterms:created'),
      '2024-05-01T12:30:00Z'
    );
    assert.strictEqual(valueOf(fields, 'Company'), 'Acme Pty Ltd');
  });

  it('never throws on truncated or garbage input', async () => {
    const jpeg = buildJpeg([jpegSegment(0xe1, bytes('Exif\0\0', buildTiff()))]);
    for (let length = 0; length < jpeg.length; length += 7) {
      // oxlint-disable-next-line no-await-in-loop
      await read(jpeg.subarray(0, length));
    }
    await read(bytes('%PDF-1.4 /Info 1 0 R 1 0 obj << /Author (unterminated'));
    await read(bytes(box('ftyp', 'isom'), u32be(4), 'moov'));
    await read(bytes('PK\x03\x04', new Uint8Array(40)));
  });
});
