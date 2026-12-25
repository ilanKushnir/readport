import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeText } from './decode.js';
import { extractEpub, loadChapterText } from './extract.js';

/** EPUBs as they are found, rather than as the specification has them. */

let tmp: string;
beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-extract-'));
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const CONTAINER = strToU8(
  '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
);
const opf = (o: { metadata?: string; manifest?: string } = {}) =>
  strToU8(
    `<?xml version="1.0"?><package version="3.0"><metadata>${
      o.metadata ?? '<title>Book</title>'
    }</metadata><manifest>${
      o.manifest ??
      '<item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'
    }</manifest><spine><itemref idref="c1"/></spine></package>`,
  );
const page = (body: string) => strToU8(`<html><body><p>${body}</p></body></html>`);

let n = 0;
async function read(files: Zippable) {
  const file = path.join(tmp, `${++n}.epub`);
  fs.writeFileSync(file, zipSync({ 'META-INF/container.xml': CONTAINER, ...files }));
  const out = path.join(tmp, `out-${n}`);
  const result = await extractEpub(file, 'b', out);
  return { ...result, text: loadChapterText(out, 0) };
}

/** "שלום" in windows-1255, one byte to a letter. */
const SHALOM_1255 = Uint8Array.from([0xf9, 0xec, 0xe5, 0xed]);
const bytes = (...parts: (string | Uint8Array)[]) =>
  Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)));

describe('text in an encoding of its time', () => {
  it('is read as what the file declares when it is not UTF-8', async () => {
    const book = await read({
      'OEBPS/content.opf': opf(),
      'OEBPS/c1.xhtml': bytes(
        '<?xml version="1.0" encoding="windows-1255"?><html><body><p>',
        SHALOM_1255,
        '</p></body></html>',
      ),
    });
    expect(book.text).toContain('שלום');
  });

  it('knows UTF-16 by its mark, and UTF-8 whatever the file claims', () => {
    expect(decodeText(Buffer.from('\ufeff<p>שלום</p>', 'utf16le'))).toBe('<p>שלום</p>');
    const mislabelled = '<?xml version="1.0" encoding="windows-1255"?><p>שלום</p>';
    expect(decodeText(Buffer.from(mislabelled))).toBe(mislabelled);
    expect(decodeText(bytes('<?xml encoding="klingon"?>', SHALOM_1255))).toContain('\ufffd');
  });
});

describe('metadata', () => {
  it('is text, even where it looks like a number or holds an entity', async () => {
    const { meta } = await read({
      'OEBPS/content.opf': opf({
        metadata: '<title>007</title><creator>O&#8217;Brien &amp; Co</creator>',
      }),
      'OEBPS/c1.xhtml': page('One.'),
    });
    expect(meta).toMatchObject({ title: '007', author: 'O’Brien & Co' });
  });
});

describe('the table of contents', () => {
  it('has the whole of a title that is marked up, and links in either quotes', async () => {
    const { manifest } = await read({
      'OEBPS/content.opf': opf(),
      'OEBPS/c1.xhtml': page('One.'),
      'OEBPS/nav.xhtml': strToU8(
        `<nav epub:type="toc"><ol class="x"><li><a href="c1.xhtml"><span>Chapter 1:</span> <i>The Sea</i></a>
          <ol><li><a href='c1.xhtml#b'>Tom &amp;amp; Ann</a></li></ol></li></ol></nav>`,
      ),
    });
    expect(manifest.toc).toMatchObject([
      { title: 'Chapter 1: The Sea', depth: 0 },
      { title: 'Tom &amp; Ann', depth: 1, fragment: 'b' },
    ]);
  });

  // Read tag by tag: as one pattern, 128 KB of either kept the server busy for
  // half a minute, and longer files for hours.
  it.each([
    ['a link that never ends', '<a ' + 'href="c1.xhtml" '.repeat(60_000)],
    ['contents that never close', '<nav epub:type="toc">'.repeat(48_000)],
  ])('does not hold up the server over %s', async (_, nav) => {
    const { manifest } = await read({
      'OEBPS/content.opf': opf(),
      'OEBPS/c1.xhtml': page('One.'),
      'OEBPS/nav.xhtml': strToU8(nav),
    });
    expect(manifest.toc).toEqual([]);
  });
});

describe('file names', () => {
  it('may hold a stray per cent sign', async () => {
    const book = await read({
      'OEBPS/content.opf': opf({
        manifest: '<item id="c1" href="100%.xhtml" media-type="application/xhtml+xml"/>',
      }),
      'OEBPS/100%.xhtml': page('All of it.'),
    });
    expect(book.text).toContain('All of it.');
  });

  it('are UTF-8 even in a zip that does not say so', async () => {
    const file = path.join(tmp, 'names.epub');
    const zip = Buffer.from(
      zipSync({
        'META-INF/container.xml': CONTAINER,
        'OEBPS/content.opf': opf({
          manifest: '<item id="c1" href="פרק.xhtml" media-type="application/xhtml+xml"/>',
        }),
        'OEBPS/פרק.xhtml': page('Found.'),
      }),
    );
    // The flag that says a name is UTF-8 is bit 11 of each header's flags.
    for (const [signature, at] of [
      ['PK\x03\x04', 6],
      ['PK\x01\x02', 8],
    ] as const)
      for (let i = zip.indexOf(signature); i >= 0; i = zip.indexOf(signature, i + 4))
        zip.writeUInt16LE(zip.readUInt16LE(i + at) & ~0x800, i + at);
    fs.writeFileSync(file, zip);
    const out = path.join(tmp, 'out-names');
    await extractEpub(file, 'b', out);
    expect(loadChapterText(out, 0)).toContain('Found.');
  });
});

it('fails, rather than index a blank book, when none of its pages are there', async () => {
  await expect(read({ 'OEBPS/content.opf': opf() })).rejects.toThrow(/None of the chapters/);
});
