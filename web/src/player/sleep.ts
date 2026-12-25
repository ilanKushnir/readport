/**
 * Where a chapter ended while the narration played on from one moment to the
 * next, or null when none did.
 *
 * Asked about a stretch of time rather than "are we near the end": the audio
 * reports where it is four times a second, and at twice the speed, or with
 * the screen off, a look at one moment steps straight over the end and the
 * sleep timer plays on into the night. Each chapter ends where the next one
 * starts; the last ends with the book, which stops by itself.
 */
export function chapterEndPassed(
  chapters: readonly { startMs?: number | null }[],
  fromMs: number,
  toMs: number,
): number | null {
  for (const { startMs } of chapters.slice(1))
    if (startMs != null && fromMs < startMs && startMs <= toMs) return startMs;
  return null;
}
