import { type MessageKey } from '../i18n/messages/en';
import { timeoutSignal } from './timeout';

/**
 * Honest per-browser audio format support. FLAC/OGG/Opus are detected by the
 * scanner but are NOT universally playable (Safari/iOS notably lacks Ogg
 * containers); the UI must disable Listen with an explanation rather than
 * failing after the player opens.
 */

const FORMAT_MIME: Record<string, string> = {
  m4b: 'audio/mp4',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  ogg: 'audio/ogg; codecs="vorbis"',
  opus: 'audio/ogg; codecs="opus"',
};

export interface AudioSupport {
  /** '' | 'maybe' | 'probably' from canPlayType; 'unknown' when untestable. */
  level: 'probably' | 'maybe' | 'unsupported' | 'unknown';
  supported: boolean;
  /**
   * Honest user-facing explanation when unsupported, as a catalog key whose
   * `{format}` argument is `format`: `t(reason, { format })`.
   */
  reason: MessageKey | null;
  /** The format the reason names, upper-cased for display. */
  format: string | null;
}

export function audioFormatSupport(format: string, probe?: (mime: string) => string): AudioSupport {
  const fmt = format.toLowerCase();
  // Multi-track books report 'multi'; per-track formats decide, so treat the
  // container list as unknown here and let per-track checks refine it.
  const mime = FORMAT_MIME[fmt];
  if (!mime) return { level: 'unknown', supported: true, reason: null, format: null };
  let canPlay: string;
  try {
    if (probe) {
      canPlay = probe(mime);
    } else if (typeof Audio !== 'undefined') {
      canPlay = new Audio().canPlayType(mime);
    } else {
      return { level: 'unknown', supported: true, reason: null, format: null };
    }
  } catch {
    return { level: 'unknown', supported: true, reason: null, format: null };
  }
  if (canPlay === 'probably' || canPlay === 'maybe') {
    return { level: canPlay, supported: true, reason: null, format: null };
  }
  return {
    level: 'unsupported',
    supported: false,
    reason: 'library.book.audioUnsupported',
    format: fmt.toUpperCase(),
  };
}

/**
 * Why an audio element gave up: the file, or the way to it.
 *
 * Its own error does not tell them apart - a server that cannot be reached
 * comes back as a source it cannot play - so the file is asked for one byte.
 */
export async function audioFailure(
  code: number | undefined,
  src: string,
): Promise<'format' | 'connection'> {
  if (code === 2) return 'connection'; // MEDIA_ERR_NETWORK
  try {
    const res = await fetch(src, {
      headers: { range: 'bytes=0-0' },
      signal: timeoutSignal(10_000),
    });
    return res.ok ? 'format' : 'connection';
  } catch {
    return 'connection';
  }
}

/** Support across a book's tracks: unsupported if ANY track format is unplayable. */
export function bookAudioSupport(
  formats: string[],
  probe?: (mime: string) => string,
): AudioSupport {
  for (const f of formats) {
    const s = audioFormatSupport(f, probe);
    if (!s.supported) return s;
  }
  return { level: 'probably', supported: true, reason: null, format: null };
}
