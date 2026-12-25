import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  type AppContext,
  activeDerivedDir,
  coversDir,
  derivedRoot,
  derivedVersionDir,
} from '../context.js';
import { nowIso } from '../db/index.js';
import { stableId } from '../util/ids.js';
import { realResolveWithin } from '../util/paths.js';
import {
  applyScan,
  AUDIO_EXTS,
  AUDIO_NAMING_REV,
  discardPairing,
  EBOOK_TEXT_REV,
  FACETS_REV,
  scanRoots,
} from '../scanner/scan.js';
import { extractEpub, loadManifest, loadSentences, loadSentencesText } from '../epub/extract.js';
import { extractCover, probeAudio } from '../audio/probe.js';
import { normaliseLanguage } from '@readport/shared';
import { facetsForBook, writeFacets } from '../library/facets.js';
import { formatBytes } from '../util/format.js';
import { CANDIDATE_THRESHOLD, scorePair } from '../pairing/score.js';
import {
  dropPartialAlignment,
  latestAlignment,
  partialAlignment,
  storeAlignment,
  storePartialAlignment,
} from '../alignment/service.js';
import { textFingerprint, timelineFingerprint } from '../alignment/portable.js';
import { exportAlignments, importAlignments, saveAlignmentFile } from '../alignment/library.js';
import { detectLanguageFromText, detectLanguageFromWindows } from '../alignment/detect-language.js';
import { recomputeBookAndPartners, recomputePairLanguages } from '../library/language.js';
import { proseWindows } from '../library/prose.js';
import {
  LANGUAGE_BACKFILL_JOB,
  runLanguageBackfill,
  withDetectorRev,
} from '../library/redetect.js';
import {
  isInstalled,
  languageByCode,
  modelById,
  modelPath,
  ModelMissingError,
  MODELS,
  resolveAligner,
} from '../alignment/model.js';
import { type EbookSentenceInput } from '../alignment/timings.js';
import { chooseRivalPairs, languageCode } from '../pairing/score.js';
import {
  AUTO_PAIR_THRESHOLD,
  libraryRoots,
  recordAlignSpeed,
  resolveSettings,
} from '../domain/settings.js';
import {
  alignWithCtc,
  AlignmentRefusedError,
  type PartialAlignment,
} from '../alignment/ctc/engine.js';
import { openProbeDecoder, type ProbeWindow } from '../alignment/ctc/emissions.js';
import { dropProbeCache, pruneProbeCaches, withProbeCache } from '../alignment/ctc/probe-cache.js';
import { planFor } from '../alignment/ctc/sparse.js';
import {
  ensureMatches,
  runTranslationAlign,
  TRANSLATION_ALIGN_JOB,
} from '../translations/store.js';
import { foundCoverOf, ownFolderOf } from '../covers/lookup.js';
import { nameAudiobook, type TrackTags } from '../library/audiobookNaming.js';
import {
  enqueueJob,
  jobProgress,
  LeaseLostError,
  retryJob,
  type JobRow,
  type LeaseGuard,
} from './queue.js';

/**
 * Job handler registry. Each handler receives the attempt's LeaseGuard and
 * calls `guard.assertHeld()` immediately before every filesystem/database
 * side effect - so an attempt whose lease expired (blocked heartbeat, long
 * synchronous work, reclaim by another worker) aborts with LeaseLostError
 * instead of clobbering the new owner's run.
 */

export type JobHandler = (ctx: AppContext, job: JobRow, guard: LeaseGuard) => Promise<void>;

export const JOB_HANDLERS: Record<string, JobHandler> = {
  scan: runScan,
  'index-ebook': runIndexEbook,
  'index-audio': runIndexAudio,
  'pair-scan': runPairScan,
  align: runAlign,
  'model-download': runModelDownload,
  'import-alignments': runImportAlignments,
  'export-alignments': runExportAlignments,
  [LANGUAGE_BACKFILL_JOB]: runLanguageBackfill,
  [TRANSLATION_ALIGN_JOB]: runTranslationAlign,
};

/**
 * Take back any saved alignment that belongs to a pair on this server.
 *
 * Runs after every pairing scan, which is what makes a from-scratch redeploy
 * quietly restore itself: the books are found, the pairs are re-made, and the
 * timings that already exist on disk are picked up instead of recomputed. A
 * pair that already has an alignment here is left alone, so this is a no-op on
 * every run but the first.
 */
export async function runImportAlignments(
  ctx: AppContext,
  job: JobRow,
  guard: LeaseGuard,
): Promise<void> {
  const { db } = ctx;
  jobProgress(db, job.id, job.lease_token, 0.05, 'Looking for saved alignments');
  const out = importAlignments(ctx, (done, total) => {
    guard.assertHeld();
    jobProgress(
      db,
      job.id,
      job.lease_token,
      total ? (0.05 + 0.9 * done) / total : 1,
      `Checking ${done} of ${total}`,
    );
  });
  guard.assertHeld();
  const parts = [`Restored ${out.imported}`];
  if (out.unmatched) parts.push(`${out.unmatched} for books not in this library`);
  if (out.rejected.length) parts.push(`${out.rejected.length} could not be used`);
  for (const note of out.notes.slice(0, 5)) ctx.log.info(note);
  jobProgress(
    db,
    job.id,
    job.lease_token,
    1,
    out.scanned === 0 ? 'No saved alignments found' : parts.join(' · '),
  );
  for (const r of out.rejected) ctx.log.warn(`${path.basename(r.file)}: ${r.reason}`);
}

/** Write out every alignment this server holds that is not already on disk. */
export async function runExportAlignments(
  ctx: AppContext,
  job: JobRow,
  guard: LeaseGuard,
): Promise<void> {
  const { db } = ctx;
  const out = exportAlignments(ctx, (done, total) => {
    guard.assertHeld();
    jobProgress(
      db,
      job.id,
      job.lease_token,
      total ? done / total : 1,
      `Saving ${done} of ${total}`,
    );
  });
  guard.assertHeld();
  if (out.problem) ctx.log.warn(out.problem);
  jobProgress(
    db,
    job.id,
    job.lease_token,
    1,
    out.written === 0 ? 'Everything was already saved' : `Saved ${out.written} alignments`,
  );
}

/**
 * Stream a catalog model into RP_MODELS_DIR. Writes to `<file>.part`
 * with progress updates and renames only once the whole file arrived and
 * matches the published size, so a half-download is never mistaken for a
 * model. Resumable across attempts via HTTP Range.
 */
export async function runModelDownload(
  ctx: AppContext,
  job: JobRow,
  guard: LeaseGuard,
): Promise<void> {
  const { db, config } = ctx;
  const { modelId } = JSON.parse(job.payload_json) as { modelId: string };
  const spec = modelById(modelId);
  if (!spec) throw new Error(`Unknown model: ${modelId}`);
  // Already on disk (installed by an earlier run, the CLI, or a file dropped
  // into the volume): nothing to fetch. Makes Retry harmless.
  if (isInstalled(config.modelsDir, spec)) {
    jobProgress(db, job.id, job.lease_token, 1, `${spec.label}: already installed`);
    requeueAlignmentsWaitingFor(ctx, [spec.id]);
    return;
  }
  fs.mkdirSync(config.modelsDir, { recursive: true });
  // Small companion artefacts (vocabularies, configs) come down first: they are
  // kilobytes, and fetching them up front means a finished big file is never
  // left without the metadata that makes it usable.
  for (const extra of spec.extraFiles ?? []) {
    const target = path.join(config.modelsDir, extra.name);
    if (fs.existsSync(target) && fs.statSync(target).size >= extra.sizeBytes * 0.9) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const res = await fetch(extra.url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} from ${extra.url}`);
    fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()));
    guard.assertHeld();
  }
  const dest = modelPath(config.modelsDir, spec);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  let have = 0;
  try {
    have = fs.statSync(part).size;
  } catch {
    have = 0;
  }
  const res = await fetch(spec.url, {
    headers: have > 0 ? { range: `bytes=${have}-` } : {},
    redirect: 'follow',
  });
  if (res.status === 416) {
    have = 0; // server refused the range: start over
    fs.rmSync(part, { force: true });
    return runModelDownload(ctx, job, guard);
  }
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status} from ${spec.url}`);
  const resumed = res.status === 206;
  if (!resumed) have = 0;
  const total = (resumed ? have : 0) + Number(res.headers.get('content-length') ?? spec.sizeBytes);
  let received = have;
  let lastReport = 0;
  const fmt = formatBytes;
  // Throwing in here stops the transfer, and a disk that will not take any
  // more fails the job: written by hand, that error had nobody listening for
  // it and took the whole server down.
  const watched = async function* (body: AsyncIterable<Uint8Array>) {
    for await (const chunk of body) {
      if (guard.isLost()) throw new LeaseLostError(job.id);
      received += chunk.byteLength;
      const now = Date.now();
      if (now - lastReport > 2000) {
        lastReport = now;
        // Removing the model from the UI deletes the .part file: stop streaming.
        if (!fs.existsSync(part)) throw new Error('Download cancelled (model removed)');
        jobProgress(
          db,
          job.id,
          job.lease_token,
          Math.min(0.99, received / total),
          `${spec.label}: ${fmt(received)} of ${fmt(total)}`,
        );
      }
      yield chunk;
    }
  };
  await pipeline(
    res.body as unknown as AsyncIterable<Uint8Array>,
    watched,
    fs.createWriteStream(part, { flags: resumed ? 'a' : 'w' }),
  );
  const size = fs.statSync(part).size;
  if (size < spec.sizeBytes * 0.9) {
    throw new Error(
      `Download incomplete (${fmt(size)} of ${fmt(spec.sizeBytes)}); retry to resume`,
    );
  }
  guard.assertHeld();
  fs.renameSync(part, dest);
  jobProgress(db, job.id, job.lease_token, 1, `${spec.label}: installed (${fmt(size)})`);
  // The model IS installed at this point. Re-queuing the alignments that were
  // waiting for it is bookkeeping - never let it turn a successful download
  // into a failed job.
  try {
    requeueAlignmentsWaitingFor(ctx, [spec.id]);
  } catch (err) {
    ctx.log.error(
      `Model installed, but re-queueing waiting alignments failed: ${(err as Error).message}`,
    );
  }
}

/**
 * Alignments that stopped only because the model was not here yet go again as
 * soon as it lands - whether it arrived through the in-app download, the CLI,
 * or a file dropped into the models volume.
 */
export function requeueAlignmentsWaitingFor(ctx: AppContext, modelIds?: string[]): number {
  const { db, config } = ctx;
  const ids = modelIds ?? MODELS.filter((m) => isInstalled(config.modelsDir, m)).map((m) => m.id);
  let n = 0;
  for (const id of ids) {
    const waiting = db
      .prepare(
        `SELECT id, payload_json FROM jobs WHERE type = 'align' AND state = 'failed' AND error LIKE ?`,
      )
      .all(`model-missing:${id}|%`) as { id: string; payload_json: string }[];
    for (const w of waiting) {
      try {
        // A pair that was restored from a saved file while the model was
        // missing has nothing left to compute.
        const pairId = (JSON.parse(w.payload_json) as { pairId?: string }).pairId;
        if (pairId && latestAlignment(db, pairId)) continue;
        if (retryJob(db, w.id)) n += 1;
      } catch (err) {
        ctx.log.warn(`Could not re-queue alignment ${w.id}: ${(err as Error).message}`);
      }
    }
  }
  if (n) ctx.log.info(`Re-queued ${n} alignment(s) now that the model is installed`);
  return n;
}

export async function runScan(ctx: AppContext, job: JobRow, guard: LeaseGuard): Promise<void> {
  const { db, config } = ctx;
  jobProgress(db, job.id, job.lease_token, 0.05, 'Scanning library roots');
  const roots = libraryRoots(db, config);
  const report = await scanRoots(roots.ebookDirs, roots.audiobookDirs);
  guard.assertHeld();
  const result = applyScan(db, report);
  if (result.kept > 0)
    ctx.log.warn(
      `${result.kept} book(s) are in a folder that is empty or could not be read; left as they were`,
    );
  const covered = giveFolderCovers(ctx);
  if (covered > 0) ctx.log.info(`Found folder covers for ${covered} ebook(s)`);
  jobProgress(
    db,
    job.id,
    job.lease_token,
    0.7,
    `Found ${result.discovered} items (${report.unsupported.length} unsupported formats)`,
  );
  for (const item of result.needsIndex) {
    enqueueJob(
      db,
      item.kind === 'ebook' ? 'index-ebook' : 'index-audio',
      { bookId: item.bookId },
      {
        dedupeKey: `index:${item.bookId}`,
      },
    );
  }
  // Pair scan runs after indexing; it is cheap and idempotent, so enqueue at
  // lower priority - it will see whatever is ready by the time it runs.
  enqueueJob(db, 'pair-scan', {}, { dedupeKey: 'pair-scan', priority: -1 });
  if (report.errors.length) {
    jobProgress(
      db,
      job.id,
      job.lease_token,
      1,
      `Completed with warnings: ${report.errors.join('; ')}`.slice(0, 500),
    );
  }
}

const MAX_FALLBACK_COVER_BYTES = 20 * 1024 * 1024;

function looksLikeJpeg(buf: Buffer): boolean {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function looksLikePng(buf: Buffer): boolean {
  return (
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a
  );
}

/**
 * Fallback folder-cover discovery, hardened: every candidate resolves through
 * realResolveWithin (so a symlink cannot point outside the library root), is
 * opened with O_NOFOLLOW, must be a regular file of sane size, and must carry
 * a real JPEG/PNG signature before its bytes are copied into the cache.
 */
export function copyFallbackCover(
  ctx: AppContext,
  rootDir: string,
  relDir: string,
  bookId: string,
): string | null {
  for (const name of ['cover.jpg', 'cover.png', 'folder.jpg', 'folder.png']) {
    const relCandidate = relDir === '.' ? name : path.join(relDir, name);
    let real: string;
    try {
      real = realResolveWithin(rootDir, relCandidate);
    } catch {
      continue; // missing, or a symlink escaping the library root
    }
    let fd: number;
    try {
      fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    } catch {
      continue;
    }
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size === 0 || st.size > MAX_FALLBACK_COVER_BYTES) continue;
      const buf = Buffer.alloc(st.size);
      let off = 0;
      while (off < st.size) {
        const n = fs.readSync(fd, buf, off, st.size - off, off);
        if (n <= 0) break;
        off += n;
      }
      if (off !== st.size) continue;
      const ext = name.endsWith('.png') ? '.png' : '.jpg';
      if (ext === '.jpg' && !looksLikeJpeg(buf)) continue;
      if (ext === '.png' && !looksLikePng(buf)) continue;
      fs.mkdirSync(coversDir(ctx), { recursive: true });
      const out = path.join(coversDir(ctx), `${bookId}${ext}`);
      fs.writeFileSync(out, buf);
      return out;
    } catch {
      continue;
    } finally {
      fs.closeSync(fd);
    }
  }
  return null;
}

/**
 * Ebooks indexed before indexing looked beside them: each one with no cover,
 * in a folder of its own with a cover.jpg in it, gets that cover now. Cheap
 * for a settled library - only the coverless are looked at - and run with
 * every scan, so a cover added to a book's folder turns up by itself.
 */
export function giveFolderCovers(ctx: AppContext): number {
  const rows = ctx.db
    .prepare(
      `SELECT id, root_dir, rel_path, cover_path, found_cover_path FROM books
        WHERE kind = 'ebook' AND scan_state = 'ready'
          AND (cover_path IS NULL OR cover_path = found_cover_path)`,
    )
    .all() as {
    id: string;
    root_dir: string;
    rel_path: string;
    cover_path: string | null;
    found_cover_path: string | null;
  }[];
  let n = 0;
  for (const row of rows) {
    const ownDir = ownFolderOf(row.root_dir, row.rel_path);
    if (!ownDir) continue;
    const cover = copyFallbackCover(ctx, row.root_dir, ownDir, row.id);
    if (!cover) continue;
    ctx.db.prepare('UPDATE books SET cover_path = ? WHERE id = ?').run(cover, row.id);
    n++;
  }
  return n;
}

function getBook(ctx: AppContext, bookId: string): Record<string, unknown> {
  const row = ctx.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as
    Record<string, unknown> | undefined;
  if (!row) throw new Error(`Book not found: ${bookId}`);
  return row;
}

/**
 * The scanner saw new bytes (it clears `scanned_at` for them): if what they
 * hold is new as well, whatever was paired with the old content goes. The
 * same bytes read differently by a newer build are left alone.
 */
function discardIfContentChanged(
  db: AppContext['db'],
  book: Record<string, unknown>,
  before: unknown,
  after: string,
): void {
  if (book.scanned_at === null && before && before !== after) discardPairing(db, String(book.id));
}

/**
 * Guarded failure-state write: an attempt that lost its lease must not even
 * write the error state - the job's new owner manages the book row now.
 */
function markBookError(ctx: AppContext, guard: LeaseGuard, bookId: string, err: unknown): void {
  if (err instanceof LeaseLostError || guard.isLost()) return;
  try {
    guard.assertHeld();
    ctx.db
      .prepare("UPDATE books SET scan_state = 'error', scan_error = ? WHERE id = ?")
      .run(String((err as Error).message).slice(0, 500), bookId);
  } catch {
    /* lease lost while reporting: stay silent, the owner will overwrite */
  }
}

/**
 * Derived revision for ONE lease attempt. The job id alone is not unique
 * enough: a reclaimed job keeps its id while receiving a fresh lease token,
 * and two overlapping attempts (one stale, one owning) must never share -
 * let alone delete - each other's extraction directory. The token slice
 * makes every attempt's directory its own; only the attempt that still
 * holds the lease at commit time gets to point `books.derived_rev` at its
 * directory, so losers merely leave an orphan for the deferred sweep.
 */
export function derivedRevForAttempt(job: Pick<JobRow, 'id' | 'lease_token'>): string {
  return `v-${job.id}-${job.lease_token.slice(0, 8)}`;
}

/**
 * Grace period before a RETIRED derived version is deleted. The pointer
 * switch is atomic in the database, but route handlers resolve
 * `books.derived_rev` to a path first and open files second - a request
 * that resolved the old revision just before the switch may open its files
 * shortly after. Retired versions therefore stay on disk for a conservative
 * grace period (far longer than any request lifetime) before deletion.
 */
export const DERIVED_GC_GRACE_MS = 5 * 60_000;

/** Sidecar recording when each non-active entry was first seen retired. */
const GC_REGISTRY_FILE = '.rp-gc.json';

/**
 * Deferred, reference-safe garbage collection of derived versions. Runs
 * only AFTER a pointer switch committed. Entries other than the active
 * revision (old versions, legacy unversioned files, leftover unzip scratch
 * from interrupted attempts) are first MARKED retired; only entries whose
 * retirement is older than the grace period are actually deleted, so an
 * in-flight reader that resolved the previous revision before the switch
 * can still open its files. Best-effort throughout: a failed sweep is
 * retried by the next successful re-index (and by the scheduled sweep).
 */
export function sweepDerivedVersions(
  root: string,
  activeRev: string,
  opts: { graceMs?: number; now?: number } = {},
): void {
  const graceMs = opts.graceMs ?? DERIVED_GC_GRACE_MS;
  const now = opts.now ?? Date.now();
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  const registryPath = path.join(root, GC_REGISTRY_FILE);
  let registry: Record<string, number> = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) registry[k] = v;
    }
  } catch {
    registry = {};
  }
  const present = new Set<string>();
  for (const e of entries) {
    if (e.name === activeRev || e.name === GC_REGISTRY_FILE) continue;
    present.add(e.name);
    const retiredAt = registry[e.name];
    if (retiredAt === undefined) {
      registry[e.name] = now; // newly retired: start its grace clock
      continue;
    }
    if (now - retiredAt < graceMs) continue; // an old reader may still hold it
    try {
      fs.rmSync(path.join(root, e.name), { recursive: true, force: true });
      delete registry[e.name];
      present.delete(e.name);
    } catch {
      /* best effort; the next sweep retries */
    }
  }
  // Drop stale bookkeeping (deleted entries, or a revision that became
  // active again before its grace expired).
  for (const name of Object.keys(registry)) {
    if (!present.has(name)) delete registry[name];
  }
  try {
    if (Object.keys(registry).length === 0) {
      fs.rmSync(registryPath, { force: true });
    } else {
      fs.writeFileSync(registryPath, JSON.stringify(registry));
    }
  } catch {
    /* best effort */
  }
}

/**
 * Best-effort in-process follow-up sweep: marks retire immediately (via the
 * post-commit sweep) and actually deletes shortly after the grace period.
 * Re-resolves the ACTIVE revision from the database at fire time - never
 * the captured one - so a version that became active in the meantime is
 * untouched. If the process dies first, the next successful re-index's
 * sweep finishes the job.
 */
export function scheduleDerivedSweep(
  ctx: AppContext,
  bookId: string,
  graceMs = DERIVED_GC_GRACE_MS,
): void {
  const t = setTimeout(() => {
    try {
      const row = ctx.db.prepare('SELECT derived_rev FROM books WHERE id = ?').get(bookId) as
        { derived_rev: string | null } | undefined;
      // NULL means the legacy layout is active: the whole root is live content.
      if (!row?.derived_rev) return;
      sweepDerivedVersions(derivedRoot(ctx, bookId), row.derived_rev, { graceMs });
    } catch {
      /* best effort */
    }
  }, graceMs + 1000);
  t.unref?.();
}

export async function runIndexEbook(
  ctx: AppContext,
  job: JobRow,
  guard: LeaseGuard,
): Promise<void> {
  const { bookId } = JSON.parse(job.payload_json) as { bookId: string };
  const { db } = ctx;
  const book = getBook(ctx, bookId);
  guard.assertHeld();
  db.prepare("UPDATE books SET scan_state = 'indexing', scan_error = NULL WHERE id = ?").run(
    bookId,
  );
  try {
    const abs = realResolveWithin(String(book.root_dir), String(book.rel_path));
    jobProgress(db, job.id, job.lease_token, 0.2, `Extracting ${path.basename(abs)}`);
    // Crash-safe re-index: extract into a fresh IMMUTABLE versioned
    // directory UNIQUE TO THIS LEASE ATTEMPT, then switch the database
    // pointer (books.derived_rev) in a single transaction. Readers resolve
    // the active version, so there is never a moment without a complete
    // derived directory; a reclaimed job's overlapping attempts each write
    // their own directory (never each other's), old versions are retired
    // only after the switch committed and deleted only after a grace
    // period, and a crash at any point leaves either the old version
    // active or the new one - never neither.
    const rev = derivedRevForAttempt(job);
    const root = derivedRoot(ctx, bookId);
    const newDir = derivedVersionDir(ctx, bookId, rev);
    fs.rmSync(newDir, { recursive: true, force: true }); // only ever this attempt's own dir
    let result;
    try {
      // Lease ownership is threaded into extraction: a reclaimed attempt
      // aborts mid-extraction instead of writing to completion.
      result = await extractEpub(abs, bookId, newDir, {
        assertOwnership: () => guard.assertHeld(),
      });
    } catch (err) {
      // Failure cleanup touches ONLY this attempt's directory; a stale
      // attempt never deletes the directory of the attempt that owns the
      // job now.
      fs.rmSync(newDir, { recursive: true, force: true });
      throw err;
    }

    guard.assertHeld();
    let coverPath: string | null = null;
    if (result.coverFile) {
      fs.mkdirSync(coversDir(ctx), { recursive: true });
      coverPath = path.join(coversDir(ctx), `${bookId}.${result.coverExt ?? 'jpg'}`);
      // Attempt-private temp + atomic rename: the shared active cover path
      // is never mid-write, and ownership is validated immediately before
      // publication.
      const tmpCover = `${coverPath}.${job.lease_token.slice(0, 8)}.tmp`;
      try {
        fs.copyFileSync(result.coverFile, tmpCover);
        guard.assertHeld();
        fs.renameSync(tmpCover, coverPath);
      } finally {
        fs.rmSync(tmpCover, { force: true });
      }
    }
    // No cover in the file: the cover.jpg beside it, when the folder is this
    // book's own (Calibre's layout), and failing that one a curator picked.
    if (!coverPath) {
      const ownDir = ownFolderOf(String(book.root_dir), String(book.rel_path));
      if (ownDir) coverPath = copyFallbackCover(ctx, String(book.root_dir), ownDir, bookId);
    }
    if (!coverPath) coverPath = foundCoverOf(db, bookId);

    // Atomic pointer switch: chapters and book metadata (including
    // derived_rev) commit together, revalidated against the lease
    // immediately beforehand.
    guard.assertHeld();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM chapters WHERE book_id = ?').run(bookId);
      const insCh = db.prepare(
        'INSERT INTO chapters (book_id, idx, title, spine_idx, href) VALUES (?, ?, ?, ?, ?)',
      );
      let chIdx = 0;
      for (const t of result.manifest.toc) {
        if (t.depth > 1) continue; // keep chapters shallow; full toc lives in the manifest
        insCh.run(bookId, chIdx++, t.title, t.spineIdx, t.fragment);
      }

      const prevMeta = JSON.parse(String(book.meta_json ?? '{}'));
      // What a saved alignment recognises this book by. Computed here because
      // this is where the sentence index is built, and it is the sentence ids
      // - not the file's bytes - that a stored timing actually depends on.
      const textFp = textFingerprint(
        result.sentencesByChapter.flatMap((chapter) => chapter.map((sent) => sent.id)),
      );
      // What the prose itself says, kept beside what the file declares. It
      // is read from windows spread through the chapter text just written,
      // and the detector answers only when they agree with a clear margin -
      // an answer that then outranks the file's tag (so often a tool's
      // default) and yields only to a curator's override.
      const detected = detectLanguageFromWindows(proseWindows(newDir));
      discardIfContentChanged(db, book, book.text_fingerprint, textFp);
      db.prepare(
        `UPDATE books SET title = ?, author = ?, language_metadata = ?, language_detected = ?,
           series = ?, series_idx = ?,
           identifiers_json = ?, cover_path = ?, scan_state = 'ready', scanned_at = ?,
           meta_json = ?, derived_rev = ?, text_fingerprint = ?
         WHERE id = ?`,
      ).run(
        result.meta.title,
        result.meta.author,
        result.meta.language,
        detected ? normaliseLanguage(detected.language) : null,
        result.meta.series,
        result.meta.seriesIdx,
        JSON.stringify(result.meta.identifiers),
        coverPath,
        nowIso(),
        JSON.stringify(
          withDetectorRev({
            ...prevMeta,
            totalChars: result.manifest.totalChars,
            // Read by the current way of reading text: a book that still has
            // none is not read again for it (scanner/scan.ts textlessStale).
            textRev: EBOOK_TEXT_REV,
            direction: result.manifest.direction,
            spineCount: result.manifest.chapters.length,
            publisher: result.meta.publisher,
            description: result.meta.description,
          }),
        ),
        rev,
        textFp,
        bookId,
      );
      // The library's own tags, as ways to browse it. In the same transaction
      // as the metadata they came from, so the sidebar can never show a genre
      // for a book whose indexing rolled back.
      writeFacets(
        db,
        bookId,
        facetsForBook({
          genres: result.meta.subjects,
          publisher: result.meta.publisher,
          year: result.meta.year,
          rating: result.meta.rating,
        }),
      );
      db.prepare('UPDATE books SET facets_rev = ? WHERE id = ?').run(FACETS_REV, bookId);
      recomputeBookAndPartners(db, bookId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    // Only after the switch committed: retire old versions and orphans.
    // Deletion is DEFERRED past a grace period so a request that resolved
    // the previous revision just before the switch can still open its
    // files (reference-safe GC; see sweepDerivedVersions).
    sweepDerivedVersions(root, rev);
    scheduleDerivedSweep(ctx, bookId);
    // New text, so its paragraphs are matched again against the book's
    // other languages; a book linked to nothing costs one lookup.
    ensureMatches(db, bookId);
  } catch (err) {
    markBookError(ctx, guard, bookId, err);
    throw err;
  }
}

/** Upper bound on one embedded-cover ffmpeg run; a hung ffmpeg is killed. */
export const COVER_FFMPEG_TIMEOUT_MS = 60_000;

/**
 * Lease-guarded, attempt-isolated embedded-cover extraction. ffmpeg never
 * writes the shared active cover path directly: output goes to an
 * attempt-unique temp file, the run is bounded by a timeout and aborted if
 * the lease is lost mid-flight, ownership is revalidated immediately
 * before publication, and publication is an atomic rename. A stale attempt
 * cleans up only its OWN temp output - never another attempt's file and
 * never the published cover.
 */
export async function extractCoverAtomic(
  ctx: AppContext,
  guard: LeaseGuard,
  src: string,
  bookId: string,
  attemptTag: string,
  opts: {
    extract?: typeof extractCover;
    timeoutMs?: number;
    watchIntervalMs?: number;
  } = {},
): Promise<string | null> {
  const extract = opts.extract ?? extractCover;
  fs.mkdirSync(coversDir(ctx), { recursive: true });
  const finalOut = path.join(coversDir(ctx), `${bookId}.jpg`);
  // The temp name must still end in .jpg so ffmpeg picks the same muxer it
  // would for the final path.
  const tmpOut = path.join(coversDir(ctx), `.cover-${bookId}-${attemptTag}.tmp.jpg`);
  const abort = new AbortController();
  const watch = setInterval(() => {
    guard.heartbeat();
    if (guard.isLost()) abort.abort();
  }, opts.watchIntervalMs ?? 1000);
  watch.unref?.();
  try {
    const ok = await extract(src, tmpOut, {
      timeoutMs: opts.timeoutMs ?? COVER_FFMPEG_TIMEOUT_MS,
      signal: abort.signal,
    });
    // Ownership is validated BEFORE the output can become visible - a
    // reclaimed attempt (including one whose ffmpeg was just aborted)
    // throws here and publishes nothing.
    guard.assertHeld();
    if (!ok || !fs.existsSync(tmpOut)) return null;
    fs.renameSync(tmpOut, finalOut); // atomic publication
    return finalOut;
  } finally {
    clearInterval(watch);
    fs.rmSync(tmpOut, { force: true }); // this attempt's own leftover only
  }
}

export async function runIndexAudio(
  ctx: AppContext,
  job: JobRow,
  guard: LeaseGuard,
): Promise<void> {
  const { bookId } = JSON.parse(job.payload_json) as { bookId: string };
  const { db } = ctx;
  const book = getBook(ctx, bookId);
  guard.assertHeld();
  db.prepare("UPDATE books SET scan_state = 'indexing', scan_error = NULL WHERE id = ?").run(
    bookId,
  );
  try {
    const trackRows = db
      .prepare('SELECT * FROM audio_tracks WHERE book_id = ? ORDER BY idx')
      .all(bookId) as Record<string, unknown>[];
    let absoluteMs = 0;
    const tagged: TrackTags[] = [];
    let language: string | null = null;
    const genres = new Set<string>();
    let narrator: string | null = null;
    let year: number | null = null;
    const chapters: { title: string; startMs: number; endMs: number }[] = [];
    let hasEmbeddedCover = false;
    let firstTrackAbs: string | null = null;
    const trackDurationsMs: number[] = [];

    for (const [i, t] of trackRows.entries()) {
      const abs = realResolveWithin(String(book.root_dir), String(t.rel_path));
      if (i === 0) firstTrackAbs = abs;
      jobProgress(
        db,
        job.id,
        job.lease_token,
        0.1 + (0.7 * i) / trackRows.length,
        `Probing ${path.basename(abs)}`,
      );
      const probe = await probeAudio(abs);
      guard.assertHeld();
      db.prepare(
        'UPDATE audio_tracks SET duration_ms = ?, start_ms_absolute = ?, title = ? WHERE book_id = ? AND idx = ?',
      ).run(probe.durationMs, absoluteMs, probe.title, bookId, Number(t.idx));
      if (probe.chapters.length > 0) {
        for (const c of probe.chapters) {
          chapters.push({
            title: c.title ?? `Chapter ${chapters.length + 1}`,
            startMs: absoluteMs + c.startMs,
            endMs: absoluteMs + c.endMs,
          });
        }
      } else if (trackRows.length > 1) {
        chapters.push({
          title: probe.title ?? path.basename(String(t.rel_path)).replace(/\.[^.]+$/, ''),
          startMs: absoluteMs,
          endMs: absoluteMs + probe.durationMs,
        });
      }
      trackDurationsMs.push(probe.durationMs);
      absoluteMs += probe.durationMs;
      tagged.push({ album: probe.album, artist: probe.artist, title: probe.title });
      language = language ?? probe.language;
      // Tags are per file, and a multi-file audiobook usually repeats them.
      // Union rather than first-wins: a book split by chapter sometimes tags
      // only some parts, and a genre on part three counts.
      for (const g of probe.genres) genres.add(g);
      narrator = narrator ?? probe.narrator;
      year = year ?? probe.year;
      hasEmbeddedCover = hasEmbeddedCover || probe.hasCover;
    }

    // Cover: embedded art, else cover.jpg/png in the book folder.
    guard.assertHeld();
    let coverPath: string | null = null;
    fs.mkdirSync(coversDir(ctx), { recursive: true });
    if (hasEmbeddedCover && firstTrackAbs) {
      coverPath = await extractCoverAtomic(
        ctx,
        guard,
        firstTrackAbs,
        bookId,
        job.lease_token.slice(0, 8),
      );
    }
    if (!coverPath && trackRows.length > 0) {
      const firstRel = String(trackRows[0]!.rel_path);
      coverPath = copyFallbackCover(ctx, String(book.root_dir), path.dirname(firstRel), bookId);
    }
    // Neither: the cover a curator picked for it, if there is one.
    if (!coverPath) coverPath = foundCoverOf(db, bookId);

    guard.assertHeld();
    db.prepare('DELETE FROM chapters WHERE book_id = ?').run(bookId);
    const insCh = db.prepare(
      'INSERT INTO chapters (book_id, idx, title, start_ms, end_ms) VALUES (?, ?, ?, ?, ?)',
    );
    chapters.forEach((c, idx) => insCh.run(bookId, idx, c.title, c.startMs, c.endMs));

    // Named from the tags its files agree on, else from its folders
    // (library/audiobookNaming.ts) - never from its first file's own title.
    const relPath = String(book.rel_path);
    const named = nameAudiobook(
      relPath,
      AUDIO_EXTS.has(path.extname(relPath).toLowerCase()),
      tagged,
    );
    const meta = JSON.parse(String(book.meta_json ?? '{}')) as Record<string, unknown>;
    // Timings are milliseconds on a line made by laying these files end to
    // end, so it is the sequence of lengths that has to be unchanged for an
    // alignment to still be true of this audiobook.
    const timelineFp = timelineFingerprint(trackDurationsMs);
    discardIfContentChanged(db, book, book.audio_timeline_fingerprint, timelineFp);
    db.prepare(
      `UPDATE books SET title = ?, author = ?, series = ?, series_idx = ?,
         language_metadata = COALESCE(?, language_metadata), duration_ms = ?, cover_path = ?,
         scan_state = 'ready', scanned_at = ?, audio_timeline_fingerprint = ?, meta_json = ?
       WHERE id = ?`,
    ).run(
      named.title,
      named.author,
      named.series,
      named.seriesIdx,
      // ffmpeg reports ISO 639-2; an EPUB declares ISO 639-1. Stored in one
      // form so the two halves of a paired book agree about their language.
      normaliseLanguage(language),
      absoluteMs,
      coverPath,
      nowIso(),
      timelineFp,
      JSON.stringify({ ...meta, namingRev: AUDIO_NAMING_REV }),
      bookId,
    );
    recomputeBookAndPartners(db, bookId);
    writeFacets(db, bookId, facetsForBook({ genres: [...genres], narrator, year }));
    db.prepare('UPDATE books SET facets_rev = ? WHERE id = ?').run(FACETS_REV, bookId);
  } catch (err) {
    markBookError(ctx, guard, bookId, err);
    throw err;
  }
}

export async function runPairScan(ctx: AppContext, job: JobRow, guard: LeaseGuard): Promise<void> {
  const { db } = ctx;
  const { values: settings } = resolveSettings(db, ctx.config);
  // Index jobs from the same scan may still be running (they share the
  // worker pool). Pairing only considers 'ready' books, so instead of
  // silently missing late-indexed titles, come back once indexing is done.
  const pendingIndex = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM jobs WHERE id != ? AND state IN ('queued','running')
         AND type IN ('index-ebook','index-audio')`,
      )
      .get(job.id) as { c: number }
  ).c;
  if (pendingIndex > 0) {
    jobProgress(db, job.id, job.lease_token, 0.1, `Waiting for ${pendingIndex} index job(s)`);
    await new Promise((r) => setTimeout(r, 5000));
    guard.assertHeld();
    enqueueJob(db, 'pair-scan', {}, { dedupeKey: 'pair-scan-retry', priority: -1 });
    return;
  }
  const ebooks = db
    .prepare("SELECT * FROM books WHERE kind = 'ebook' AND scan_state = 'ready'")
    .all() as Record<string, unknown>[];
  const audios = db
    .prepare("SELECT * FROM books WHERE kind = 'audio' AND scan_state = 'ready'")
    .all() as Record<string, unknown>[];
  jobProgress(
    db,
    job.id,
    job.lease_token,
    0.2,
    `Comparing ${ebooks.length} ebooks x ${audios.length} audiobooks`,
  );

  // A candidate is a guess, not a decision - and a guess made by an older
  // version of the scorer outlives the fix that should have retired it.
  // (Confirmed, auto and rejected pairs ARE decisions and are never touched.)
  //
  // A guess that already has an alignment, or one being aligned right now, is
  // left alone: deleting it would orphan hours of computed timings.
  db.prepare(
    `DELETE FROM pairs
      WHERE status = 'candidate'
        AND id NOT IN (SELECT pair_id FROM alignments)
        AND id NOT IN (
          SELECT json_extract(payload_json, '$.pairId') FROM jobs
           WHERE type = 'align' AND state IN ('queued','running')
        )`,
  ).run();

  /** Every pair worth considering, before they are made to compete. */
  const scored: {
    e: Record<string, unknown>;
    a: Record<string, unknown>;
    score: number;
    evidence: ReturnType<typeof scorePair>['evidence'];
  }[] = [];

  const sideOf = (b: Record<string, unknown>) => ({
    title: String(b.title),
    author: (b.author as string) ?? null,
    language: (b.language as string) ?? null,
    series: (b.series as string) ?? null,
    identifiers: JSON.parse(String(b.identifiers_json ?? '{}')),
  });
  const audioSides = audios.map((a) => ({
    a,
    side: { ...sideOf(a), durationMs: (a.duration_ms as number) ?? null },
  }));
  const partnersOf = db.prepare('SELECT audio_id FROM pairs WHERE ebook_id = ?');
  for (const e of ebooks) {
    // Hundreds of books against hundreds is seconds of comparing: the server
    // answers its readers, and its health check, between one and the next.
    await new Promise((r) => setImmediate(r));
    guard.assertHeld();
    const meta = JSON.parse(String(e.meta_json ?? '{}'));
    const ebookSide = { ...sideOf(e), totalChars: meta.totalChars ?? null };
    const decided = new Set(
      (partnersOf.all(String(e.id)) as { audio_id: string }[]).map((r) => r.audio_id),
    );
    for (const { a, side } of audioSides) {
      if (decided.has(String(a.id))) continue; // decisions (incl. rejections) are durable
      const { score, evidence } = scorePair({ ebook: ebookSide, audio: side });
      if (score < CANDIDATE_THRESHOLD) continue;
      scored.push({ e, a, score, evidence });
    }
  }

  // Books already linked (or already dismissed) are settled. A settled ebook
  // or audiobook is nobody else's best match, so it takes its side out of the
  // competition below entirely. Read now, with somebody's choice made while
  // the comparing went on.
  const settledEbooks = new Set<string>();
  const settledAudios = new Set<string>();
  for (const row of db
    .prepare("SELECT ebook_id, audio_id FROM pairs WHERE status IN ('auto','confirmed')")
    .all() as { ebook_id: string; audio_id: string }[]) {
    settledEbooks.add(String(row.ebook_id));
    settledAudios.add(String(row.audio_id));
  }

  /**
   * Make the candidates compete.
   *
   * Scoring each pair on its own means one ebook can be suggested against
   * several audiobooks and vice versa. Someone who owns two books by the same
   * author in both formats gets the two right pairs AND the two crossed ones,
   * and the crossed ones are indistinguishable on the shelf.
   *
   * A book has one audiobook. So a pair is only offered when it is the best
   * on BOTH sides - or close enough to the best to be a genuine toss-up,
   * which is what two editions of the same book look like. Anything a clearly
   * better partner outbids is dropped: the right pair is still suggested, and
   * the crossed one is not.
   */
  const winners = chooseRivalPairs(
    scored.map((p) => ({
      ebookId: String(p.e.id),
      audioId: String(p.a.id),
      score: p.score,
      item: p,
    })),
    { settledEbooks, settledAudios },
  );

  const toAlign: string[] = [];
  for (const { ebookId: eId, audioId: aId, score, item } of winners) {
    const { evidence } = item;
    // Metadata alone NEVER links two editions. A high-scoring match stays a
    // candidate until the narration itself has been checked against the
    // text, which happens in runAlign.
    const autoEligible = score >= AUTO_PAIR_THRESHOLD;
    const pairId = stableId('pair', eId, aId);
    guard.assertHeld();
    if (autoEligible) {
      evidence.notes.push('Strong metadata match - waiting to be checked against the narration.');
    }
    const added = db
      .prepare(
        `INSERT INTO pairs (id, ebook_id, audio_id, status, score, evidence_json, created_at)
         VALUES (?, ?, ?, 'candidate', ?, ?, ?) ON CONFLICT DO NOTHING`,
      )
      .run(pairId, eId, aId, score, JSON.stringify(evidence), nowIso());
    if (added.changes && autoEligible && settings.autoAlign) toAlign.push(pairId);
  }

  // Before anything is computed: an alignment that already exists on disk for
  // one of these pairs is hours of work this server does not have to redo.
  // Restored HERE, synchronously, before a single align job is queued - a
  // queued import at a higher priority did not help, because align jobs run
  // in their own lane and the first of them was decoding audio before the
  // import had been enqueued. Skipped entirely when the operator has said
  // they would rather start fresh - in which case the files are left alone,
  // not deleted, so the decision stays reversible.
  if (settings.importSavedAlignments) {
    jobProgress(db, job.id, job.lease_token, 0.9, 'Looking for saved alignments');
    const restored = importAlignments(ctx, () => guard.assertHeld());
    if (restored.imported > 0)
      ctx.log.info(`Restored ${restored.imported} saved alignment(s) before aligning`);
    for (const note of restored.notes.slice(0, 5)) ctx.log.info(note);
    for (const r of restored.rejected) ctx.log.warn(`${path.basename(r.file)}: ${r.reason}`);
  }
  for (const pairId of toAlign) {
    if (latestAlignment(db, pairId)) continue;
    enqueueJob(db, 'align', { pairId }, { dedupeKey: `align:${pairId}`, priority: -2 });
  }
}

/**
 * A sync's kept probes (probe-cache.ts) that nothing has touched for this
 * long belong to a sync that failed for good and was never asked for again.
 */
const PROBE_CACHE_MAX_AGE_MS = 14 * 86_400_000;
/** How far back a sync's pace is measured from, for the reader's estimate. */
const SYNC_RATE_WINDOW_MS = 10 * 60_000;

/** A book position as h:mm:ss, for the job's own status line. */
function clockTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export async function runAlign(ctx: AppContext, job: JobRow, guard: LeaseGuard): Promise<void> {
  const { db, config } = ctx;
  const payload = JSON.parse(job.payload_json) as { pairId: string; force?: boolean };
  const { pairId } = payload;
  const { values: settings } = resolveSettings(db, config);
  const pair = db.prepare('SELECT * FROM pairs WHERE id = ?').get(pairId) as
    Record<string, unknown> | undefined;
  if (!pair) throw new Error(`Pair not found: ${pairId}`);
  if (!['auto', 'confirmed', 'candidate'].includes(String(pair.status))) {
    throw new Error(`Pair ${pairId} is ${pair.status}; not aligning`);
  }
  // Already aligned - restored from a saved file, or computed by an earlier
  // job - and nobody asked for it again: hours of CPU are not spent to
  // replace an alignment with the same alignment. `force` is what the
  // Pairing page's own button sends, and that means it.
  if (!payload.force && latestAlignment(db, pairId)) {
    jobProgress(db, job.id, job.lease_token, 1, 'Already aligned; nothing to recompute');
    return;
  }

  const ebook = getBook(ctx, String(pair.ebook_id));
  const audio = getBook(ctx, String(pair.audio_id));
  const dd = activeDerivedDir(ctx, String(ebook.id));
  const manifest = loadManifest(dd);
  const sentences = loadSentences(dd);
  const sentencesText = loadSentencesText(dd);
  if (!manifest || !sentences || !sentencesText) {
    throw new Error('Ebook derived index missing; re-run the library scan first.');
  }

  const trackRows = db
    .prepare('SELECT * FROM audio_tracks WHERE book_id = ? ORDER BY idx')
    .all(String(audio.id)) as Record<string, unknown>[];
  const trackPaths = trackRows.map((t) =>
    realResolveWithin(String(audio.root_dir), String(t.rel_path)),
  );

  // Which language this is: the pair's override, then what the ebook says,
  // then the audio tags, then the ebook's own prose, then the instance
  // default. The language decides only how numbers and abbreviations are
  // spelled out for matching - script transliteration is keyed on the
  // characters themselves - so a wrong answer costs anchors around numbers
  // and nothing else.
  let language = languageCode(pair.language as string | null);
  let languageSource = 'set by you';
  if (!language) {
    language = languageCode(ebook.language as string | null);
    languageSource = 'from the ebook';
  }
  if (!language) {
    language = languageCode(audio.language as string | null);
    languageSource = 'from the audio tags';
  }
  if (!language) {
    const guess = detectLanguageFromText(sentencesText.flat().join(' '));
    if (guess) {
      language = languageCode(guess.language);
      languageSource = 'read from the text';
    }
  }
  if (!language) {
    language = languageCode(settings.defaultLanguage) ?? 'en';
    languageSource = 'the server default';
  }
  guard.assertHeld();
  // Recorded now, whether or not the alignment can proceed: this is what
  // reading the ebook settled on, and it is the same answer a finished run
  // would record - so the Pairing page can show it before the model is here.
  db.prepare('UPDATE pairs SET detected_language = ? WHERE id = ?').run(language, pairId);
  jobProgress(
    db,
    job.id,
    job.lease_token,
    0.15,
    `Language: ${languageByCode(language)?.label ?? language} (${languageSource})`,
  );

  // Sentences in reading order.
  const input: EbookSentenceInput[] = [];
  const inputText: string[] = [];
  sentences.forEach((chapter, spineIdx) => {
    chapter.forEach((s, i) => {
      const text = sentencesText[spineIdx]?.[i] ?? '';
      input.push({
        sentenceId: s.id,
        spineIdx,
        sentenceOrd: s.ord,
        tokens: text.split(' ').filter(Boolean),
      });
      inputText.push(text);
    });
  });

  // The acoustic model listens to the narration and the result is matched
  // against the text above. How well it matches is also the edition check: a
  // different edition produces almost no matches and the pair is handed back
  // undecided rather than aligned wrongly.
  {
    const aligner = resolveAligner(config.modelsDir);
    if (!aligner) throw new ModelMissingError();

    // Listening is very nearly the whole job - minutes of it against seconds
    // of everything else - so it gets very nearly the whole bar. The old 0.18
    // floor meant the bar showed a fifth done before the model had heard a
    // second, and the client's remaining-time estimate divides elapsed by
    // progress: a fifth of the bar for none of the time told the reader the
    // book would be finished in about half the time it actually takes.
    jobProgress(db, job.id, job.lease_token, 0.03, 'Listening to the narration');
    const alignStartedAt = Date.now();
    const controller = new AbortController();
    const stopOnLostLease = setInterval(() => {
      if (guard.isLost()) controller.abort();
    }, 5_000);

    // What the sync hears, kept so a restart - a deploy, a crash - picks up
    // where it stopped instead of at the first second of the narration
    // (probe-cache.ts). Keyed to the model and the audio files, so a cache
    // of anything else is never served.
    const cacheDir = path.join(config.dataDir, 'align-cache');
    pruneProbeCaches(cacheDir, PROBE_CACHE_MAX_AGE_MS);
    const cacheFile = path.join(cacheDir, `${pairId}.ndjson`);
    const signature = createHash('sha1')
      .update(
        JSON.stringify({
          model: aligner.modelPath,
          modelBytes: fs.statSync(aligner.modelPath, { throwIfNoEntry: false })?.size ?? 0,
          tracks: trackRows.map((t) => [t.rel_path, t.duration_ms, t.size_bytes]),
        }),
      )
      .digest('hex');
    const spans = trackRows.map((t) => ({
      from: Number(t.start_ms_absolute ?? 0),
      to: Number(t.start_ms_absolute ?? 0) + Number(t.duration_ms ?? 0),
    }));
    /** What a probe puts through the model: clipped to its track, nothing under a second. */
    const heardMsOf = (w: ProbeWindow) => {
      const span = spans.find((t) => w.startMs >= t.from && w.startMs < t.to);
      const core = span ? Math.min(w.durationMs, span.to - w.startMs) : 0;
      return core >= 1000 ? core : 0;
    };

    // Read along from the start while the rest syncs: each opening of the
    // book the sync settles becomes the pair's partial alignment, which read
    // along follows until the finished one replaces it. Only for a pair with
    // no finished sync - a re-sync leaves the one being read alone.
    const readingFinished = latestAlignment(db, pairId) !== null;
    let ownsPartial = false;
    let readyThroughMs = 0;
    const published: { at: number; throughMs: number }[] = [];
    const onPartial = (p: PartialAlignment) => {
      // A sync starting over its cache passes through openings shorter than
      // the one a reader may already be using: that stays until this run
      // has got past it.
      if (!ownsPartial) {
        const before = partialAlignment(db, pairId)?.progress.throughMs ?? 0;
        if (before > p.throughMs) return;
        ownsPartial = true;
      }
      const now = Date.now();
      published.push({ at: now, throughMs: p.throughMs });
      while (published.length > 2 && now - published[0]!.at > SYNC_RATE_WINDOW_MS)
        published.shift();
      const first = published[0]!;
      guard.assertHeld();
      try {
        storePartialAlignment(db, pairId, language, p.model, p.result, {
          throughMs: p.throughMs,
          throughSpine: p.result.segments[p.result.segments.length - 1]?.spineIdx ?? 0,
          audioMs: p.audioMs,
          rate: now > first.at ? (p.throughMs - first.throughMs) / (now - first.at) : 0,
          updatedAt: nowIso(),
        });
        readyThroughMs = p.throughMs;
      } catch (err) {
        // Reading along early is a head start, not the job: a write that
        // fails here must not throw away the sync that is still running.
        ctx.log.warn(`Could not save the synced opening of ${pairId}: ${(err as Error).message}`);
      }
    };

    let ctc;
    try {
      ctc = await alignWithCtc({
        modelPath: aligner.modelPath,
        vocabPath: aligner.vocabPath,
        trackPaths,
        trackStartMs: trackRows.map((t) => Number(t.start_ms_absolute ?? 0)),
        trackDurationMs: trackRows.map((t) => Number(t.duration_ms ?? 0) || undefined),
        language,
        sentences: input,
        sentenceText: inputText,
        threads: Math.max(1, config.alignThreads),
        plan: planFor(settings.alignPrecision) ?? undefined,
        signal: controller.signal,
        onProgress: (f: number, detail: string) =>
          jobProgress(
            db,
            job.id,
            job.lease_token,
            0.03 + 0.93 * f,
            readyThroughMs > 0
              ? `Read along ready to ${clockTime(readyThroughMs)} · ${detail}`
              : detail,
          ),
        onPartial: readingFinished ? undefined : onPartial,
        openDecoder: async (opts) =>
          withProbeCache(await openProbeDecoder(opts), {
            file: cacheFile,
            signature,
            heardMsOf,
          }),
      });
    } catch (err) {
      if (err instanceof AlignmentRefusedError) {
        // Not this book: nothing it heard is worth keeping, and nothing it
        // settled may be read along with.
        dropProbeCache(cacheFile);
        if (!guard.isLost()) dropPartialAlignment(db, pairId);
        const refusal: AlignmentRefusedError = err;
        // Not a crash: the evidence says these are different works. Record it
        // where the operator will see it and leave the pair undecided.
        const ev = JSON.parse(String(pair.evidence_json ?? '{}'));
        ev.notes = (ev.notes ?? []).filter((n: string) => !n.startsWith('Narration'));
        ev.notes.push(`Narration check failed - ${refusal.message}`);
        ev.contentScore = 0;
        guard.assertHeld();
        db.prepare('UPDATE pairs SET evidence_json = ? WHERE id = ?').run(
          JSON.stringify(ev),
          pairId,
        );
        jobProgress(
          db,
          job.id,
          job.lease_token,
          1,
          'Not the same work - waiting for your decision',
        );
        return;
      }
      throw err;
    } finally {
      clearInterval(stopOnLostLease);
    }

    // What this machine can actually do, so the Pairing page's estimate comes
    // from measurement rather than a guess.
    try {
      recordAlignSpeed(db, ctc.audioMs, Date.now() - alignStartedAt);
    } catch {
      /* estimates are a nicety; never fail a finished alignment for them */
    }

    const ev = JSON.parse(String(pair.evidence_json ?? '{}'));
    ev.contentScore = Math.min(1, Math.round(ctc.narrationRatio * 1000) / 1000);
    ev.notes = (ev.notes ?? []).filter(
      (n: string) => !n.startsWith('Narration') && !n.startsWith('Strong metadata match'),
    );
    ev.notes.push(
      `Narration matched the text at ${ctc.stats.monotoneAnchors.toLocaleString()} points - linked automatically.`,
    );
    const compat = {
      contentScore: ev.contentScore,
      coverage: ctc.result.coverage,
      meanConfidence: ctc.result.meanConfidence,
      warning:
        ctc.narrationRatio < 0.7
          ? 'The narration covers noticeably less text than the ebook - it may be abridged, or the ebook may carry a lot of unnarrated matter.'
          : null,
    };
    guard.assertHeld();
    db.prepare('UPDATE pairs SET evidence_json = ?, compat_json = ? WHERE id = ?').run(
      JSON.stringify(ev),
      JSON.stringify(compat),
      pairId,
    );
    if (String(pair.status) === 'candidate') {
      db.prepare(
        `UPDATE pairs SET status = 'auto', decided_at = ? WHERE id = ? AND status = 'candidate'`,
      ).run(nowIso(), pairId);
    }
    guard.assertHeld();
    storeAlignment(db, pairId, language, ctc.model, ctc.result, {
      precision: settings.alignPrecision,
      sentenceCount: input.length,
      anchors: ctc.stats.monotoneAnchors,
      narrationRatio: ctc.narrationRatio,
      probes: ctc.probes,
      decodedMs: ctc.decodedMs,
    });
    // The finished sync is what read along follows from here on.
    dropPartialAlignment(db, pairId);
    dropProbeCache(cacheFile);

    // An aligned automatic pair is a verified pair: each side may now lend
    // the other its language.
    recomputePairLanguages(db, pairId);
    // A copy in the library folder, so the work outlives this container.
    // Deliberately after the database write and deliberately unable to fail
    // the job: the expensive half is already safe.
    saveAlignmentFile(ctx, pairId);
    jobProgress(
      db,
      job.id,
      job.lease_token,
      1,
      `Aligned ${ctc.result.segments.length.toLocaleString()} sentences (${Math.round(ctc.result.coverage * 100)}% coverage)`,
    );
  }
}
