import { isUtf8 } from 'node:buffer';

/**
 * The text of a file inside an EPUB.
 *
 * The format allows UTF-8 and UTF-16, and older tools wrote whatever the
 * machine they ran on used: a Hebrew book in windows-1255 came out as a page
 * of replacement characters. Bytes that are valid UTF-8 are read as that
 * whatever the file claims - no other encoding's text passes for it by
 * accident - and only bytes that are not are read as what it declares.
 */
export function decodeText(buf: Buffer): string {
  const [a, b] = buf;
  if ((a === 0xff && b === 0xfe) || (a === 0x3c && b === 0))
    return new TextDecoder('utf-16le').decode(buf);
  if ((a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c))
    return new TextDecoder('utf-16be').decode(buf);
  if (isUtf8(buf)) return buf.toString('utf8');
  const head = buf.subarray(0, 2048).toString('latin1');
  const declared =
    /^\s*<\?xml[^>]*\bencoding=["']([\w.:-]+)["']/i.exec(head)?.[1] ??
    /<meta[^<>]+charset=["']?([\w.:-]+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(buf);
  } catch {
    return buf.toString('utf8'); // an encoding nobody has heard of
  }
}
