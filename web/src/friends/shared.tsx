import {
  RECOMMENDATION_NOTE_MAX,
  friendColourStyle,
  type BookSummary,
  type Locator,
} from '@readport/shared';
import { useT } from '../i18n';

export interface Person {
  userId: string;
  username: string;
  /** The display name, or the username when there is none: always something to print. */
  displayName: string;
}

export interface Friend extends Person {
  friendshipId: string;
  since: string;
  /** A palette name (see shared/friends.ts), resolved by the server from this viewer's prefs. */
  colour: string;
  /** THEIR setting: whether this viewer may see where they are. */
  sharesProgress: boolean;
  reading: {
    bookId: string;
    title: string;
    kind: 'ebook' | 'audio';
    pct: number;
    updatedAt: string;
    /** In it right now; absent from a server that does not say. */
    live?: boolean;
  } | null;
  /** The language they read in, when the server can tell: which edition to hand them. */
  language?: string | null;
}

export interface FriendRequest extends Person {
  id: string;
  createdAt: string;
}

export interface FriendsData {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  people: Person[];
}

export interface Recommendation {
  id: string;
  book: BookSummary;
  from: Person;
  note: string | null;
  createdAt: string;
  seenAt: string | null;
}

/** One friend's place in one book, as GET /api/friends/progress reports it. */
export interface FriendProgressEntry extends Person {
  colour: string;
  locator: Locator;
  pct: number;
  finished: boolean;
  updatedAt: string;
  /** In the book right now; absent from a server that does not say. */
  live?: boolean;
  chapterTitle: string | null;
  /** Reading it in another language: which edition. */
  edition?: { bookId: string; language: string | null; title: string };
}

/** How often a page asks again who is here now: presence lasts minutes, not seconds. */
export const LIVE_REFRESH_MS = 60_000;

/** The dot's colour, as inline custom properties the stylesheet maps per theme. */
export const dotStyle = (colour: string | null | undefined) =>
  friendColourStyle(colour) as React.CSSProperties;

export function NoteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <div className="field">
      <label htmlFor="friends-note">{t('friends.recommend.noteLabel')}</label>
      <textarea
        id="friends-note"
        className="input friends-note"
        rows={3}
        maxLength={RECOMMENDATION_NOTE_MAX}
        value={value}
        placeholder={t('friends.recommend.notePlaceholder')}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
