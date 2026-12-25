import { type FastifyInstance } from 'fastify';
import {
  alignManySchema,
  locatorSchema,
  type BookPairing,
  type NarrationBeyondText,
} from '@readport/shared';
import { z } from 'zod';
import { requireRole } from '../../auth/roles.js';
import { resolveSettings } from '../../domain/settings.js';
import { type AppContext, activeDerivedDir } from '../../context.js';
import { recomputePairLanguages } from '../../library/language.js';
import { nowIso, prepared } from '../../db/index.js';
import { stableId } from '../../util/ids.js';
import { enqueueJob } from '../../jobs/queue.js';
import {
  handoffStatus,
  isSwitchable,
  latestAlignment,
  readAlongSource,
  resolveSwitch,
  type ResolveContext,
} from '../../alignment/service.js';
import { loadManifest, loadSentences } from '../../epub/extract.js';
import { narrationBeyondText } from '../../alignment/beyond.js';
import {
  CANDIDATE_THRESHOLD,
  languageCode,
  scorePair,
  type PairInputs,
} from '../../pairing/score.js';
import { LANGUAGES, parseModelMissing } from '../../alignment/model.js';
import {
  bookVisible,
  pairVisible,
  seesHidden,
  visiblePairSql,
  visibleSql,
} from '../../library/visibility.js';
import { bookRowToSummary, coverOf } from './library.js';
import { healTitleGroups } from '../../translations/groups.js';
import { ensureMatches } from '../../translations/store.js';

export function registerPairRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  /** The latest alignment run of every pair that has had one, by pair. */
  const lastAlignJobs = () =>
    new Map(
      (
        db
          .prepare(
            `SELECT json_extract(payload_json, '$.pairId') AS pair_id,
                    state, progress, detail, error, created_at
               FROM jobs WHERE type = 'align' ORDER BY created_at`,
          )
          .all() as {
          pair_id: string;
          state: string;
          progress: number;
          detail: string | null;
          error: string | null;
          created_at: string;
        }[]
      ).map((j) => [j.pair_id, j]),
    );

  const pairDto = (row: Record<string, unknown>, jobs = lastAlignJobs()) => {
    const handle = latestAlignment(db, String(row.id));
    const bookOf = prepared(
      db,
      'SELECT id, title, author, duration_ms, language, cover_path FROM books WHERE id = ?',
    );
    const ebook = bookOf.get(String(row.ebook_id)) as Record<string, unknown> | undefined;
    const audio = bookOf.get(String(row.audio_id)) as Record<string, unknown> | undefined;
    const lastJob = jobs.get(String(row.id));
    const override = languageCode(row.language as string | null);
    const effectiveLanguage =
      override ??
      languageCode(row.detected_language as string | null) ??
      languageCode(ebook?.language as string | null) ??
      languageCode(audio?.language as string | null);
    return {
      language: {
        override,
        detected: languageCode(row.detected_language as string | null),
        effective: effectiveLanguage,
        source: override
          ? 'override'
          : row.detected_language
            ? 'alignment'
            : ebook?.language
              ? 'ebook-metadata'
              : audio?.language
                ? 'audio-tags'
                : 'unknown',
      },
      lastAlignJob: lastJob
        ? {
            state: lastJob.state,
            progress: Number(lastJob.progress),
            detail: lastJob.detail,
            error: lastJob.error,
            modelMissing: parseModelMissing(lastJob.error),
            createdAt: lastJob.created_at,
          }
        : null,
      id: String(row.id),
      status: String(row.status),
      score: Number(row.score),
      evidence: JSON.parse(String(row.evidence_json ?? '{}')),
      compat: row.compat_json ? JSON.parse(String(row.compat_json)) : null,
      createdAt: String(row.created_at),
      decidedAt: (row.decided_at as string) ?? null,
      ebook: ebook
        ? {
            id: String(ebook.id),
            title: String(ebook.title),
            author: (ebook.author as string) ?? null,
            ...coverOf(ebook.cover_path),
          }
        : null,
      audio: audio
        ? {
            id: String(audio.id),
            title: String(audio.title),
            author: (audio.author as string) ?? null,
            durationMs: (audio.duration_ms as number) ?? null,
            ...coverOf(audio.cover_path),
          }
        : null,
      alignment: handle?.summary ?? null,
      // Read along on a pair still syncing: how far the sync has got.
      syncing: handle ? null : (readAlongSource(db, String(row.id))?.syncing ?? null),
      // `switchable` means "handoff available", never "exact everywhere";
      // `handoff` carries the honest exact-sentence coverage numbers.
      switchable: isSwitchable(handle),
      handoff: handoffStatus(handle),
    };
  };

  /** Per-pair narration language override (drives romanization). */
  app.post('/api/pairs/:id/language', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const { id } = req.params as { id: string };
    const parsed = z.object({ language: z.string().max(8).nullable() }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid' });
    const code = parsed.data.language ? languageCode(parsed.data.language) : null;
    if (parsed.data.language && (!code || !LANGUAGES.some((l) => l.code === code))) {
      return reply.code(400).send({ error: 'unsupported-language' });
    }
    const res = db.prepare('UPDATE pairs SET language = ? WHERE id = ?').run(code, id);
    if (Number(res.changes) === 0) return reply.code(404).send({ error: 'not-found' });
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as Record<string, unknown>;
    return { pair: pairDto(row) };
  });

  /**
   * How much alignment work is outstanding, and roughly how long it would
   * take on THIS machine. The ratio is measured from real runs
   * (settings.alignSpeedRatio); before any measurement exists the
   * estimate is reported as unknown rather than guessed.
   */
  const processingSummary = (sees: boolean) => {
    const { values: settings } = resolveSettings(db, ctx.config);
    const row = db
      .prepare(
        // Exactly the work a "Start all" would queue: linked, not aligned,
        // and not already in the queue - so the estimate describes what the
        // button does, not work that is already under way.
        `SELECT COUNT(*) AS pairs, COALESCE(SUM(b.duration_ms), 0) AS audio_ms
           FROM pairs p
           JOIN books b ON b.id = p.audio_id
          WHERE p.status IN ('auto', 'confirmed') AND ${visiblePairSql(sees, 'p')}
            AND NOT EXISTS (SELECT 1 FROM alignments a WHERE a.pair_id = p.id AND a.status = 'ready')
            AND NOT EXISTS (
              SELECT 1 FROM jobs j
               WHERE j.type = 'align'
                 AND j.state IN ('queued', 'running')
                 AND j.payload_json LIKE '%' || p.id || '%'
            )`,
      )
      .get() as { pairs: number; audio_ms: number };
    const waiting = db
      .prepare(
        `SELECT COUNT(*) AS c FROM pairs p
          WHERE p.status = 'candidate' AND ${visiblePairSql(sees, 'p')}`,
      )
      .get() as { c: number };
    const ratio = settings.alignSpeedRatio;
    return {
      /** Linked pairs with no alignment yet: the work "Start all" would queue. */
      pendingPairs: Number(row.pairs),
      pendingAudioMs: Number(row.audio_ms),
      /** Suggestions still waiting for a decision. */
      candidatePairs: Number(waiting.c),
      /** Seconds of audio per second of wall clock, measured. 0 = not yet known. */
      speedRatio: ratio,
      estimatedMs: ratio > 0 ? Math.round(Number(row.audio_ms) / ratio) : null,
      autoAlign: settings.autoAlign,
    };
  };

  app.get('/api/pairs', async (req) => {
    // A pair with a hidden edition is not on this page for anybody who may
    // not see that edition: its row would name the book.
    const sees = seesHidden(req);
    const rows = db
      .prepare(
        `SELECT p.* FROM pairs p WHERE ${visiblePairSql(sees, 'p')}
          ORDER BY CASE p.status WHEN 'candidate' THEN 0 WHEN 'auto' THEN 1 WHEN 'confirmed' THEN 2 ELSE 3 END,
                   p.score DESC`,
      )
      .all() as Record<string, unknown>[];
    const jobs = lastAlignJobs();
    return { pairs: rows.map((r) => pairDto(r, jobs)), summary: processingSummary(sees) };
  });

  app.get('/api/pairs/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: 'not-found' });
    return { pair: pairDto(row) };
  });

  const joinedTitle = (pairId: string) => {
    const row = db.prepare('SELECT ebook_id FROM pairs WHERE id = ?').get(pairId) as
      { ebook_id: string } | undefined;
    if (!row) return;
    healTitleGroups(db, row.ebook_id);
    ensureMatches(db, row.ebook_id);
  };

  const decide = (id: string, status: 'confirmed' | 'rejected', userId: string): boolean => {
    const res = db
      .prepare('UPDATE pairs SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?')
      .run(status, nowIso(), userId, id);
    // A pair that is confirmed lends each side the other's language; one
    // that is rejected takes that back.
    if (Number(res.changes) > 0) recomputePairLanguages(db, id);
    // Two books now one title: if each was linked to other languages on its
    // own, those are one work now too.
    if (Number(res.changes) > 0 && status === 'confirmed') joinedTitle(id);
    return Number(res.changes) > 0;
  };

  app.post('/api/pairs/:id/confirm', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const { id } = req.params as { id: string };
    if (!decide(id, 'confirmed', req.user!.id)) return reply.code(404).send({ error: 'not-found' });
    enqueueJob(db, 'align', { pairId: id }, { dedupeKey: `align:${id}` });
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as Record<string, unknown>;
    return { pair: pairDto(row) };
  });

  app.post('/api/pairs/:id/reject', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const { id } = req.params as { id: string };
    if (!decide(id, 'rejected', req.user!.id)) return reply.code(404).send({ error: 'not-found' });
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as Record<string, unknown>;
    return { pair: pairDto(row) };
  });

  /** Unlink returns an auto/confirmed pair to rejected (durable decision). */
  app.post('/api/pairs/:id/unlink', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const { id } = req.params as { id: string };
    if (!decide(id, 'rejected', req.user!.id)) return reply.code(404).send({ error: 'not-found' });
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as Record<string, unknown>;
    return { pair: pairDto(row) };
  });

  /**
   * Manual link between an ebook and an audiobook.
   *
   * With `replace`, as a book's own page links: the pick is THE other
   * edition, so whatever either book was paired with, or suggested for, is
   * let go in the same step - a book has one audiobook. The Pairing page
   * links without it, and an ebook can keep two narrations that way.
   */
  app.post('/api/pairs/link', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const parsed = z
      .object({ ebookId: z.string(), audioId: z.string(), replace: z.boolean().optional() })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid' });
    const { ebookId, audioId, replace = false } = parsed.data;
    const ebook = db.prepare("SELECT id FROM books WHERE id = ? AND kind = 'ebook'").get(ebookId);
    const audio = db.prepare("SELECT id FROM books WHERE id = ? AND kind = 'audio'").get(audioId);
    const sees = seesHidden(req);
    if (!ebook || !audio || !bookVisible(db, ebookId, sees) || !bookVisible(db, audioId, sees))
      return reply.code(404).send({ error: 'not-found' });
    const id = stableId('pair', ebookId, audioId);
    const at = nowIso();
    const by = req.user!.id;
    const released = replace
      ? (
          db
            .prepare(
              `SELECT id FROM pairs WHERE id != ? AND (ebook_id = ? OR audio_id = ?)
                AND status IN ('auto','confirmed','candidate')`,
            )
            .all(id, ebookId, audioId) as { id: string }[]
        ).map((r) => String(r.id))
      : [];
    db.exec('BEGIN IMMEDIATE');
    try {
      const decide = db.prepare(
        'UPDATE pairs SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?',
      );
      for (const other of released) decide.run('rejected', at, by, other);
      if (db.prepare('SELECT id FROM pairs WHERE id = ?').get(id)) {
        decide.run('confirmed', at, by, id);
      } else {
        db.prepare(
          `INSERT INTO pairs (id, ebook_id, audio_id, status, score, evidence_json, created_at, decided_at, decided_by)
           VALUES (?, ?, ?, 'confirmed', 0, ?, ?, ?, ?)`,
        ).run(
          id,
          ebookId,
          audioId,
          JSON.stringify({ notes: ['Manually linked by user.'] }),
          at,
          at,
          by,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    // A pair let go takes back the language it lent; the new one lends its own.
    for (const other of released) recomputePairLanguages(db, other);
    recomputePairLanguages(db, id);
    joinedTitle(id);
    enqueueJob(db, 'align', { pairId: id }, { dedupeKey: `align:${id}` });
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as Record<string, unknown>;
    return { pair: pairDto(row), released };
  });

  /**
   * What a book's page needs to pair it by hand: the edition it is paired
   * with, what the pair scan suggested for it, and every book of the other
   * format - scored the way the pair scan scores them, so the right one is
   * at the top of the list more often than not.
   */
  app.get('/api/books/:id/pairing', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const { id } = req.params as { id: string };
    const sees = seesHidden(req);
    const book = db
      .prepare("SELECT * FROM books WHERE id = ? AND scan_state != 'missing'")
      .get(id) as Record<string, unknown> | undefined;
    if (!book || !bookVisible(db, id, sees)) return reply.code(404).send({ error: 'not-found' });
    const isEbook = book.kind === 'ebook';
    const userId = req.user!.id;
    const summary = (row: Record<string, unknown>) => bookRowToSummary(ctx, userId, row, sees);

    // This book's pairs, decided or not, by the book on the other side.
    const mine = new Map<string, Record<string, unknown>>();
    for (const p of db
      .prepare(
        `SELECT * FROM pairs p WHERE (p.ebook_id = ? OR p.audio_id = ?) AND ${visiblePairSql(sees, 'p')}`,
      )
      .all(id, id) as Record<string, unknown>[]) {
      mine.set(String(isEbook ? p.audio_id : p.ebook_id), p);
    }
    // Which book every book of the other format is paired with already.
    const partners = new Map<string, { id: string; title: string }>();
    for (const p of db
      .prepare(
        `SELECT p.ebook_id, p.audio_id, e.title AS ebook_title, a.title AS audio_title
           FROM pairs p JOIN books e ON e.id = p.ebook_id JOIN books a ON a.id = p.audio_id
          WHERE p.status IN ('auto','confirmed') AND ${visiblePairSql(sees, 'p')}`,
      )
      .all() as Record<string, string>[]) {
      if (isEbook) partners.set(p.audio_id!, { id: p.ebook_id!, title: p.ebook_title! });
      else partners.set(p.ebook_id!, { id: p.audio_id!, title: p.audio_title! });
    }

    const side = (row: Record<string, unknown>) => ({
      title: String(row.title),
      author: (row.author as string) ?? null,
      language: (row.language as string) ?? null,
      series: (row.series as string) ?? null,
      identifiers: JSON.parse(String(row.identifiers_json ?? '{}')) as Record<string, string>,
    });
    const asEbook = (row: Record<string, unknown>): PairInputs['ebook'] => ({
      ...side(row),
      totalChars:
        (JSON.parse(String(row.meta_json ?? '{}')) as { totalChars?: number }).totalChars ?? null,
    });
    const asAudio = (row: Record<string, unknown>): PairInputs['audio'] => ({
      ...side(row),
      durationMs: (row.duration_ms as number) ?? null,
    });

    const out: BookPairing = { linked: [], suggested: [], options: [] };
    for (const other of db
      .prepare(
        `SELECT * FROM books b WHERE b.kind = ? AND b.scan_state != 'missing' AND ${visibleSql(sees)}
          ORDER BY b.title COLLATE NOCASE`,
      )
      .all(isEbook ? 'audio' : 'ebook') as Record<string, unknown>[]) {
      const pair = mine.get(String(other.id));
      const status = pair ? String(pair.status) : null;
      if (pair && (status === 'auto' || status === 'confirmed')) {
        out.linked.push({
          pairId: String(pair.id),
          status,
          switchable: isSwitchable(latestAlignment(db, String(pair.id))),
          book: summary(other),
        });
        continue;
      }
      if (pair && status === 'candidate') {
        out.suggested.push({ pairId: String(pair.id), book: summary(other) });
        continue;
      }
      const { score } = scorePair(
        isEbook
          ? { ebook: asEbook(book), audio: asAudio(other) }
          : { ebook: asEbook(other), audio: asAudio(book) },
      );
      out.options.push({
        book: summary(other),
        score: Math.round(score * 1000) / 1000,
        likely: score >= CANDIDATE_THRESHOLD,
        pairedWith: partners.get(String(other.id)) ?? null,
        dismissed: status === 'rejected',
      });
    }
    // The page switches to a confirmed partner before an automatic one.
    out.linked.sort((a, b) => Number(a.status === 'auto') - Number(b.status === 'auto'));
    // The likely matches first - even one paired elsewhere, since that pair
    // may be the mistake being put right - then the books still free.
    out.options.sort(
      (a, b) =>
        Number(b.likely) - Number(a.likely) ||
        Number(a.pairedWith !== null) - Number(b.pairedWith !== null) ||
        b.score - a.score ||
        a.book.title.localeCompare(b.book.title),
    );
    return out;
  });

  app.post('/api/pairs/:id/align', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: 'not-found' });
    // Asked for by a person: align this pair now, even when this server
    // is set to verify-and-wait.
    const jobId = enqueueJob(
      db,
      'align',
      { pairId: id, force: true },
      { dedupeKey: `align:${id}` },
    );
    return { jobId, queued: jobId !== null };
  });

  /**
   * Align several pairs at once - the "Start all" and
   * multi-select actions. Each becomes an ordinary queued job, so the same
   * one-at-a-time lane and the same live progress apply.
   */
  app.post('/api/pairs/align-many', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const parsed = alignManySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid' });
    let queued = 0;
    let skipped = 0;
    const sees = seesHidden(req);
    for (const id of parsed.data.pairIds) {
      const row = db.prepare('SELECT status FROM pairs WHERE id = ?').get(id) as
        { status: string } | undefined;
      if (
        !row ||
        !['auto', 'confirmed', 'candidate'].includes(row.status) ||
        !pairVisible(db, id, sees)
      ) {
        skipped += 1;
        continue;
      }
      const jobId = enqueueJob(
        db,
        'align',
        { pairId: id, force: true },
        { dedupeKey: `align:${id}` },
      );
      if (jobId) queued += 1;
      else skipped += 1;
    }
    return { queued, skipped };
  });

  /**
   * Confirm several suggestions at once.
   *
   * A library where most books are owned twice produces dozens of
   * candidates, and confirming them one at a time is dozens of taps on a
   * phone - for a decision that is usually "yes, all of these". Each
   * confirmation is the same one the single endpoint makes, alignment
   * included, so nothing here is a shortcut around the review; it is the
   * same review, answered in one go.
   */
  app.post('/api/pairs/confirm-many', async (req, reply) => {
    if (!requireRole(req, reply, 'curator')) return reply;
    const parsed = alignManySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid' });
    let confirmed = 0;
    let skipped = 0;
    const sees = seesHidden(req);
    for (const id of parsed.data.pairIds) {
      // Only a suggestion can be confirmed; anything already decided is left
      // exactly as it is rather than being silently re-linked.
      const row = db.prepare('SELECT status FROM pairs WHERE id = ?').get(id) as
        { status: string } | undefined;
      if (
        !row ||
        row.status !== 'candidate' ||
        !pairVisible(db, id, sees) ||
        !decide(id, 'confirmed', req.user!.id)
      ) {
        skipped += 1;
        continue;
      }
      enqueueJob(db, 'align', { pairId: id }, { dedupeKey: `align:${id}` });
      confirmed += 1;
    }
    return { confirmed, skipped };
  });

  /** Resolve a locator across media: the two-way switch. */
  app.post('/api/pairs/:id/resolve', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = z.object({ from: locatorSchema }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid' });
    const pair = db.prepare('SELECT * FROM pairs WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
    if (!pair) return reply.code(404).send({ error: 'not-found' });
    if (!['auto', 'confirmed'].includes(String(pair.status))) {
      return reply.code(409).send({ error: 'not-linked' });
    }
    const handle = latestAlignment(db, id);
    if (!handle) {
      return {
        to: null,
        resolution: {
          granularity: 'none',
          confidence: 0,
          reason: 'This pair has not been aligned yet.',
        },
      };
    }
    const dd = activeDerivedDir(ctx, String(pair.ebook_id));
    const manifest = loadManifest(dd);
    const sentences = loadSentences(dd);
    if (!manifest || !sentences) {
      return reply.code(409).send({ error: 'ebook-not-indexed' });
    }
    const tracks = db
      .prepare(
        'SELECT start_ms_absolute, duration_ms FROM audio_tracks WHERE book_id = ? ORDER BY idx',
      )
      .all(String(pair.audio_id)) as { start_ms_absolute: number; duration_ms: number }[];
    const rctx: ResolveContext = {
      db,
      alignmentId: handle.alignmentId,
      gaps: handle.summary.gaps,
      tracks: tracks.map((t) => ({
        startMsAbsolute: Number(t.start_ms_absolute),
        durationMs: Number(t.duration_ms),
      })),
      sentences,
      chapterCumChars: manifest.chapters.map((c) => c.cumChars),
      totalChars: manifest.totalChars,
    };
    return resolveSwitch(rctx, parsed.data.from);
  });

  /**
   * A chapter's timings, for reading along with the narration.
   *
   * Per chapter rather than per book: a long audiobook has tens of thousands
   * of segments and the reader only ever needs the one it is showing, so this
   * stays small enough to fetch on a page turn and to sit in an offline
   * package. Ordered by position in the text, which is also the order the
   * player moves through them.
   */
  app.get('/api/pairs/:id/segments/:spineIdx', async (req, reply) => {
    const { id, spineIdx } = req.params as { id: string; spineIdx: string };
    // The finished sync, or as much as a sync under way has settled: a
    // chapter it has not reached yet is simply one with no timings, and
    // `syncing` says why.
    const source = readAlongSource(db, id);
    if (!source) return reply.code(404).send({ error: 'no-alignment' });
    const rows = source.alignmentId
      ? (db
          .prepare(
            `SELECT sentence_id, sentence_ord, start_ms, end_ms, confidence, source, uncertainty_ms
               FROM alignment_segments WHERE alignment_id = ? AND spine_idx = ?
              ORDER BY sentence_ord`,
          )
          .all(source.alignmentId, Number(spineIdx)) as Record<string, unknown>[])
      : [];
    return {
      spineIdx: Number(spineIdx),
      syncing: source.syncing,
      segments: rows.map((r) => ({
        sentenceId: String(r.sentence_id),
        sentenceOrd: Number(r.sentence_ord),
        startMs: Number(r.start_ms),
        endMs: Number(r.end_ms),
        confidence: Number(r.confidence),
        source: String(r.source),
        uncertaintyMs: Number(r.uncertainty_ms ?? 0),
      })),
    };
  });

  /**
   * Where every chapter sits in the narration: the first and last timed
   * moment of each spine item, one row per chapter.
   *
   * This is what lets the reader take "Back to the voice" literally when the
   * voice has wandered into a chapter that is not on screen: it can open the
   * chapter that contains the playhead directly, instead of attaching to the
   * nearest cue of whatever chapter happens to be open and walking from there
   * one fetch at a time. Chapters the aligner never timed are simply absent.
   */
  app.get('/api/pairs/:id/chapters', async (req, reply) => {
    const { id } = req.params as { id: string };
    const source = readAlongSource(db, id);
    if (!source) return reply.code(404).send({ error: 'no-alignment' });
    const alignmentId = source.alignmentId;
    const rows = alignmentId
      ? (db
          .prepare(
            `SELECT spine_idx, MIN(start_ms) AS first_ms, MAX(end_ms) AS last_ms, COUNT(*) AS n
               FROM alignment_segments WHERE alignment_id = ?
              GROUP BY spine_idx ORDER BY spine_idx`,
          )
          .all(alignmentId) as Record<string, unknown>[])
      : [];
    // And the stretches of the narration the ebook does not have, so the
    // reader can say so instead of going quiet: read here, with the bounds,
    // because it is one answer for the whole book and wanted as soon as
    // reading along starts. Worked out against the ebook's sentence index;
    // without one there is nothing to say, not an error.
    let beyondText: NarrationBeyondText[] = [];
    const pair = db.prepare('SELECT ebook_id FROM pairs WHERE id = ?').get(id) as
      { ebook_id: string } | undefined;
    if (pair && alignmentId) {
      const dir = activeDerivedDir(ctx, pair.ebook_id);
      const sentences = loadSentences(dir);
      if (sentences)
        beyondText = narrationBeyondText(
          db,
          alignmentId,
          source.gaps,
          sentences,
          // A sync under way rewrites its alignment as it goes, so the
          // answer kept for it is kept per stage.
          `${alignmentId}:${source.syncing ? source.syncing.throughMs : 'done'}:${dir}`,
        );
    }
    return {
      chapters: rows.map((r) => ({
        spineIdx: Number(r.spine_idx),
        firstMs: Number(r.first_ms),
        lastMs: Number(r.last_ms),
        segments: Number(r.n),
      })),
      beyondText,
      // Which alignment these are, so a reader can tell when a sync under
      // way has finished and its chapter's timings are worth fetching again.
      alignmentId,
      syncing: source.syncing,
    };
  });

  /** Alignment coverage detail for the pairing review screen. */
  app.get('/api/pairs/:id/alignment', async (req, reply) => {
    const { id } = req.params as { id: string };
    const handle = latestAlignment(db, id);
    if (!handle) return reply.code(404).send({ error: 'no-alignment' });
    const buckets = db
      .prepare(
        `SELECT CAST(start_ms / 60000 AS INTEGER) AS minute, AVG(confidence) AS conf, COUNT(*) AS n
         FROM alignment_segments WHERE alignment_id = ? GROUP BY minute ORDER BY minute`,
      )
      .all(handle.alignmentId) as { minute: number; conf: number; n: number }[];
    return {
      summary: handle.summary,
      confidenceByMinute: buckets.map((b) => ({
        minute: Number(b.minute),
        confidence: Math.round(Number(b.conf) * 1000) / 1000,
        segments: Number(b.n),
      })),
    };
  });
}
