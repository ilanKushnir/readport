export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '–';
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Text set into a line of another direction - a Hebrew title in an English
 * sentence, "8.3 MB" in a Hebrew one - kept whole and in its own direction,
 * so the words and numbers around it stay where they were put.
 */
export const isolate = (s: string): string => `\u2068${s}\u2069`;
