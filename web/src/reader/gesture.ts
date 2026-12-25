/** What a press on the page was: a swipe that turns it, a tap, or neither. */
export type PageGesture = 'next' | 'prev' | 'tap' | null;

export function pageGesture(
  press: { dx: number; dy: number; ms: number; mouse: boolean },
  rtl: boolean,
): PageGesture {
  const { dx, dy, ms, mouse } = press;
  // Dragged sideways with a mouse is words being selected, however quickly.
  if (!mouse && Math.abs(dx) > 48 && Math.abs(dy) < 60 && ms < 600)
    return dx < 0 === rtl ? 'prev' : 'next';
  return Math.abs(dx) < 8 && Math.abs(dy) < 8 ? 'tap' : null;
}

/**
 * How far a "page" moves the text in scroll view: as much as can be read at
 * once, less a line, so the eye keeps its place and no line is passed over
 * behind a bar.
 */
export function scrollStep(height: number, covered: number, lineHeight: number): number {
  return Math.max(lineHeight, height - covered - lineHeight);
}
