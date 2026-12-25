import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { type ReadingListItem } from '@readport/shared';
import { api, failureMessage, isOffline } from '../api/client';
import { useSession } from '../state/session';
import { useShelves } from '../state/shelves';
import { Cover, EmptyState, useToast } from '../components/ui';
import {
  IconAlert,
  IconBookOpen,
  IconGrip,
  IconHeadphones,
  IconMore,
  IconOffline,
  IconTrash,
} from '../components/icons';
import { useT } from '../i18n';
import { useFormat } from '../i18n/useFormat';
import { type MessageKey } from '../i18n/messages/en';
import { useReorder } from '../components/reorder';
import { RecommendedBy } from '../share/RecommendedBy';
import { type RecommendedBy as Recommender } from '../share/api';

/**
 * The queue. Not a grid: the order is the content, so this is an ordered list
 * of rows that can be moved with the keyboard, with a pointer, with a finger,
 * or from a menu - whichever the reader has to hand.
 */

/** A queue row, plus who put it there when it was not the reader. */
type QueueItem = ReadingListItem & { recommendedBy?: Recommender | null };

interface QueueResponse {
  items: QueueItem[];
  missingCount: number;
}

export function ReadingListPage() {
  const t = useT();
  const f = useFormat();
  const { phase, user } = useSession();
  const { refresh: refreshSidebar } = useShelves();
  const toast = useToast();
  const [data, setData] = useState<QueueResponse | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  /**
   * Which way the open menu hangs.
   *
   * It always dropped downward, so on the last rows of the list it opened
   * underneath the fixed tab bar - the options were there, behind the bar,
   * unreachable. Decided when it opens, from the room actually below the
   * button.
   */
  const [menuUp, setMenuUp] = useState(false);
  /** Roughly the menu's height; only used to choose a direction. */
  const MENU_H = 190;
  /** The list never arrived, so an empty screen means nothing about the queue. */
  const [stale, setStale] = useState(false);
  const readOnly = phase === 'offline';
  const lastGood = useRef<QueueItem[]>([]);
  /**
   * Friends' colours, for the dot beside "Recommended by": the viewer's own
   * palette, fetched only when a row needs it. Somebody who is not a friend
   * gets the neutral dot.
   */
  const [colours, setColours] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await api<QueueResponse>('/api/reading-list');
      setData(res);
      lastGood.current = res.items;
      setStale(false);
      setError(null);
    } catch (err) {
      const cached = lastGood.current.length > 0;
      setError(
        isOffline(err)
          ? cached
            ? 'library.queue.offlineCached'
            : 'library.queue.offlineNoList'
          : 'library.queue.loadFailed',
      );
      // An empty list because the fetch failed is NOT an empty list. Saying
      // "nothing queued yet" to somebody with twenty books queued is worse
      // than saying nothing.
      setStale(!cached);
      setData((d) => d ?? { items: lastGood.current, missingCount: 0 });
    }
  }, []);

  // Asked again when a session that started offline finds the server.
  useEffect(() => {
    void load();
  }, [load, user?.id]);

  // A menu that only closes by pressing the same button again is a menu you
  // have to remember you left open. Escape and a click elsewhere both shut
  // it, and Escape returns focus to the button that opened it.
  useEffect(() => {
    if (!menu) return;
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenu(null);
      opener?.focus?.();
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('.queue-menu, .queue-row__tools')) {
        setMenu(null);
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menu]);

  const items = data?.items ?? [];
  const ids = useMemo(() => items.map((i) => i.book.id), [items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.book.id, i])), [items]);
  const wantColours = useMemo(() => items.some((i) => i.recommendedBy), [items]);

  useEffect(() => {
    if (!wantColours) return;
    let alive = true;
    void api<{ friends: { userId: string; colour: string }[] }>('/api/friends')
      .then((res) => {
        if (alive) setColours(Object.fromEntries(res.friends.map((fr) => [fr.userId, fr.colour])));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wantColours]);

  const commit = useCallback(
    (id: string, afterBookId: string | null, nextIds: string[]) => {
      const before = items;
      // Optimistic: the row is already where the reader put it.
      setData((d) => (d ? { ...d, items: nextIds.map((i) => byId.get(i)!).filter(Boolean) } : d));
      void api(`/api/reading-list/${id}/position`, {
        method: 'PATCH',
        body: { afterBookId },
      })
        .then(() => void refreshSidebar())
        .catch((err) => {
          if ((err as Error).message.includes('stale-order')) {
            // Another device moved the neighbour out from under us. Take the
            // server's picture and say nothing.
            void load();
            return;
          }
          setData((d) => (d ? { ...d, items: before } : d));
          toast.show(t('library.queue.reorderFailed'));
        });
    },
    [items, byId, load, refreshSidebar, toast, t],
  );

  const reorder = useReorder({
    ids,
    labelOf: (id) => byId.get(id)?.book.title ?? t('library.queue.thisBook'),
    onCommit: commit,
    disabled: readOnly,
  });

  const remove = async (id: string) => {
    const item = byId.get(id);
    if (!item) return;
    const before = items;
    setData((d) => (d ? { ...d, items: d.items.filter((i) => i.book.id !== id) } : d));
    setMenu(null);
    try {
      await api(`/api/reading-list/${id}`, { method: 'DELETE' });
      await refreshSidebar();
      toast.show(t('library.queue.takenOff'), {
        label: t('library.queue.undo'),
        onClick: () => {
          const at = before.findIndex((i) => i.book.id === id);
          void api(`/api/reading-list/${id}`, {
            method: 'PUT',
            body: { afterBookId: at > 0 ? before[at - 1]!.book.id : null },
          })
            .then(load)
            .then(refreshSidebar)
            .catch((err) => toast.show(failureMessage(err, t('shell.addTo.saveFailed'), t)));
        },
      });
    } catch {
      setData((d) => (d ? { ...d, items: before } : d));
      toast.show(t('library.queue.removeFailed'));
    }
  };

  return (
    <main className="app-main" id="main-content" tabIndex={-1}>
      <div className="page-head">
        <h1>{t('shelves.readingList')}</h1>
        <p>{t('library.queue.lede')}</p>
      </div>

      {error && (
        <div className={`banner ${readOnly ? '' : 'banner--error'}`} role="alert">
          {readOnly ? <IconOffline size={18} /> : <IconAlert size={18} />}
          <span style={{ flex: 1 }}>{t(error)}</span>
          <button className="btn btn--ghost btn--tight" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </div>
      )}
      {(data?.missingCount ?? 0) > 0 && (
        <div className="banner" role="note">
          <IconAlert size={16} />
          {t('library.queue.missingOnDrive', { n: data!.missingCount })}
        </div>
      )}

      {!data ? (
        <div className="readlist" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 72, marginBlockEnd: 8 }} />
          ))}
        </div>
      ) : items.length === 0 && stale ? (
        <EmptyState
          icon={<IconAlert size={40} />}
          title={t('library.queue.loadFailedTitle')}
          action={
            <button className="btn" onClick={() => void load()}>
              {t('common.retry')}
            </button>
          }
        >
          {t('library.queue.loadFailedBody')}
        </EmptyState>
      ) : items.length === 0 ? (
        <EmptyState
          art="reading-list"
          title={t('library.queue.emptyTitle')}
          action={
            <Link className="btn" to="/">
              {t('library.empty.browseLibrary')}
            </Link>
          }
        >
          {t('library.queue.emptyBody')}
        </EmptyState>
      ) : (
        <ol className={`readlist${reorder.dragging ? ' is-dragging' : ''}`}>
          {reorder.ids.map((id, index) => {
            const item = byId.get(id);
            if (!item) return null;
            const book = item.book;
            const grabbed = reorder.grabbed === id;
            const pct = book.progress?.pct ?? 0;
            return (
              <li
                key={id}
                className={`queue-row${grabbed ? ' is-grabbed' : ''}`}
                ref={(el) => reorder.register(id, el)}
                style={
                  grabbed && reorder.dragging
                    ? { transform: `translateY(${reorder.offset}px)` }
                    : undefined
                }
              >
                <button
                  className="queue-handle"
                  type="button"
                  disabled={readOnly}
                  {...reorder.handleProps(id)}
                >
                  <IconGrip size={18} />
                </button>
                <span className="queue-row__pos" aria-hidden="true">
                  {f.number(index + 1)}
                </span>
                <Link className="queue-row__cover" to={`/book/${book.id}`} tabIndex={-1}>
                  <Cover book={book} className="queue-row__img" />
                </Link>
                <span className="queue-row__body">
                  <Link className="queue-row__title" to={`/book/${book.id}`}>
                    {book.title}
                  </Link>
                  {item.recommendedBy && (
                    <RecommendedBy
                      who={item.recommendedBy}
                      colour={colours[item.recommendedBy.userId] ?? null}
                    />
                  )}
                  <span className="queue-row__meta">
                    {book.kind === 'ebook' ? (
                      <IconBookOpen size={12} />
                    ) : (
                      <IconHeadphones size={12} />
                    )}
                    {book.author ?? t('library.queue.unknownAuthor')}
                    {pct > 0.001 && ` · ${f.percent(pct)}`}
                  </span>
                  {item.note && <span className="queue-row__note">{item.note}</span>}
                  {pct > 0.001 && (
                    <span className="progressbar" aria-hidden="true">
                      <span style={{ width: `${pct * 100}%` }} />
                    </span>
                  )}
                </span>
                <span className="queue-row__tools">
                  <button
                    className="sidebar__iconbtn"
                    aria-label={t('library.queue.moreFor', { title: book.title })}
                    aria-expanded={menu === id}
                    onClick={(e) => {
                      if (menu === id) {
                        setMenu(null);
                        return;
                      }
                      // Room below the button inside the pane that scrolls,
                      // which ends above the phone tab bar and is what the
                      // menu is actually clipped by.
                      const pane = e.currentTarget.closest('.app-main')?.getBoundingClientRect();
                      const paneBottom =
                        pane?.bottom ??
                        window.innerHeight - (matchMedia('(max-width: 743px)').matches ? 96 : 0);
                      const below = paneBottom - e.currentTarget.getBoundingClientRect().bottom;
                      setMenuUp(below < MENU_H);
                      setMenu(id);
                    }}
                  >
                    <IconMore size={18} />
                  </button>
                </span>
                {menu === id && (
                  <div
                    className={`queue-menu ${menuUp ? 'is-up' : ''}`}
                    role="group"
                    aria-label={t('library.queue.moveGroup', { title: book.title })}
                  >
                    <button
                      className="list-row"
                      disabled={readOnly || index === 0}
                      onClick={() => {
                        reorder.moveTo(id, 'top');
                        setMenu(null);
                      }}
                    >
                      {t('library.queue.moveTop')}
                    </button>
                    <button
                      className="list-row"
                      disabled={readOnly || index === 0}
                      onClick={() => {
                        reorder.moveTo(id, 'up');
                        setMenu(null);
                      }}
                    >
                      {t('library.queue.moveUp')}
                    </button>
                    <button
                      className="list-row"
                      disabled={readOnly || index === items.length - 1}
                      onClick={() => {
                        reorder.moveTo(id, 'down');
                        setMenu(null);
                      }}
                    >
                      {t('library.queue.moveDown')}
                    </button>
                    <button
                      className="list-row"
                      disabled={readOnly || index === items.length - 1}
                      onClick={() => {
                        reorder.moveTo(id, 'bottom');
                        setMenu(null);
                      }}
                    >
                      {t('library.queue.moveBottom')}
                    </button>
                    <button className="list-row" onClick={() => void remove(id)}>
                      <IconTrash size={16} />
                      <span className="grow">{t('library.queue.takeOff')}</span>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <p className="visually-hidden" role="status" aria-live="polite">
        {reorder.announcement}
      </p>
    </main>
  );
}
