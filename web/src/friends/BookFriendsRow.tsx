import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { type BookSummary, type TranslationTitle } from '@readport/shared';
import { api, ApiError, failureMessage } from '../api/client';
import { Sheet, useToast } from '../components/ui';
import { IconAlert } from '../components/icons';
import { useT } from '../i18n';
import { type MessageValues } from '../i18n/format';
import { useFormat } from '../i18n/useFormat';
import { type MessageKey } from '../i18n/messages/en';
import {
  dotStyle,
  LIVE_REFRESH_MS,
  NoteField,
  type Friend,
  type FriendProgressEntry,
  type FriendsData,
} from './shared';

/** One friend's entry on the book page: how far, and the chapter when the book can name it. */
export function bookLine(
  entry: Pick<FriendProgressEntry, 'displayName' | 'pct' | 'finished' | 'chapterTitle'>,
  percent: (pct: number) => string,
): { key: MessageKey; values: MessageValues } {
  const name = entry.displayName;
  if (entry.finished) return { key: 'friends.book.entryFinished', values: { name } };
  const pct = percent(entry.pct);
  if (entry.chapterTitle) {
    return { key: 'friends.book.entryChapter', values: { name, pct, chapter: entry.chapterTitle } };
  }
  return { key: 'friends.book.entry', values: { name, pct } };
}

/** One edition to recommend, when a book is in more than one language. */
interface Edition {
  bookId: string;
  title: string;
  language: string | null;
}

/**
 * The editions a book can be recommended as: this one, and one per other
 * language (its ebook, else its audiobook).
 */
function editionsOf(
  book: Pick<BookSummary, 'id' | 'title' | 'language'>,
  translations: TranslationTitle[],
): Edition[] {
  return [
    { bookId: book.id, title: book.title, language: book.language ?? null },
    ...translations.map((x) => ({ bookId: x.books[0]!.id, title: x.title, language: x.language })),
  ];
}

/** The edition to hand a friend by default: the one in the language they read in, else this one. */
export function editionFor(editions: Edition[], language: string | null | undefined): Edition {
  return (language && editions.find((e) => e.language === language)) || editions[0]!;
}

/**
 * "Recommend to a friend" from the book page: the book is known, so this
 * only asks who, and for a line to go with it.
 */
function RecommendToFriendSheet({
  book,
  translations = [],
  onClose,
}: {
  book: Pick<BookSummary, 'id' | 'title'> & { language?: string | null };
  /** The same book in other languages: a friend is handed the one they read in. */
  translations?: TranslationTitle[];
  onClose: () => void;
}) {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [to, setTo] = useState<Friend | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editions = editionsOf({ ...book, language: book.language ?? null }, translations);
  const [edition, setEdition] = useState<Edition>(editions[0]!);
  // Picking a friend picks the edition in the language they read in; the
  // sender can still choose another.
  const pick = (fr: Friend) => {
    setTo(fr);
    setEdition(editionFor(editions, fr.language));
  };

  useEffect(() => {
    let alive = true;
    api<FriendsData>('/api/friends')
      .then((d) => {
        if (!alive) return;
        setFriends(d.friends);
        // One friend is not a choice.
        if (d.friends.length === 1) pick(d.friends[0]!);
      })
      .catch(() => {
        if (alive) setFriends([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const send = async () => {
    if (!to) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/friends/recommend', {
        method: 'POST',
        body: { toUserId: to.userId, bookId: edition.bookId, note: note.trim() || undefined },
      });
      toast.show(t('friends.recommend.sent', { title: edition.title, name: to.displayName }));
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'already-recommended'
          ? t('friends.recommend.already', { name: to.displayName })
          : failureMessage(err, t('friends.recommend.failed'), t),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('friends.book.sheetTitle', { title: book.title })} onClose={onClose}>
      {error && (
        <div className="banner banner--error" role="alert">
          <IconAlert size={16} /> <bdi>{error}</bdi>
        </div>
      )}
      {friends === null ? (
        <div className="skeleton" style={{ height: 96 }} />
      ) : friends.length === 0 ? (
        <>
          <p className="sheet__lede">{t('friends.book.noFriends')}</p>
          <Link className="btn btn--secondary" to="/friends" onClick={onClose}>
            {t('friends.book.openFriends')}
          </Link>
        </>
      ) : (
        <>
          <div className="field">
            <label id="friends-to-label">{t('friends.book.to')}</label>
            <ul className="friends-picklist" role="radiogroup" aria-labelledby="friends-to-label">
              {friends.map((fr) => (
                <li key={fr.userId}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={to?.userId === fr.userId}
                    className="friends-pick"
                    onClick={() => pick(fr)}
                  >
                    <span className="friends-dot" style={dotStyle(fr.colour)} aria-hidden="true" />
                    <span className="friends-pick__body">
                      <span className="friends-pick__title">{fr.displayName}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {editions.length > 1 && (
            <div className="field">
              <label id="friends-edition-label">{t('translations.recommend.edition')}</label>
              <div className="chip-row" role="radiogroup" aria-labelledby="friends-edition-label">
                {editions.map((e) => (
                  <button
                    key={e.bookId}
                    type="button"
                    role="radio"
                    aria-checked={edition.bookId === e.bookId}
                    className="chip"
                    title={e.title}
                    onClick={() => setEdition(e)}
                  >
                    {f.languageName(e.language)}
                  </button>
                ))}
              </div>
              {to?.language && editions.some((e) => e.language === to.language) && (
                <p className="hint">
                  {t('translations.recommend.readsIn', {
                    name: to.displayName,
                    language: f.languageName(to.language),
                  })}
                </p>
              )}
            </div>
          )}
          <NoteField value={note} onChange={setNote} />
          <button
            className="btn"
            style={{ width: '100%' }}
            disabled={!to || busy}
            onClick={() => void send()}
          >
            {busy ? t('friends.recommend.sending') : t('friends.recommend.send')}
          </button>
        </>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------ book page */

/**
 * One quiet row under a book's hero: where friends are in it, and a way to
 * put it in front of one. Nothing at all for a reader with no friends -
 * this is the book's page, not a feed.
 */
export function BookFriendsRow({
  book,
  canRecommend = true,
  translations = [],
}: {
  book: Pick<BookSummary, 'id' | 'title' | 'language'>;
  /** False for a book nobody else could open - one an admin has hidden. */
  canRecommend?: boolean;
  /** The same book in other languages: a friend may be handed the one they read in. */
  translations?: TranslationTitle[];
}) {
  const t = useT();
  const f = useFormat();
  const [state, setState] = useState<{
    friends: FriendProgressEntry[];
    friendCount: number;
  } | null>(null);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    let alive = true;
    setState(null);
    const ask = () =>
      api<{ friends: FriendProgressEntry[]; friendCount: number }>(
        `/api/friends/progress?bookId=${encodeURIComponent(book.id)}`,
      )
        .then((r) => {
          if (alive) setState(r);
        })
        .catch(() => {
          // Offline, or a server without friends yet: the page is simply
          // without the row.
        });
    void ask();
    // Who is in the book right now changes by the minute.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void ask();
    }, LIVE_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [book.id]);

  if (!state) return null;
  // Nobody in it, and nobody to hand it to: no row at all.
  if (state.friends.length === 0 && (state.friendCount === 0 || !canRecommend)) return null;
  return (
    <div className="friends-strip" role="group" aria-label={t('friends.book.label')}>
      <span className="friends-strip__label">{t('friends.book.label')}</span>
      {state.friends.map((e) => {
        const line = bookLine(e, f.percent);
        return (
          <span key={e.userId} className="friends-strip__entry">
            <span
              className="friends-dot friends-dot--sm"
              style={dotStyle(e.colour)}
              aria-hidden="true"
            />
            {t(line.key, line.values)}
            {e.edition && (
              <span className="friends-strip__lang" title={e.edition.title}>
                {t('translations.friends.in', { language: f.languageName(e.edition.language) })}
              </span>
            )}
            {e.live && (
              <span className="live-chip" title={t('friends.live.here', { name: e.displayName })}>
                <span className="live-dot" aria-hidden="true" />
                {t(
                  e.locator.medium === 'audio' ? 'friends.live.listening' : 'friends.live.reading',
                )}
              </span>
            )}
          </span>
        );
      })}
      {canRecommend && (
        <button
          type="button"
          className="btn btn--ghost btn--sm friends-strip__cta"
          onClick={() => setSheet(true)}
        >
          {t('friends.book.recommend')}
        </button>
      )}
      {sheet && (
        <RecommendToFriendSheet
          book={book}
          translations={translations}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}
