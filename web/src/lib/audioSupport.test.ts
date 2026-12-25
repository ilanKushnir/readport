import { describe, expect, it, vi } from 'vitest';
import { audioFailure, audioFormatSupport, bookAudioSupport } from './audioSupport';

/** Simulated canPlayType tables. */
const safari = (mime: string) => (/audio\/mp4|audio\/mpeg|audio\/flac/.test(mime) ? 'maybe' : '');
const chrome = (mime: string) => (mime.startsWith('audio/') ? 'probably' : '');

describe('audioFormatSupport', () => {
  it('marks Ogg/Opus unsupported on a Safari-like browser with an honest reason', () => {
    const ogg = audioFormatSupport('ogg', safari);
    expect(ogg.supported).toBe(false);
    expect(ogg.reason).toBe('library.book.audioUnsupported');
    expect(ogg.format).toBe('OGG');
    const opus = audioFormatSupport('opus', safari);
    expect(opus.supported).toBe(false);
  });

  it('accepts everything on a Chrome-like browser', () => {
    for (const f of ['m4b', 'm4a', 'mp3', 'flac', 'ogg', 'opus']) {
      expect(audioFormatSupport(f, chrome).supported).toBe(true);
    }
  });

  it('treats unknown formats as unknown rather than blocking playback', () => {
    expect(audioFormatSupport('multi', safari).level).toBe('unknown');
    expect(audioFormatSupport('multi', safari).supported).toBe(true);
  });
});

describe('bookAudioSupport', () => {
  it('a single unsupported track makes the book unsupported', () => {
    const s = bookAudioSupport(['mp3', 'opus'], safari);
    expect(s.supported).toBe(false);
    expect(s.format).toBe('OPUS');
  });

  it('all-supported tracks pass', () => {
    expect(bookAudioSupport(['mp3', 'm4b'], safari).supported).toBe(true);
  });
});

describe('audioFailure', () => {
  const server = (answer: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(answer));

  it('blames the file only when the file can be had', async () => {
    server(async () => new Response(new Uint8Array(1), { status: 206 }));
    expect(await audioFailure(4, '/track')).toBe('format');
    expect(await audioFailure(2, '/track')).toBe('connection');
    server(async () => new Response(null, { status: 502 }));
    expect(await audioFailure(4, '/track')).toBe('connection');
    server(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await audioFailure(4, '/track')).toBe('connection');
  });
});
