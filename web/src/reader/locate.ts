/**
 * Places in a book, and where they are on the page: locators from offsets,
 * offsets from links, and whether a span of text is on screen.
 */
import type { EbookLocator } from '@readport/shared';
import type { ReaderManifest, SentenceIndexEntry } from '../lib/types';
import { domToOffset, rangeForSpan, type TextMap } from './textmap';
import { paceOffset, type Cue } from './readalong';
import { canPaint, paintRanges } from './paint';
import { hostOrigin } from './overlay';
import type { JumpReason } from './continuity';

export function pctFor(manifest: ReaderManifest, spineIdx: number, charOffset: number): number {
  const ch = manifest.chapters[spineIdx];
  if (!ch || manifest.totalChars === 0) return 0;
  return Math.min(1, Math.max(0, (ch.cumChars + charOffset) / manifest.totalChars));
}

export function locatorAt(
  manifest: ReaderManifest,
  sentences: SentenceIndexEntry[],
  spineIdx: number,
  charOffset: number,
): EbookLocator {
  const sent = sentences.find((s) => charOffset >= s.start && charOffset < s.end);
  return {
    medium: 'ebook',
    spineIdx,
    charOffset,
    sentenceId: sent?.id,
    pct: pctFor(manifest, spineIdx, charOffset),
  };
}

export function interceptLink(
  e: React.MouseEvent,
  manifest: ReaderManifest | null,
  currentSpine: number,
  gotoChapter: (
    s: number,
    off: number,
    intent: 'seek' | 'open',
    fragment: string | undefined,
    reason: JumpReason,
  ) => void,
): void {
  const a = (e.target as Element).closest('a');
  if (!a) return;
  const internal = a.getAttribute('data-rp-href');
  if (internal) {
    e.preventDefault();
    const [file, frag] = internal.split('#');
    // "#fn3" (same document) or "chapter.xhtml#fn3" (cross-chapter).
    const target = file ? manifest?.chapters.find((c) => c.href === file) : undefined;
    const spine = target ? target.idx : file ? -1 : currentSpine;
    if (spine >= 0) gotoChapter(spine, 0, 'seek', frag || undefined, 'link');
  } else if ((a.getAttribute('href') ?? '').startsWith('#')) {
    e.preventDefault();
    const frag = (a.getAttribute('href') ?? '').slice(1);
    if (frag) gotoChapter(currentSpine, 0, 'seek', frag, 'link');
  }
}

/** Character offset of the element with `id` (or `name`) inside the chapter. */
export function offsetForFragment(
  content: HTMLElement,
  map: TextMap,
  fragment: string,
): number | null {
  let el: Element | null = null;
  try {
    el = content.querySelector(`[id="${CSS.escape(fragment)}"], a[name="${CSS.escape(fragment)}"]`);
  } catch {
    el = null;
  }
  if (!el) return null;
  // First text node at or after the element.
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if (el.contains(node) || el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) {
      const off = domToOffset(map, node, 0);
      if (off !== null) return off;
    }
    node = walker.nextNode();
  }
  return null;
}

const RTL_LANGS = new Set(['he', 'iw', 'ar', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv']);
export function isRtlLanguage(lang: string | null): boolean {
  if (!lang) return false;
  return RTL_LANGS.has(lang.toLowerCase().split(/[-_]/)[0]!);
}

/**
 * Whether any element of the chapter runs past the foot of the page box by
 * more than a line: columns that never formed, or one element too tall to
 * fragment. A fragmented block reports the union of its fragments, all of
 * them inside the box, so only trapped content reaches below it.
 */
export function trappedContent(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  const limit = box.bottom + Math.max(12, parseFloat(getComputedStyle(el).lineHeight) || 24);
  for (const child of el.querySelectorAll('*')) {
    const r = child.getBoundingClientRect();
    if (r.height > 0 && r.bottom > limit) return true;
  }
  return false;
}

/** Whether a point lies on the selected words, with a little slack for a finger. */
export function tapInSelection(sel: Selection, x: number, y: number): boolean {
  if (!sel.rangeCount) return false;
  for (const r of sel.getRangeAt(0).getClientRects())
    if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6) return true;
  return false;
}

/** A host's content origin as a box, for the marker arithmetic that wants one. */
export function contentOriginBox(host: HTMLElement): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  const o = hostOrigin(host);
  return { ...o, right: o.left + host.scrollWidth, bottom: o.top + host.scrollHeight };
}

/**
 * Whether a character offset is currently on screen.
 *
 * Asked of geometry rather than of offsets, because a two-page spread shows
 * two ranges that are not contiguous and a scroll view shows a window that no
 * offset arithmetic knows the height of. The paginated container clips, so a
 * range on another page has a rect well outside the box.
 */
export function spanOnScreen(
  map: TextMap,
  offset: number,
  box: { left: number; right: number; top: number; bottom: number } | undefined,
): boolean {
  if (!box) return false;
  const range = rangeForSpan(map, offset, offset + 1);
  if (!range) return false;
  const r = range.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  return r.bottom > box.top && r.top < box.bottom && r.right > box.left && r.left < box.right;
}

/**
 * Where the voice is inside a sentence: the pace estimate, held to the
 * sentence's own span, else the sentence's start. Between sentences the
 * estimate walks the gap, which is not this sentence, so it is clamped.
 */
export function spokenOffset(cues: Cue[], cue: Cue, bookMs: number): number {
  const at = paceOffset(cues, bookMs);
  if (at === null) return cue.charStart;
  return Math.min(cue.charEnd - 1, Math.max(cue.charStart, Math.round(at)));
}

/** The same box, moved down the page by `dy`: where a glide will leave it. */
export function shifted(b: DOMRect, dy: number) {
  return { left: b.left, right: b.right, top: b.top + dy, bottom: b.bottom + dy };
}

/** Which handoff is on the page: a clear meant for an earlier one leaves a later one alone. */
let handoffSeq = 0;

export function paintHandoff(map: TextMap, start: number, end: number): () => void {
  if (!canPaint()) return () => {};
  const r = rangeForSpan(map, start, end);
  if (!r) return () => {};
  const mine = ++handoffSeq;
  paintRanges('rp-handoff', [r]);
  let cleared = false;
  const clear = () => {
    if (cleared) return;
    cleared = true;
    setTimeout(() => {
      if (handoffSeq === mine) paintRanges('rp-handoff', []);
    }, 400);
  };
  setTimeout(clear, 12000);
  return clear;
}
