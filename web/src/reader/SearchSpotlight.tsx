import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client';
import { useFocusTrap, useScrollLock } from '../components/ui';
import { IconClose, IconSearch } from '../components/icons';
import { useT } from '../i18n';

interface SearchMatch {
  spineIdx: number;
  charOffset: number;
  matchLength: number;
  before: string;
  match: string;
  after: string;
  chapterTitle: string | null;
}

/**
 * Search, the way a launcher does it: one field near the top of the screen,
 * the matches filling in under it as the words are typed, the page dimmed
 * behind. Enter opens the first match; Escape or a tap outside puts it away.
 *
 * The server returns each hit already split into what came before it, the hit
 * itself, and what came after, so the row can mark the words without
 * re-finding them in the excerpt - re-finding would mark the wrong occurrence
 * whenever a word appears twice inside sixty characters.
 */
export function SearchSpotlight({
  bookId,
  onClose,
  onJump,
}: {
  bookId: string;
  onClose: () => void;
  onJump: (spineIdx: number, charOffset: number, text: string) => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The words `results` are the matches of. */
  const [searched, setSearched] = useState('');
  /** Enter was pressed before the matches were in: it opens the first of them when they are. */
  const [openFirst, setOpenFirst] = useState(false);
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useFocusTrap(ref, onClose);
  useScrollLock();
  // After the trap has moved focus into the dialog: the field is the
  // dialog, and the words are typed into it straight away.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const term = q.trim();

  // Searched as it is typed, a beat after the last key: there is no button
  // to press, and a search run on every keystroke would race itself.
  useEffect(() => {
    if (term.length < 2) {
      setResults(null);
      setFailed(false);
      setBusy(false);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const res = await api<{ matches: SearchMatch[] }>(
          `/api/books/${bookId}/search?q=${encodeURIComponent(term)}`,
        );
        if (!alive) return;
        setResults(res.matches);
        setSearched(term);
        setFailed(false);
      } catch {
        // "No matches" and "the search did not run" are different answers,
        // and telling them apart is the difference between trusting the
        // book and trusting the network.
        if (!alive) return;
        setResults([]);
        setSearched(term);
        setFailed(true);
      } finally {
        if (alive) setBusy(false);
      }
    }, 240);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [term, bookId]);

  // The first match of the words in the field - never of the ones before them.
  const first = searched === term ? results?.[0] : undefined;
  useEffect(() => {
    if (openFirst && first) onJump(first.spineIdx, first.charOffset, first.match);
  }, [openFirst, first]);

  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        className="spot"
        role="dialog"
        aria-modal="true"
        aria-label={t('reader.search.title')}
        tabIndex={-1}
        ref={ref}
      >
        <form
          className="spot__field"
          onSubmit={(e) => {
            e.preventDefault();
            setOpenFirst(true);
          }}
        >
          <IconSearch size={20} />
          <input
            className="spot__input"
            type="search"
            placeholder={t('reader.search.placeholder')}
            aria-label={t('reader.search.input')}
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpenFirst(false);
            }}
            // Enter opens the first match. Said here as well as on the
            // form: a form with no submit button does not submit itself
            // from every keyboard.
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              setOpenFirst(true);
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {busy ? (
            <span className="spot__busy" aria-hidden="true" />
          ) : (
            q.length > 0 && (
              <button
                type="button"
                className="spot__clear"
                onClick={() => setQ('')}
                aria-label={t('reader.search.clear')}
              >
                <IconClose size={12} />
              </button>
            )
          )}
        </form>
        {results !== null && (
          <div className="spot__results">
            {results.length > 0 && (
              <p className="search-count" role="status">
                {results.length === 100
                  ? t('reader.search.firstMatches', { n: 100 })
                  : t('reader.search.matches', { n: results.length })}
              </p>
            )}
            {results.length === 0 ? (
              <p className="spot__none">
                {failed ? t('reader.search.failed') : t('reader.search.none')}
              </p>
            ) : (
              results.map((r, i) => (
                <button
                  key={`${r.spineIdx}-${r.charOffset}-${i}`}
                  className="list-row search-hit"
                  onClick={() => onJump(r.spineIdx, r.charOffset, r.match)}
                >
                  <span className="grow" style={{ whiteSpace: 'normal' }}>
                    <span className="search-hit__chapter">
                      {r.chapterTitle ?? t('common.chapterN', { n: r.spineIdx + 1 })}
                    </span>
                    <span className="search-hit__text">
                      {r.before}
                      <mark className="search-hit__mark">{r.match}</mark>
                      {r.after}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
