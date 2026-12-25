import { type FastifyInstance } from 'fastify';
import { createAnnotationSchema, type Annotation } from '@readport/shared';
import { type AppContext } from '../../context.js';
import { newId } from '../../util/ids.js';
import { nowIso } from '../../db/index.js';
import { seesHidden, visibleSql } from '../../library/visibility.js';

/** The furthest back a mark delivered late is dated: a year, whatever its device claims. */
const MAX_MARK_AGE_MS = 366 * 24 * 3600 * 1000;

function rowToAnnotation(r: Record<string, unknown>): Annotation {
  return {
    id: String(r.id),
    bookId: String(r.book_id),
    kind: String(r.kind) as Annotation['kind'],
    locator: JSON.parse(String(r.locator_json)),
    endLocator: r.end_locator_json ? JSON.parse(String(r.end_locator_json)) : null,
    color: (r.color as string) ?? null,
    selectedText: (r.selected_text as string) ?? null,
    note: (r.note as string) ?? null,
    createdAt: String(r.created_at),
  };
}

export function registerAnnotationRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  /**
   * Everything this reader has marked, across every book.
   *
   * Separate from the per-book list because it answers a different question:
   * not "what did I mark in this book" but "where was that thing I wrote
   * down". So it carries enough of the book with it to be readable on its own,
   * and it is ordered newest first - the note you are looking for is almost
   * always a recent one.
   */
  app.get('/api/annotations', async (req) => {
    const q = (req.query ?? {}) as { q?: string; kind?: string };
    const term = typeof q.q === 'string' ? q.q.trim().slice(0, 200) : '';
    const kind = ['highlight', 'note', 'bookmark'].includes(String(q.kind)) ? String(q.kind) : null;
    const rows = db
      .prepare(
        `SELECT a.*, b.title AS book_title, b.author AS book_author, b.kind AS book_kind,
                b.cover_path AS book_cover_path
           FROM annotations a JOIN books b ON b.id = a.book_id
          WHERE a.user_id = ? AND a.deleted_at IS NULL AND ${visibleSql(seesHidden(req))}
            AND (? IS NULL OR a.kind = ?)
            AND (? = '' OR a.note LIKE '%' || ? || '%' OR a.selected_text LIKE '%' || ? || '%'
                 OR b.title LIKE '%' || ? || '%')
          ORDER BY a.created_at DESC
          LIMIT 500`,
      )
      .all(req.user!.id, kind, kind, term, term, term, term) as Record<string, unknown>[];
    return {
      annotations: rows.map((r) => ({
        ...rowToAnnotation(r),
        bookTitle: String(r.book_title ?? ''),
        bookAuthor: (r.book_author as string) ?? null,
        bookKind: r.book_kind === 'audio' ? 'audio' : 'ebook',
        bookHasCover: Boolean(r.book_cover_path),
      })),
    };
  });

  app.get('/api/books/:id/annotations', async (req) => {
    const { id } = req.params as { id: string };
    const rows = db
      .prepare(
        'SELECT * FROM annotations WHERE user_id = ? AND book_id = ? AND deleted_at IS NULL ORDER BY created_at',
      )
      .all(req.user!.id, id) as Record<string, unknown>[];
    return { annotations: rows.map(rowToAnnotation) };
  });

  app.post('/api/books/:id/annotations', async (req, reply) => {
    const { id } = req.params as { id: string };
    const book = db.prepare('SELECT id FROM books WHERE id = ?').get(id);
    if (!book) return reply.code(404).send({ error: 'not-found' });
    const parsed = createAnnotationSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid', detail: parsed.error.issues[0]?.message });
    }
    const a = parsed.data;
    // A mark made on a device without a connection arrives with the name it
    // was given there. Delivered again - the answer to the first delivery
    // lost on the way back - it finds the mark that delivery made, as it is
    // now, and makes nothing.
    const named = a.id
      ? (db.prepare('SELECT * FROM annotations WHERE id = ?').get(a.id) as
          Record<string, unknown> | undefined)
      : undefined;
    if (named && named.user_id === req.user!.id && named.book_id === id)
      return { annotation: rowToAnnotation(named) };
    // A name another mark already has is not this one's to take: it gets a
    // fresh one, and the device follows the rename by the answer.
    const annId = a.id && !named ? a.id : newId('ann');
    const createdAt = new Date(Date.now() - Math.min(a.ageMs ?? 0, MAX_MARK_AGE_MS)).toISOString();
    db.prepare(
      `INSERT INTO annotations (id, user_id, book_id, kind, locator_json, end_locator_json, color, selected_text, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      annId,
      req.user!.id,
      id,
      a.kind,
      JSON.stringify(a.locator),
      a.endLocator ? JSON.stringify(a.endLocator) : null,
      a.color ?? null,
      a.selectedText ?? null,
      a.note ?? null,
      createdAt,
      nowIso(),
    );
    const row = db.prepare('SELECT * FROM annotations WHERE id = ?').get(annId) as Record<
      string,
      unknown
    >;
    return { annotation: rowToAnnotation(row) };
  });

  app.patch('/api/annotations/:annId', async (req, reply) => {
    const { annId } = req.params as { annId: string };
    const parsed = createAnnotationSchema.pick({ note: true, color: true }).safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid', detail: parsed.error.issues[0]?.message });
    }
    const body = parsed.data;
    const existing = db
      .prepare('SELECT * FROM annotations WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
      .get(annId, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) return reply.code(404).send({ error: 'not-found' });
    if (body.note !== undefined) {
      db.prepare('UPDATE annotations SET note = ?, updated_at = ? WHERE id = ?').run(
        body.note,
        nowIso(),
        annId,
      );
    }
    if (body.color !== undefined) {
      db.prepare('UPDATE annotations SET color = ?, updated_at = ? WHERE id = ?').run(
        body.color,
        nowIso(),
        annId,
      );
    }
    const row = db.prepare('SELECT * FROM annotations WHERE id = ?').get(annId) as Record<
      string,
      unknown
    >;
    return { annotation: rowToAnnotation(row) };
  });

  // Removing a mark that is already gone is done, not an error: a removal
  // made offline is delivered again whenever the answer to it was lost.
  app.delete('/api/annotations/:annId', async (req, reply) => {
    const { annId } = req.params as { annId: string };
    const row = db
      .prepare('SELECT deleted_at FROM annotations WHERE id = ? AND user_id = ?')
      .get(annId, req.user!.id) as { deleted_at: string | null } | undefined;
    if (!row) return reply.code(404).send({ error: 'not-found' });
    if (row.deleted_at === null)
      db.prepare('UPDATE annotations SET deleted_at = ? WHERE id = ?').run(nowIso(), annId);
    return { ok: true };
  });
}
