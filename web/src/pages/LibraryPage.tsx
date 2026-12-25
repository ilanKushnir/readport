import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom';
import {
  AUTO_SHELVES,
  type AutoShelfId,
  type BookSummary,
  type FacetKind,
  type FacetValue,
  UNKNOWN_LANGUAGE,
  formatFacet,
  isFacetKind,
} from '@readport/shared';
import { api, ApiError } from '../api/client';
import { useShelves } from '../state/shelves';
import { StatsStrip } from '../stats/StatsStrip';
import { useFacets } from '../state/facets';
import { useSession } from '../state/session';
import { useT } from '../i18n';
import { useFormat } from '../i18n/useFormat';
import { type MessageKey } from '../i18n/messages/en';
import { ReadingNow } from './ReadingNow';
import {
  anchorOf,
  placeIn,
  recallAnswer,
  recallView,
  rememberAnswer,
  rememberPlace,
  rememberView,
  restorePlace,
} from './libraryMemory';
import { AddToSheet } from '../components/AddToSheet';
import { Cover, EmptyState, useToast } from '../components/ui';
import { LanguagePicker } from '../components/LanguagePicker';
import { EditBar, type EditChange } from '../components/EditBar';
import { HiddenMark } from '../components/HiddenMark';
import {
  IconAlert,
  IconBookOpen,
  IconCheck,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconHeadphones,
  IconLibrary,
  IconLink,
  IconSwitch,
  IconList,
  IconOffline,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShelf,
} from '../components/icons';
import {
  cachedBookSummary,
  cancelDownload,
  downloadErrorKey,
  downloadFraction,
  downloadPercent,
  listDownloads,
  preparedFraction,
  startDownload,
  subscribeDownloads,
  type DownloadState,
} from '../offline/downloads';
import '../styles/languages.css';

type Kind = 'all' | 'ebook' | 'audio';
type Sort = 'title' | 'author' | 'recent' | 'added';

interface LibraryData {
  books: BookSummary[];
  /**
   * The Continue band, most recently touched first. Whole summaries rather
   * than ids into `books`: the grid collapses a pair to one card, and the
   * edition in progress is not always the one the card stands for.
   */
  continueRail: BookSummary[];
  scanActive: boolean;
}

/** The last answer a view had, as this page keeps it (libraryMemory). */
interface Answer {
  data: LibraryData;
  shelfName: string | null;
  missingCount: number;
}

/** Which shelf this page is showing, worked out from the route. */
type Showing =
  | { kind: 'library' }
  | { kind: 'auto'; id: AutoShelfId }
  | { kind: 'device' }
  /** An admin's: the books hidden from everybody else. */
  | { kind: 'hidden' }
  | { kind: 'user'; id: string }
  /** One value of one of the library's own groupings - a genre, a narrator. */
  | { kind: 'facet'; facet: FacetKind; value: string };

const AUTO_IDS = AUTO_SHELVES.map((s) => s.id) as string[];

/**
 * The languages a `?lang=he,en` address names: lower-cased codes and
 * `unknown`, each once, in the address's own order. Anything that is not
 * a code is dropped rather than sent on.
 */
function parseLangParam(raw: string | null): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const v = part.trim().toLowerCase();
    if (
      (v === UNKNOWN_LANGUAGE || /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})?$/.test(v)) &&
      !out.includes(v)
    )
      out.push(v);
  }
  return out;
}

/** Whether a book's language is one of the chosen ones; no language at all is "unknown". */
function inLanguages(language: string | null, langs: string[]): boolean {
  const base = (language ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return base ? langs.includes(base) : langs.includes(UNKNOWN_LANGUAGE);
}

/**
 * The order a shelf opens in. Inside "Recently added" the point IS recency,
 * and Reading Now is defined as most recent first, so those two start on
 * their own order rather than on the alphabet.
 */
function defaultSort(shelfKey: string): Sort {
  return shelfKey === 'auto:recently-added'
    ? 'added'
    : shelfKey === 'auto:reading-now'
      ? 'recent'
      : 'title';
}

/** The request that answers a view: what `load` fetches, and what its answer is remembered under. */
function requestFor(
  showing: Showing,
  query: string,
  kind: Kind,
  langKey: string,
  sort: Sort,
): string {
  if (showing.kind === 'user') {
    return `/api/shelves/${showing.id}/books?sort=${sort === 'recent' ? 'manual' : sort}`;
  }
  const params = new URLSearchParams();
  if (query.trim()) params.set('query', query.trim());
  if (kind !== 'all') params.set('kind', kind);
  if (langKey) params.set('lang', langKey);
  if (showing.kind === 'auto') params.set('filter', showing.id);
  if (showing.kind === 'hidden') params.set('filter', 'hidden');
  if (showing.kind === 'facet') params.set('facet', formatFacet(showing.facet, showing.value));
  // What this browser downloaded is decided here, not by the server, and
  // a downloaded audiobook must not vanish behind its undownloaded ebook.
  if (showing.kind === 'device') params.set('collapse', 'none');
  params.set('sort', sort);
  return `/api/library?${params}`;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function LibraryPage() {
  const t = useT();
  const f = useFormat();
  const params = useParams();
  const { overview, refresh, refreshDownloads } = useShelves();
  const { setScope, groups, scopedCounts, refresh: refreshFacets } = useFacets();
  const { user } = useSession();
  const toast = useToast();
  // The language lives in the address - `?lang=he` - so it survives a
  // reload and Back undoes a choice, like any other move. One language at a
  // time: an older address that names several keeps only the first.
  const [searchParams, setSearchParams] = useSearchParams();
  const langs = useMemo(() => parseLangParam(searchParams.get('lang')).slice(0, 1), [searchParams]);
  const langKey = langs.join(',');
  const setLangs = useCallback(
    (next: string[]) => {
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (next.length > 0) params.set('lang', next.join(','));
        else params.delete('lang');
        return params;
      });
    },
    [setSearchParams],
  );
  const showing = useMemo<Showing>(() => {
    if (params.shelfId) return { kind: 'user', id: params.shelfId };
    if (params.facetKind && params.facetValue && isFacetKind(params.facetKind)) {
      return { kind: 'facet', facet: params.facetKind, value: params.facetValue };
    }
    if (params.autoShelf === 'on-this-device') return { kind: 'device' };
    if (params.autoShelf === 'hidden') return { kind: 'hidden' };
    if (params.autoShelf && AUTO_IDS.includes(params.autoShelf)) {
      return { kind: 'auto', id: params.autoShelf as AutoShelfId };
    }
    return { kind: 'library' };
  }, [params.shelfId, params.autoShelf, params.facetKind, params.facetValue]);

  const shelfKey =
    showing.kind === 'library'
      ? 'library'
      : showing.kind === 'facet'
        ? `facet:${showing.facet}:${showing.value}`
        : `${showing.kind}:${'id' in showing ? showing.id : ''}`;
  /**
   * The view as the way back knows it: which shelf, in which language. It
   * keeps its search, format, order, last answer and scroll for as long as
   * the app is open (libraryMemory), so coming back to it - by the back
   * gesture, the back button or the Library tab - is coming back to it.
   */
  const viewKey = `${shelfKey}|${langKey}`;
  const [remembered] = useState(() => recallView<Kind, Sort>(viewKey));

  const [query, setQuery] = useState(remembered?.query ?? '');
  const debouncedQuery = useDebounced(query, 220);
  const [kind, setKind] = useState<Kind>(remembered?.kind ?? 'all');
  const kindSeg = useRef<HTMLDivElement>(null);
  useSegmentsFit(kindSeg);
  const [sort, setSort] = useState<Sort>(remembered?.sort ?? defaultSort(shelfKey));
  const requestKey = requestFor(showing, debouncedQuery, kind, langKey, sort);
  const [firstAnswer] = useState(() => recallAnswer<Answer>(requestKey));

  const [data, setData] = useState<LibraryData | null>(firstAnswer?.data ?? null);
  /** The request the page's books answered, so the scroll is put back only onto its own view. */
  const [dataFor, setDataFor] = useState<string | null>(firstAnswer ? requestKey : null);
  const [shelfName, setShelfName] = useState<string | null>(firstAnswer?.shelfName ?? null);
  const [missingCount, setMissingCount] = useState(firstAnswer?.missingCount ?? 0);
  /** This shelf answered 404: it was removed, here or on another device. */
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [offlineBooks, setOfflineBooks] = useState<BookSummary[] | null>(null);
  /** What this device is fetching right now - shown on the On-this-device shelf. */
  const [active, setActive] = useState<DownloadState[]>([]);
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set());
  const [addTo, setAddTo] = useState<BookSummary | null>(null);
  /**
   * Edit mode: a card chooses its book instead of opening it, and the bar at
   * the foot of the grid changes every book chosen at once. Chosen books are
   * kept with the summary they were chosen as, so a search can narrow the
   * grid without letting go of what was chosen before it.
   */
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<Map<string, BookSummary>>(() => new Map());
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const requestSeq = useRef(0);
  const chipsRef = useRef<HTMLElement>(null);

  // Arriving at a different shelf starts it as it was last left - or fresh,
  // the first time. Not on arriving at the page itself: the state above
  // was already read from what this view was left at.
  const shelfShown = useRef(shelfKey);
  useEffect(() => {
    if (shelfShown.current === shelfKey) return;
    shelfShown.current = shelfKey;
    const left = recallView<Kind, Sort>(viewKey);
    setData(null);
    setDataFor(null);
    setOfflineBooks(null);
    setSort(left?.sort ?? defaultSort(shelfKey));
    setQuery(left?.query ?? '');
    setKind(left?.kind ?? 'all');
    setEditing(false);
    setChosen(new Map());
    // Only the shelf moves this; the view key comes along with it.
  }, [shelfKey]);

  // The chip you are on must be the chip you can see; a row that scrolls
  // sideways can otherwise hide the answer to "where am I".
  useEffect(() => {
    chipsRef.current
      ?.querySelector('.is-current')
      ?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [shelfKey, overview?.shelves.length]);

  const loadDownloads = useCallback(async () => {
    const list = await listDownloads();
    setDownloaded(new Set(list.filter((d) => d.status === 'done').map((d) => d.bookId)));
    setActive(
      list
        .filter((d) => d.status === 'downloading' || d.status === 'error')
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    );
    return list;
  }, []);

  // The sidebar's counts describe this view: a search, a format, a progress
  // shelf, or - for the one shelf the server cannot see - the downloads here.
  useEffect(() => {
    const q = debouncedQuery.trim();
    const k = kind === 'all' ? undefined : kind;
    if (showing.kind === 'device') {
      setScope({
        query: q || undefined,
        kind: k,
        lang: langKey || undefined,
        ids: [...downloaded],
      });
      return;
    }
    if (showing.kind === 'auto' || showing.kind === 'hidden' || q || k || langKey) {
      setScope({
        query: q || undefined,
        kind: k,
        lang: langKey || undefined,
        filter:
          showing.kind === 'auto' ? showing.id : showing.kind === 'hidden' ? 'hidden' : undefined,
      });
      return;
    }
    setScope(null);
  }, [showing, debouncedQuery, kind, langKey, downloaded, setScope]);
  useEffect(() => () => setScope(null), [setScope]);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    const key = requestFor(showing, debouncedQuery, kind, langKey, sort);
    // What this view showed last time, at once, while the fresh answer loads.
    const kept = recallAnswer<Answer>(key);
    if (kept) {
      setData(kept.data);
      setShelfName(kept.shelfName);
      setMissingCount(kept.missingCount);
      setDataFor(key);
      setError(null);
      setOfflineBooks(null);
    }
    const show = (answer: Answer) => {
      rememberAnswer(key, answer);
      setData(answer.data);
      setShelfName(answer.shelfName);
      setMissingCount(answer.missingCount);
      setDataFor(key);
      setError(null);
      setOfflineBooks(null);
    };
    try {
      setGone(false);
      if (showing.kind === 'user') {
        const res = await api<{
          shelf: { name: string };
          books: BookSummary[];
          missingCount: number;
        }>(key);
        if (seq !== requestSeq.current) return;
        show({
          data: { books: res.books, continueRail: [], scanActive: false },
          shelfName: res.shelf.name,
          missingCount: res.missingCount,
        });
        return;
      }
      const res = await api<LibraryData>(key);
      if (seq !== requestSeq.current) return;
      show({ data: res, shelfName: null, missingCount: 0 });
    } catch (err) {
      if (seq !== requestSeq.current) return;
      if (showing.kind === 'auto' && showing.id === 'reading-now') {
        // An unavailable filtered shelf must never masquerade as the whole library.
        setData(null);
        setDataFor(key);
        setOfflineBooks([]);
        setError('library.readingNowRefreshFailed');
        return;
      }
      // A shelf that is not there is not a connection problem. Deleting a
      // shelf on another device used to leave this page telling you to check
      // the server.
      if (showing.kind === 'user' && err instanceof ApiError && err.status === 404) {
        setGone(true);
        setData({ books: [], continueRail: [], scanActive: false });
        setDataFor(key);
        setShelfName(null);
        setMissingCount(0);
        setError(null);
        setOfflineBooks(null);
        return;
      }
      // The server answered, badly, and this view is already on the screen:
      // it stays, and says so. Only a view with nothing to show gives way.
      if (kept && err instanceof ApiError && err.status !== 0) {
        setError('library.loadFailed');
        return;
      }
      // Offline (or server down): fall back to the titles downloaded into
      // this browser, read entirely from local storage.
      const list = await loadDownloads();
      const summaries = await Promise.all(
        list.filter((d) => d.status === 'done').map((d) => cachedBookSummary(d.bookId)),
      );
      const books = summaries.filter((b): b is BookSummary => !!b);
      // What was remembered is not what can be opened now: the downloads are.
      setData(null);
      setDataFor(key);
      setOfflineBooks(books);
      setError(books.length > 0 ? 'library.offlineShowingDownloads' : 'library.loadFailed');
    }
  }, [debouncedQuery, kind, langKey, sort, showing, loadDownloads]);

  // Asked again when a session that started offline finds the server.
  useEffect(() => {
    void load();
  }, [load, user?.id]);

  /* ------------------------------------------- where the view was left */

  const mainRef = useRef<HTMLElement>(null);
  /** The view whose scroll has been put back; nothing is remembered over it before then. */
  const placedFor = useRef<string | null>(null);
  /** Stops holding a restored place, while one is being held. */
  const holding = useRef<(() => void) | null>(null);

  // Its search, format and order, as they change.
  useEffect(() => {
    rememberView(viewKey, { query, kind, sort, place: recallView(viewKey)?.place ?? null });
  }, [viewKey, query, kind, sort]);

  // The scroll goes back once the view's own books are drawn: to where the
  // view was left, or to its top the first time it is shown. Before paint,
  // so it is never seen at the top first.
  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main || placedFor.current === viewKey || dataFor !== requestKey) return;
    placedFor.current = viewKey;
    holding.current?.();
    const place = recallView(viewKey)?.place;
    if (place) {
      holding.current = restorePlace(main, place, {
        onDone: () => {
          holding.current = null;
        },
      });
    } else {
      main.scrollTop = 0;
    }
  }, [viewKey, requestKey, dataFor]);

  // And is remembered as the reader scrolls - not while a place is still
  // being put back, which would remember the way there instead.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let raf = 0;
    const save = () => {
      raf = 0;
      if (placedFor.current !== viewKey || holding.current) return;
      rememberPlace(viewKey, placeIn(main));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(save);
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      main.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [viewKey]);
  useEffect(() => () => holding.current?.(), []);

  /** The book opened from here holds the place: coming back finds its card where it was. */
  const holdPlaceAt = (e: React.MouseEvent) => {
    const main = mainRef.current;
    const card = (e.target as Element).closest('[data-book]');
    if (!main || !card || placedFor.current !== viewKey) return;
    holding.current?.();
    rememberPlace(viewKey, { top: main.scrollTop, anchor: anchorOf(card, main) });
  };
  useEffect(() => {
    void loadDownloads();
  }, [loadDownloads]);

  // A download is usually started from another page (or another tab), and
  // is heard here as it goes (subscribeDownloads) - the list read again at
  // most twice a second, rather than polled for as long as one ran and
  // missed when one began after this page opened.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribeDownloads(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void loadDownloads();
      }, 500);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [loadDownloads]);

  // Poll while a scan is active so states progress live.
  useEffect(() => {
    if (data?.scanActive && !pollRef.current) {
      pollRef.current = setInterval(() => void load(), 2500);
    } else if (!data?.scanActive && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [data?.scanActive, load]);

  // A download in flight is not in any list yet, so its title has to come
  // from whatever is already loaded, or from the copy the download itself has
  // just cached. Until either exists the row still shows, unnamed - knowing
  // something is downloading matters more than knowing what.
  const [cachedTitles, setCachedTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void (async () => {
      const found: Record<string, string> = {};
      for (const d of active) {
        if (cachedTitles[d.bookId]) continue;
        const b = await cachedBookSummary(d.bookId);
        if (b) found[d.bookId] = b.title;
      }
      if (alive && Object.keys(found).length) setCachedTitles((t) => ({ ...t, ...found }));
    })();
    return () => {
      alive = false;
    };
  }, [active, cachedTitles]);

  const titleFor = useCallback(
    (bookId: string) =>
      data?.books.find((b) => b.id === bookId)?.title ??
      offlineBooks?.find((b) => b.id === bookId)?.title ??
      cachedTitles[bookId] ??
      null,
    [data, offlineBooks, cachedTitles],
  );

  const books = useMemo(() => {
    let source = data?.books ?? offlineBooks ?? [];
    // The one shelf the server cannot answer: what is downloaded lives in
    // this browser, so the filtering happens here and nowhere else.
    if (showing.kind === 'device') {
      // One card per title. A book saved in both formats is one book here as
      // everywhere else, on the ebook's card, and the card's badge says which
      // editions are on the device. It used to be two cards, one per file.
      // Asked for one format, the answer is that edition itself: collapsing
      // to the ebook's card would hide a saved audiobook from "Audiobooks".
      const here = source.filter(
        (b) => downloaded.has(b.id) && (kind === 'all' || b.kind === kind),
      );
      const shown = new Set<string>();
      source = [];
      for (const b of here) {
        const pair = b.pair && b.pair.status !== 'candidate' ? b.pair : null;
        if (!pair) {
          source.push(b);
          continue;
        }
        if (shown.has(pair.pairId)) continue;
        shown.add(pair.pairId);
        const partner = here.find((x) => x.id === pair.otherBookId);
        source.push(b.kind === 'audio' && partner?.kind === 'ebook' ? partner : b);
      }
    }
    // The server answers a search itself, except where the list came whole.
    if (showing.kind === 'user' || showing.kind === 'device' || offlineBooks) {
      const needle = debouncedQuery.trim().toLowerCase();
      if (needle) {
        source = source.filter(
          (b) =>
            b.title.toLowerCase().includes(needle) ||
            (b.author ?? '').toLowerCase().includes(needle) ||
            (b.series ?? '').toLowerCase().includes(needle),
        );
      }
      if (kind !== 'all') source = source.filter((b) => b.kind === kind);
    }
    // The server narrows by language too; doing it here as well answers a
    // user shelf, the downloads, an offline fallback and a server one
    // version behind, which sends every language back.
    if (langs.length > 0) source = source.filter((b) => inLanguages(b.language, langs));
    return source;
  }, [data, offlineBooks, showing, downloaded, debouncedQuery, kind, langs]);

  // A reload brings each chosen book's summary up to date - hidden or not,
  // its language - so the bar offers what is true of the books now.
  useEffect(() => {
    setChosen((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Map(prev);
      for (const b of books) {
        if (next.has(b.id) && next.get(b.id) !== b) {
          next.set(b.id, b);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [books]);
  // Edit mode needs the server, and books to edit: not offline, not on
  // Reading Now (a list of places, not a grid), not on a shelf now empty.
  const canEdit =
    !gone &&
    !!data &&
    !offlineBooks &&
    books.length > 0 &&
    !(showing.kind === 'auto' && showing.id === 'reading-now');
  const stopEditing = useCallback(() => {
    setEditing(false);
    setChosen(new Map());
  }, []);
  useEffect(() => {
    if (!canEdit && editing) stopEditing();
  }, [canEdit, editing, stopEditing]);
  // A book just added to Calibre should not wait for the hourly rescan, nor
  // send the admin to Settings to ask for it. The scan reports itself through
  // scanActive, so reloading once is enough to start the banner and the poll.
  const canRescan =
    user?.role === 'admin' && showing.kind === 'library' && !!data && !offlineBooks && !editing;
  const [rescanning, setRescanning] = useState(false);
  const rescan = async () => {
    setRescanning(true);
    try {
      await api('/api/library/rescan', { method: 'POST' });
      toast.show(t('settings.libraries.rescanQueued'));
      await load();
    } catch {
      toast.show(t('settings.libraries.rescanFailed'));
    } finally {
      setRescanning(false);
    }
  };
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // A sheet open over the grid takes its own Escape.
      if (document.querySelector('[role="dialog"]')) return;
      stopEditing();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editing, stopEditing]);
  const toggleChosen = useCallback((b: BookSummary) => {
    setChosen((prev) => {
      const next = new Map(prev);
      if (next.has(b.id)) next.delete(b.id);
      else next.set(b.id, b);
      return next;
    });
  }, []);
  const allChosen = books.length > 0 && books.every((b) => chosen.has(b.id));
  const afterEdit = useCallback(
    (change: EditChange, ids: string[]) => {
      // Books that left this list leave the choice with it.
      if (change === 'removed' || (change === 'shown' && showing.kind === 'hidden')) {
        setChosen((prev) => {
          const next = new Map(prev);
          for (const id of ids) next.delete(id);
          return next;
        });
      }
      void load();
      void refresh();
      if (change !== 'shelved' && change !== 'removed') void refreshFacets();
    },
    [load, refresh, refreshFacets, showing.kind],
  );

  const continueBooks = data?.continueRail ?? [];
  const hero = continueBooks[0] ?? null;
  const rail = continueBooks.slice(1);
  // The home's top - what you are reading, your week, the library's totals -
  // stays put whatever the list below is narrowed to. It used to go the
  // moment a format, a language or a search was chosen, and everything under
  // it jumped up the screen, the control just pressed included: the reader
  // lost their place for the sake of a filter that only ever meant the books.
  const showContinue = showing.kind === 'library' && continueBooks.length > 0;
  // The band shows the eight most recent; the number beside "All in progress"
  // is how many there are, which is what the sidebar already counts.
  const readingNowCount =
    overview?.auto.find((a) => a.id === 'reading-now')?.count ?? continueBooks.length;

  const stats = useMemo(() => {
    const all = data?.books ?? [];
    return {
      ebooks: all.filter((b) => b.kind === 'ebook').length,
      audio: all.filter((b) => b.kind === 'audio').length,
      paired: all.filter((b) => b.pair && b.pair.status !== 'candidate').length / 2,
    };
  }, [data]);

  const heading =
    showing.kind === 'user'
      ? gone
        ? t('library.shelfRemoved')
        : (shelfName ?? t('library.shelf'))
      : showing.kind === 'device'
        ? t('shelves.on-this-device')
        : showing.kind === 'auto'
          ? t(`shelves.${showing.id}` as const)
          : showing.kind === 'hidden'
            ? t('shelves.hidden')
            : showing.kind === 'facet'
              ? showing.facet === 'language'
                ? f.languageListName(showing.value)
                : showing.value
              : t('nav.library');

  const showChips = showing.kind !== 'library' || (overview?.shelves.length ?? 0) > 0;
  // The language chips: only when the library has more than one language
  // to choose between, and not on a shelf that IS one language already.
  const languageGroup = groups.find((g) => g.kind === 'language') ?? null;
  const languageValues = useMemo<FacetValue[]>(() => {
    const values = languageGroup?.values ?? [];
    const known = values.filter((v) => v.value.toLowerCase() !== UNKNOWN_LANGUAGE);
    return known.length >= 2 ? values : [];
  }, [languageGroup]);
  const showLanguages =
    languageValues.length > 0 && !(showing.kind === 'facet' && showing.facet === 'language');
  const languageOptions = useMemo(
    () =>
      languageValues.map((v) => {
        const key = v.value.toLowerCase();
        return {
          value: key,
          count: scopedCounts ? (scopedCounts.get(`language:${key}`) ?? 0) : v.count,
        };
      }),
    [languageValues, scopedCounts],
  );
  const chips = [
    { to: '/', label: t('nav.library'), end: true },
    { to: '/reading-list', label: t('shelves.readingList'), end: false },
    ...AUTO_SHELVES.map((s) => ({
      to: `/shelf/${s.id}`,
      label: t(`shelves.${s.id}` as const),
      end: false,
    })),
    { to: '/shelf/on-this-device', label: t('shelves.on-this-device'), end: false },
    // An admin's, and only while there is something on it - or while it is
    // the shelf in front of them, so the chip they are on stays in the row.
    ...((overview?.hidden ?? 0) > 0 || showing.kind === 'hidden'
      ? [{ to: '/shelf/hidden', label: t('shelves.hidden'), end: false }]
      : []),
    ...(overview?.shelves ?? []).map((s) => ({
      to: `/shelf/u/${s.id}`,
      label: s.name,
      end: false,
    })),
  ];

  return (
    <main
      className="app-main"
      id="main-content"
      tabIndex={-1}
      ref={mainRef}
      onClickCapture={holdPlaceAt}
    >
      <h1 className="visually-hidden">{heading}</h1>

      {/* Moving between shelves on a narrow screen: a swipe and a tap, no
          sheet. A reader with no shelves is not taxed with a control that
          does nothing yet. */}
      {showChips && (
        <nav className="shelf-chips chip-row" aria-label={t('nav.shelves')} ref={chipsRef}>
          {chips.map((c) => (
            <NavLink
              key={c.to}
              to={c.to}
              end={c.end}
              className={({ isActive }) => `chip${isActive ? ' is-current' : ''}`}
            >
              {c.label}
            </NavLink>
          ))}
        </nav>
      )}

      {error && (
        <div className={`banner ${offlineBooks ? '' : 'banner--error'}`} role="alert">
          {offlineBooks ? <IconOffline size={18} /> : <IconAlert size={18} />}
          <span style={{ flex: 1 }}>{t(error)}</span>
          <button className="btn btn--ghost btn--tight" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {showing.kind === 'hidden' && (
        <p className="hidden-lede">
          <IconEyeOff size={16} />
          <span>{t('library.hidden.shelfLede')}</span>
        </p>
      )}

      {missingCount > 0 && (
        <div className="banner" role="note">
          <IconAlert size={16} />
          {t('library.missingOnDrive', { n: missingCount })}
        </div>
      )}

      {showContinue && hero && (
        <section className="band band--continue" aria-labelledby="continue-h">
          <div className="band__head">
            <h2 id="continue-h" className="band__title">
              {t('library.hero.title')}
            </h2>
            {readingNowCount > 1 && (
              <Link className="band__more" to="/shelf/reading-now">
                {t('library.hero.allInProgress', { n: readingNowCount })}
              </Link>
            )}
          </div>
          <HeroCard book={hero} />
          {rail.length > 0 && (
            <div className="continue-rail">
              {rail.map((b) => (
                <ContinueCard key={b.id} book={b} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* This week so far, one tap from the whole picture. Home only: a
          shelf is a question about books, not about the reader. */}
      {showing.kind === 'library' && <StatsStrip />}

      <section className="band band--library" aria-labelledby="library-h">
        <div className="band__head">
          <h2 id="library-h" className="band__title">
            {heading}
            {books.length > 0 && (
              <span className="section-title__count">{f.number(books.length)}</span>
            )}
          </h2>
          <span className="band__side">
            {showing.kind === 'library' && data && (
              <span className="band__stats">
                {t('library.stats', {
                  ebooks: stats.ebooks,
                  audio: stats.audio,
                  paired: Math.round(stats.paired),
                })}
              </span>
            )}
            {canRescan && (
              <button
                type="button"
                className="btn btn--sm btn--ghost btn--icon band__edit band__rescan"
                aria-label={t('settings.libraries.rescanNow')}
                title={t('settings.libraries.rescanNow')}
                aria-busy={rescanning || data.scanActive}
                disabled={rescanning || data.scanActive}
                onClick={() => void rescan()}
              >
                <IconRefresh size={17} />
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                className={`btn btn--sm band__edit ${editing ? 'btn--secondary' : 'btn--ghost'}`}
                aria-pressed={editing}
                title={editing ? undefined : t('library.edit.buttonHint')}
                onClick={() => (editing ? stopEditing() : setEditing(true))}
              >
                {editing ? t('common.done') : t('library.edit.button')}
              </button>
            )}
          </span>
        </div>
        {/* Nothing to search, filter or sort on a shelf that is not there. */}
        {gone ? null : (
          <div className="toolbar">
            <div className="searchbox">
              <IconSearch size={17} />
              <input
                className="input"
                type="search"
                placeholder={t('library.searchPlaceholder')}
                aria-label={t('library.searchLabel')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {/* What to show: the format on the left, the language at the end
                of the same row. */}
            <div className="toolbar__filters">
              <div
                ref={kindSeg}
                className="segmented segmented--inline kind-seg"
                role="group"
                aria-label={t('library.kindGroup')}
              >
                <button aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
                  <IconLibrary size={15} /> {t('library.kind.all')}
                </button>
                <button aria-pressed={kind === 'ebook'} onClick={() => setKind('ebook')}>
                  <IconBookOpen size={15} /> {t('library.kind.ebooks')}
                </button>
                <button aria-pressed={kind === 'audio'} onClick={() => setKind('audio')}>
                  <IconHeadphones size={15} /> {t('library.kind.audiobooks')}
                </button>
              </div>
              {showLanguages && (
                <LanguagePicker
                  options={languageOptions}
                  selected={langs[0] ?? null}
                  onSelect={(value) => setLangs(value ? [value] : [])}
                />
              )}
            </div>
            <label className="visually-hidden" htmlFor="lib-sort">
              {t('library.sortBy')}
            </label>
            <select
              id="lib-sort"
              className="input input--select"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
            >
              <option value="title">{t('library.sort.title')}</option>
              <option value="author">{t('library.sort.author')}</option>
              <option value="recent">
                {showing.kind === 'user' ? t('library.sort.shelfOrder') : t('library.sort.recent')}
              </option>
              <option value="added">{t('library.sort.added')}</option>
            </select>
          </div>
        )}

        {data?.scanActive && (
          <div className="banner" role="status" style={{ marginBlockStart: 'var(--sp-4)' }}>
            <div className="spinner" style={{ width: 16, height: 16 }} />
            {t('library.scanning')}
          </div>
        )}

        {showing.kind === 'device' && active.length > 0 && (
          <DownloadsInProgress
            active={active}
            titleFor={titleFor}
            onChanged={() => void loadDownloads()}
          />
        )}

        {!data && !offlineBooks ? (
          <div className="book-grid" aria-busy="true" style={{ marginBlockStart: 'var(--sp-5)' }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i}>
                <div className="skeleton" style={{ aspectRatio: '2/3' }} />
              </div>
            ))}
          </div>
        ) : showing.kind === 'auto' && showing.id === 'reading-now' && !data ? (
          // The one shelf the server has to answer: what is in progress is
          // progress state, and the downloaded titles this browser holds
          // are not the same list. Saying "nothing here yet" under a banner
          // that says the shelf could not be fetched contradicted itself.
          <EmptyState
            icon={<IconOffline size={40} />}
            title={t('library.readingNow.needsServerTitle')}
          >
            {t('library.readingNow.needsServerBody')}
          </EmptyState>
        ) : books.length === 0 ? (
          <ShelfEmpty
            showing={showing}
            filtered={!!query || kind !== 'all' || langs.length > 0}
            gone={gone}
            scanning={data?.scanActive ?? false}
          />
        ) : showing.kind === 'auto' && showing.id === 'reading-now' ? (
          <ReadingNow
            books={books}
            onReset={(id) => {
              requestSeq.current++;
              setData((current) =>
                current
                  ? { ...current, books: current.books.filter((book) => book.id !== id) }
                  : current,
              );
              void refresh();
            }}
          />
        ) : (
          <div className={`book-grid${editing ? ' is-editing' : ''}`}>
            {books.map((b) => (
              <BookCard
                key={b.id}
                book={b}
                selecting={editing}
                selected={chosen.has(b.id)}
                onToggle={() => toggleChosen(b)}
                offline={downloaded.has(b.id)}
                saved={
                  showing.kind === 'device'
                    ? {
                        own: downloaded.has(b.id),
                        other: !!b.pair && downloaded.has(b.pair.otherBookId),
                      }
                    : undefined
                }
                onAddTo={() => setAddTo(b)}
              />
            ))}
          </div>
        )}
        {editing && (
          <EditBar
            selected={[...chosen.values()]}
            allSelected={allChosen}
            shelf={
              showing.kind === 'user' && shelfName ? { id: showing.id, name: shelfName } : null
            }
            hiddenShelf={showing.kind === 'hidden'}
            onSelectAll={() =>
              setChosen((prev) => {
                const next = new Map(prev);
                for (const b of books) next.set(b.id, b);
                return next;
              })
            }
            onSelectNone={() => setChosen(new Map())}
            onChanged={afterEdit}
          />
        )}
      </section>

      {addTo && (
        <AddToSheet
          bookId={addTo.id}
          title={addTo.title}
          onClose={() => setAddTo(null)}
          onChanged={() => {
            void refreshDownloads();
            if (showing.kind === 'user') void load();
          }}
        />
      )}
    </main>
  );
}

function ShelfEmpty({
  showing,
  filtered,
  gone,
  scanning,
}: {
  showing: Showing;
  filtered: boolean;
  gone: boolean;
  scanning: boolean;
}) {
  const t = useT();
  const f = useFormat();
  const app = t('common.appName');
  if (scanning) {
    // The first screen after setup. Telling the operator to go and configure
    // the folders they configured thirty seconds ago reads as though the
    // wizard did not work.
    return (
      <EmptyState art="library-arriving" title={t('library.empty.scanningTitle')}>
        {t('library.empty.scanningBody', { app })}
      </EmptyState>
    );
  }
  if (gone) {
    return (
      <EmptyState
        icon={<IconShelf size={40} />}
        title={t('library.empty.goneTitle')}
        action={
          <Link className="btn" to="/">
            {t('library.empty.backToLibrary')}
          </Link>
        }
      >
        {t('library.empty.goneBody')}
      </EmptyState>
    );
  }
  if (filtered) {
    return (
      <EmptyState art="no-matches" title={t('library.empty.noMatchesTitle')}>
        {t('library.empty.noMatchesBody')}
      </EmptyState>
    );
  }
  if (showing.kind === 'device') {
    return (
      <EmptyState art="device-empty" title={t('library.empty.deviceTitle')}>
        {t('library.empty.deviceBody')}
      </EmptyState>
    );
  }
  if (showing.kind === 'hidden') {
    return (
      <EmptyState icon={<IconEye size={40} />} title={t('library.empty.autoTitle')}>
        {t('library.empty.auto.hidden')}
      </EmptyState>
    );
  }
  if (showing.kind === 'user') {
    return (
      <EmptyState
        art="shelf-empty"
        title={t('library.empty.shelfTitle')}
        action={
          <Link className="btn" to="/">
            {t('library.empty.browseLibrary')}
          </Link>
        }
      >
        {t('library.empty.shelfBody')}
      </EmptyState>
    );
  }
  if (showing.kind === 'facet') {
    return (
      <EmptyState
        icon={<IconLibrary size={40} />}
        title={t('library.empty.facetTitle', {
          value: showing.facet === 'language' ? f.languageListName(showing.value) : showing.value,
        })}
        action={
          <Link className="btn" to="/">
            {t('library.empty.browseLibrary')}
          </Link>
        }
      >
        {t('library.empty.facetBody', { facet: t(`facets.${showing.facet}` as const) })}
      </EmptyState>
    );
  }
  if (showing.kind === 'auto') {
    return (
      <EmptyState
        icon={showing.id === 'both-formats' ? <IconLink size={40} /> : <IconList size={40} />}
        title={t('library.empty.autoTitle')}
      >
        {t(`library.empty.auto.${showing.id}` as const, { app })}
      </EmptyState>
    );
  }
  return (
    <EmptyState art="library-empty" title={t('library.empty.libraryTitle')}>
      {t('library.empty.libraryBody', { app })}
    </EmptyState>
  );
}

function HeroCard({ book }: { book: BookSummary }) {
  const t = useT();
  const f = useFormat();
  const pct = book.progress?.pct ?? 0;
  const isEbook = book.kind === 'ebook';
  const primaryTo = isEbook ? `/read/${book.id}` : `/listen/${book.id}`;
  const pair = book.pair && book.pair.status !== 'candidate' ? book.pair : null;
  return (
    <div className="hero-card">
      <Link
        to={`/book/${book.id}`}
        className="hero-card__cover"
        aria-label={t('library.card.details', { title: book.title })}
      >
        <Cover book={book} className="hero-card__img" />
      </Link>
      <div className="hero-card__body">
        <div className="hero-card__eyebrow">
          {isEbook ? <IconBookOpen size={14} /> : <IconHeadphones size={14} />}
          {t('library.continueIn', { kind: book.kind })}
        </div>
        <h2 className="hero-card__title">{book.title}</h2>
        {book.author && <div className="hero-card__author">{book.author}</div>}
        <div className="hero-card__progress">
          <span className="progressbar" aria-hidden="true">
            <span style={{ width: `${pct * 100}%` }} />
          </span>
          <span className="hero-card__pct">
            {f.percent(pct)}
            {!isEbook && book.durationMs
              ? ` · ${t('format.left', { duration: f.duration(book.durationMs * (1 - pct)) })}`
              : ''}
          </span>
        </div>
        <div className="hero-card__actions">
          <Link className="btn" to={primaryTo}>
            {isEbook ? <IconBookOpen size={18} /> : <IconPlay size={18} />}
            {t('library.hero.resume', { kind: book.kind })}
          </Link>
          {pair && (
            <Link
              className="btn btn--secondary"
              to={`/book/${book.id}?switch=1`}
              title={
                pair.switchable ? t('library.hero.switchSameSpot') : t('library.hero.otherEdition')
              }
            >
              {isEbook ? <IconHeadphones size={17} /> : <IconBookOpen size={17} />}
              {t('library.hero.instead', { kind: book.kind })}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function ContinueCard({ book }: { book: BookSummary }) {
  const t = useT();
  const f = useFormat();
  const pct = book.progress?.pct ?? 0;
  return (
    <Link
      className="continue-card"
      to={book.kind === 'ebook' ? `/read/${book.id}` : `/listen/${book.id}`}
    >
      <span className="continue-card__cover">
        <Cover book={book} className="continue-card__img" />
      </span>
      <span className="continue-card__body">
        <span className="continue-card__title">{book.title}</span>
        <span className="continue-card__meta">
          {book.kind === 'ebook' ? <IconBookOpen size={12} /> : <IconHeadphones size={12} />}
          {f.percent(pct)}
          {book.kind === 'audio' && book.durationMs
            ? ` · ${t('format.left', { duration: f.duration(book.durationMs * (1 - pct)) })}`
            : ''}
        </span>
        <span className="progressbar" aria-hidden="true">
          <span style={{ width: `${pct * 100}%` }} />
        </span>
      </span>
    </Link>
  );
}

/**
 * The card is a positioned wrapper with the link and the shelf button as
 * SIBLINGS. A button inside an anchor is invalid and swallows the keyboard,
 * so the plus cannot live inside the Link no matter how convenient that is.
 */
/**
 * What this device is fetching, on the shelf that claims to show what is on
 * this device.
 *
 * A download runs for minutes over a phone connection and there was nowhere to
 * watch it: the only sign was a ring on the book's own page, so leaving that
 * page meant losing sight of it entirely. Progress is in bytes, which is the
 * only measure that moves steadily on an audiobook of three enormous tracks.
 */
function DownloadsInProgress({
  active,
  titleFor,
  onChanged,
}: {
  active: DownloadState[];
  titleFor: (bookId: string) => string | null;
  onChanged: () => void;
}) {
  const t = useT();
  const f = useFormat();
  return (
    <section className="dls" aria-label={t('library.download.inProgress')}>
      <h2 className="dls__h">
        <IconDownload size={15} />
        {active.some((d) => d.status === 'downloading')
          ? t('library.download.downloadingN', {
              n: active.filter((d) => d.status === 'downloading').length,
            })
          : t('library.download.title')}
      </h2>
      <ul className="dls__list">
        {active.map((d) => {
          const failed = d.status === 'error';
          const pct = downloadPercent(d);
          return (
            <li key={d.bookId} className={`dls__row ${failed ? 'is-bad' : ''}`}>
              <div className="dls__meta">
                <Link className="dls__title" to={`/book/${d.bookId}`}>
                  {titleFor(d.bookId) ??
                    d.title ??
                    (failed ? t('library.download.interrupted') : t('library.download.starting'))}
                </Link>
                <span className="dls__sub">
                  {failed
                    ? t(downloadErrorKey(d.errorCode))
                    : d.phase === 'preparing'
                      ? `${t('library.offline.preparing')} ${f.percent(preparedFraction(d))}`
                      : d.phase === 'waiting'
                        ? t('library.offline.waiting')
                        : d.phase === 'retrying'
                          ? t('library.offline.retrying')
                          : d.estimatedBytes > 0
                            ? t('library.download.progress', {
                                stored: f.bytes(d.storedBytes + (d.receivingBytes ?? 0)),
                                total: f.bytes(d.estimatedBytes),
                                pct: f.percent(downloadFraction(d)),
                              })
                            : t('library.download.starting')}
                </span>
                {!failed && (
                  <div
                    className="progressbar dls__bar"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <span style={{ width: `${Math.max(2, pct)}%` }} />
                  </div>
                )}
              </div>
              <button
                className="btn btn--ghost dls__act"
                onClick={() => {
                  if (failed)
                    void startDownload(d.bookId, () => onChanged(), { title: d.title }).then(
                      onChanged,
                    );
                  else {
                    cancelDownload(d.bookId);
                    onChanged();
                  }
                }}
              >
                {failed ? t('common.retry') : t('library.download.stop')}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One format inside the badge: EPUB, M4B, MP3, or AUDIO for a folder of files. */
function FormatPart({
  kind,
  format,
  saved,
}: {
  kind: BookSummary['kind'];
  format: string;
  /** On the On this device shelf: whether this edition is saved here. */
  saved?: boolean;
}) {
  const t = useT();
  const label =
    kind === 'ebook'
      ? (format || 'epub').toUpperCase()
      : !format || format === 'multi'
        ? t('library.card.audioFormat')
        : format.toUpperCase();
  const inner = (
    <>
      {kind === 'ebook' ? <IconBookOpen size={11} /> : <IconHeadphones size={11} />}
      {label}
    </>
  );
  if (saved === undefined) return inner;
  // Saved, with a tick; not saved, faded back - the same badge, telling
  // which of the two editions this device can open without a connection.
  return (
    <span className={`badge__part ${saved ? 'is-saved' : 'is-unsaved'}`}>
      {inner}
      {saved && <IconCheck size={10} />}
      <span className="visually-hidden">
        {saved ? t('library.card.savedHere', { kind }) : t('library.card.notSavedHere', { kind })}
      </span>
    </span>
  );
}

function BookCard({
  book,
  offline,
  saved,
  onAddTo,
  selecting = false,
  selected = false,
  onToggle,
}: {
  book: BookSummary;
  offline: boolean;
  /** On the On this device shelf: which of the title's editions are saved here. */
  saved?: { own: boolean; other: boolean };
  onAddTo: () => void;
  /** Edit mode: the card chooses its book rather than opening it. */
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
}) {
  const t = useT();
  const stateNote =
    book.scanState === 'error'
      ? t('library.card.indexingFailed')
      : book.scanState === 'indexing' || book.scanState === 'discovered'
        ? t('library.card.indexing')
        : null;
  const f = useFormat();
  const pair = book.pair && book.pair.status !== 'candidate' ? book.pair : null;
  // One card, two editions, two positions. The card's own bar shows where the
  // edition it stands for is; when that edition is finished (or was never
  // opened) and the OTHER one is still under way, the bar shows that instead,
  // and says whose it is. A collapsed card must not be the reason a position
  // disappears - which is exactly what "Finished" alone would do to a title
  // whose audiobook is half done.
  const otherUnderWay =
    pair?.otherProgress && !pair.otherProgress.finished && pair.otherProgress.pct > 0.001
      ? pair.otherProgress
      : null;
  const own = book.progress && book.progress.pct > 0.001 && !book.progress.finished;
  const bar = own ? book.progress!.pct : otherUnderWay ? otherUnderWay.pct : null;
  const barTitle =
    !own && otherUnderWay && pair
      ? `${pair.otherKind === 'ebook' ? t('common.ebook') : t('common.audiobook')} · ${t(
          'library.book.progress',
          { pct: f.percent(otherUnderWay.pct), kind: pair.otherKind },
        )}`
      : undefined;
  return (
    // Two format badges wrap to a second row on a phone-width cover, which
    // lands on top of the placeholder title. Only these cards need the extra
    // clearance, so only these cards pay for it.
    <div
      className={`book-card ${pair ? 'book-card--multiformat' : ''} ${book.hidden ? 'is-hidden' : ''}${
        selected ? ' is-selected' : ''
      }`}
      data-book={book.id}
    >
      <CardFrame
        selecting={selecting}
        selected={selected}
        onToggle={onToggle}
        to={`/book/${book.id}`}
      >
        <span className="book-card__coverwrap">
          <Cover book={book} className="book-card__cover" />
          {book.hidden && <HiddenMark />}
          {selecting && (
            <span className="book-card__check" aria-hidden="true">
              {selected && <IconCheck size={15} />}
            </span>
          )}
          <span className="book-card__badges">
            {/* One card per title, so one badge naming every format it is
                owned in. Two separate pills read as two books - which is the
                thing this card exists to stop - and stacked on a phone they
                cover the artwork twice over. */}
            <span
              className={`badge ${!pair && book.kind === 'audio' ? 'badge--audio' : ''}`}
              title={pair?.switchable ? t('library.card.syncedTitle') : undefined}
            >
              <FormatPart kind={book.kind} format={book.format} saved={saved?.own} />
              {pair && (
                <>
                  {/* The join between the two formats is the synced mark: a
                      hairline while the pair merely exists, and the switch
                      arrows in ember once alignment lets a reader cross from
                      one edition to the other at the same place. The badge
                      already says the title is owned twice; a third pill
                      saying SYNC said it again, louder. */}
                  {pair.switchable ? (
                    <span className="badge__join" aria-hidden="true">
                      <IconSwitch size={10} />
                    </span>
                  ) : (
                    <span className="badge__sep" aria-hidden="true" />
                  )}
                  <FormatPart
                    kind={pair.otherKind}
                    format={pair.otherFormat}
                    saved={saved?.other}
                  />
                  {pair.switchable && (
                    <span className="visually-hidden">{t('library.card.syncedTitle')}</span>
                  )}
                </>
              )}
            </span>
          </span>
          {offline && (
            <span className="book-card__offline" title={t('library.card.downloadedTitle')}>
              <IconDownload size={12} />
            </span>
          )}
          {bar !== null && (
            <span
              className="book-card__progress"
              {...(barTitle
                ? { role: 'img', 'aria-label': barTitle, title: barTitle }
                : { 'aria-hidden': true })}
            >
              <span style={{ width: `${bar * 100}%` }} />
            </span>
          )}
          {book.progress?.finished && (
            <span className="book-card__done">{t('library.card.finished')}</span>
          )}
        </span>
        <span>
          <span className="book-card__title">{book.title}</span>
          <span className="book-card__author" style={{ display: 'block' }}>
            {stateNote ?? book.author ?? ' '}
          </span>
        </span>
      </CardFrame>
      {!selecting && (
        <button
          className="book-card__add"
          onClick={onAddTo}
          aria-label={t('library.card.addLabel', { title: book.title })}
          title={t('library.card.addTo')}
        >
          <IconPlus size={17} />
        </button>
      )}
    </div>
  );
}

/**
 * What a card is: a link to its book, or - in Edit mode - a checkbox that
 * chooses it. The same cover and title inside either, so the grid does not
 * move when the mode changes.
 */
function CardFrame({
  selecting,
  selected,
  onToggle,
  to,
  children,
}: {
  selecting: boolean;
  selected: boolean;
  onToggle?: () => void;
  to: string;
  children: React.ReactNode;
}) {
  if (!selecting) {
    return (
      <Link className="book-card__link" to={to}>
        {children}
      </Link>
    );
  }
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      className="book-card__link book-card__pick"
      onClick={onToggle}
    >
      {children}
    </button>
  );
}

/**
 * A segmented control whose labels do not all fit beside their icons drops
 * the icons (`data-tight`) rather than cut a word short: "Электронные книги"
 * on a 375px phone. Measured with the icons in, whenever the labels change
 * (another language) or the control's size does (a rotation), so they come
 * back when there is room - and not on every render of the page around it.
 */
function useSegmentsFit(ref: React.RefObject<HTMLElement | null>) {
  const watched = useRef<{ el: HTMLElement; text: string; observer: ResizeObserver } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const text = el.textContent ?? '';
    if (watched.current?.el === el && watched.current.text === text) return;
    fitSegments(el);
    if (watched.current?.el === el) {
      watched.current.text = text;
      return;
    }
    watched.current?.observer.disconnect();
    const observer = new ResizeObserver(() => fitSegments(el));
    observer.observe(el);
    watched.current = { el, text, observer };
  });
  useEffect(() => () => watched.current?.observer.disconnect(), []);
}

function fitSegments(el: HTMLElement) {
  delete el.dataset.tight;
  if (Array.from(el.children).some((b) => b.scrollWidth > b.clientWidth + 1)) el.dataset.tight = '';
}
