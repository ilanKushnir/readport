import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { type DB, nowIso } from '../db/index.js';
import { recomputeBookLanguage } from '../library/language.js';
import { newId, stableId } from '../util/ids.js';

/**
 * Read-only filesystem scan of configured library roots. Discovers EPUBs and
 * audiobooks (single files or one-directory-per-book track sets), upserts
 * book rows, and reports which books need (re)indexing. Never writes inside
 * a library root.
 */

export const EBOOK_EXTS = new Set(['.epub']);
export const AUDIO_EXTS = new Set(['.m4b', '.mp3', '.m4a', '.flac', '.ogg', '.opus']);
/** Detected but honestly unsupported for reading in V1. */
export const KNOWN_UNSUPPORTED_EBOOK = new Set(['.pdf', '.mobi', '.azw3', '.azw', '.cbz', '.cbr']);

const MAX_DEPTH = 8;
const MAX_FILES = 100_000;

export interface DiscoveredEbook {
  rootDir: string;
  relPath: string;
  sizeBytes: number;
  contentHash: string;
}

export interface DiscoveredAudioBook {
  rootDir: string;
  /** rel path of the directory (multi-file) or the file itself. */
  relPath: string;
  tracks: { relPath: string; sizeBytes: number; ext: string }[];
  sizeBytes: number;
  contentHash: string;
}

export interface ScanReport {
  ebooks: DiscoveredEbook[];
  audiobooks: DiscoveredAudioBook[];
  unsupported: { relPath: string; ext: string }[];
  errors: string[];
  /**
   * Places that could not be read this time, or a library folder with nothing
   * in it, which is what an unmounted share looks like. What the database
   * knows about them stands until they can be read again. '' is the folder;
   * `empty` is one with nothing in it, where a book certainly is not now.
   */
  unread: { rootDir: string; relPath: string; empty?: true }[];
}

/**
 * What each file hashed to, by path, for as long as the server runs: a file
 * whose size and modification time are what they were hashes to what it did,
 * without reading it again. The hourly rescan of an unchanged library reads
 * nothing but directories.
 */
const hashMemo = new Map<string, { size: number; mtimeMs: number; hash: string }>();

/**
 * Cheap change-detection hash: size + mtime + head/tail bytes. Not a
 * cryptographic identity of content; used to decide when to re-index.
 *
 * Read without blocking. A library on a network share answers a cold read in
 * a third of a second or more, and a synchronous read of every file's head
 * and tail held the server still for all of it: a scan of a few hundred
 * audiobooks answered nothing - not the reader, not the health check - for
 * ten minutes, long enough to be restarted as dead and scan again.
 */
async function quickHash(
  filePath: string,
  stat: fs.Stats,
  onUnread: (err: Error) => void,
): Promise<string> {
  const known = hashMemo.get(filePath);
  if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) return known.hash;
  const h = createHash('sha256');
  h.update(`${stat.size}:${Math.floor(stat.mtimeMs)}`);
  let file: fs.promises.FileHandle | null = null;
  let whole = true;
  try {
    file = await fs.promises.open(filePath, 'r');
    const head = Buffer.alloc(Math.min(65536, stat.size));
    await file.read(head, 0, head.length, 0);
    h.update(head);
    if (stat.size > 65536) {
      const tail = Buffer.alloc(65536);
      await file.read(tail, 0, tail.length, stat.size - 65536);
      h.update(tail);
    }
  } catch (err) {
    whole = false; // size and mtime only: enough to list a new book by, no more
    onUnread(err as Error);
  } finally {
    await file?.close().catch(() => {});
  }
  const hash = h.digest('hex').slice(0, 32);
  if (whole) hashMemo.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, hash });
  return hash;
}

/**
 * How many files are read at once. A share is slow to answer, not slow to
 * deliver: a handful in flight turns minutes of waiting into seconds.
 */
const READS_IN_FLIGHT = 8;

/** `fn` over every item, `limit` at a time, results in the items' order. */
async function inTurn<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>) {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Where a book is found: its kind, library folder and path within it. */
const placeKey = (kind: string, rootDir: string, relPath: string) =>
  `${kind}\u0000${rootDir}\u0000${relPath}`;

/** Natural sort so "Track 2" < "Track 10". */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

export async function scanRoots(ebookRoots: string[], audioRoots: string[]): Promise<ScanReport> {
  const report: ScanReport = {
    ebooks: [],
    audiobooks: [],
    unsupported: [],
    errors: [],
    unread: [],
  };
  let fileCount = 0;
  const cannotRead = (root: string, abs: string, err: Error) => {
    report.errors.push(`Cannot read ${abs}: ${err.message}`);
    report.unread.push({ rootDir: root, relPath: path.relative(root, abs) });
  };

  // Directories are read in turn and files listed in order; nothing here
  // blocks the server while the share takes its time to answer.
  const walk = async (
    root: string,
    dir: string,
    depth: number,
    onFile: (abs: string, rel: string, ext: string, stat: fs.Stats) => void,
  ): Promise<void> => {
    if (depth > MAX_DEPTH || fileCount > MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (err) {
      cannotRead(root, dir, err as Error);
      return;
    }
    entries.sort((a, b) => naturalCompare(a.name, b.name));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        // Follow only symlinks that resolve inside the root.
        try {
          const real = await fs.promises.realpath(abs);
          const rootReal = await fs.promises.realpath(root);
          if (real !== rootReal && !real.startsWith(rootReal + path.sep)) continue;
        } catch {
          continue;
        }
      }
      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(abs);
      } catch (err) {
        // Gone since it was listed is gone; any other answer is no answer.
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') cannotRead(root, abs, err as Error);
        continue;
      }
      if (stat.isDirectory()) {
        await walk(root, abs, depth + 1, onFile);
      } else if (stat.isFile()) {
        fileCount += 1;
        const ext = path.extname(e.name).toLowerCase();
        onFile(abs, path.relative(root, abs), ext, stat);
      }
    }
  };
  const cannotOpen = async (what: string, root: string): Promise<boolean> => {
    try {
      await fs.promises.stat(root);
      return false;
    } catch (err) {
      report.errors.push(`${what} root does not exist: ${root}`);
      const absent = (err as NodeJS.ErrnoException).code === 'ENOENT';
      report.unread.push({ rootDir: root, relPath: '', ...(absent && { empty: true }) });
      return true;
    }
  };

  for (const root of ebookRoots) {
    if (await cannotOpen('Ebook', root)) continue;
    const filesBefore = fileCount;
    const found: { abs: string; rel: string; stat: fs.Stats }[] = [];
    await walk(root, root, 0, (abs, rel, ext, stat) => {
      if (EBOOK_EXTS.has(ext)) found.push({ abs, rel, stat });
      else if (KNOWN_UNSUPPORTED_EBOOK.has(ext)) report.unsupported.push({ relPath: rel, ext });
    });
    if (fileCount === filesBefore) report.unread.push({ rootDir: root, relPath: '', empty: true });
    const hashes = await inTurn(found, READS_IN_FLIGHT, (f) =>
      quickHash(f.abs, f.stat, (err) => cannotRead(root, f.abs, err)),
    );
    found.forEach((f, i) =>
      report.ebooks.push({
        rootDir: root,
        relPath: f.rel,
        sizeBytes: f.stat.size,
        contentHash: hashes[i]!,
      }),
    );
  }

  for (const root of audioRoots) {
    if (await cannotOpen('Audiobook', root)) continue;
    const filesBefore = fileCount;
    const byDir = new Map<
      string,
      { relPath: string; sizeBytes: number; ext: string; abs: string; stat: fs.Stats }[]
    >();
    await walk(root, root, 0, (abs, rel, ext, stat) => {
      if (!AUDIO_EXTS.has(ext)) return;
      const dir = path.dirname(rel);
      const list = byDir.get(dir) ?? [];
      list.push({ relPath: rel, sizeBytes: stat.size, ext, abs, stat });
      byDir.set(dir, list);
    });
    for (const files of byDir.values()) files.sort((a, b) => naturalCompare(a.relPath, b.relPath));
    const all = [...byDir.values()].flat();
    if (fileCount === filesBefore) report.unread.push({ rootDir: root, relPath: '', empty: true });
    const hashes = new Map<string, string>();
    await inTurn(all, READS_IN_FLIGHT, async (f) =>
      hashes.set(f.abs, await quickHash(f.abs, f.stat, (err) => cannotRead(root, f.abs, err))),
    );
    for (const [dir, files] of byDir) {
      if (dir === '.') {
        // Loose files at the root: each is its own book.
        for (const f of files) {
          report.audiobooks.push({
            rootDir: root,
            relPath: f.relPath,
            tracks: [{ relPath: f.relPath, sizeBytes: f.sizeBytes, ext: f.ext }],
            sizeBytes: f.sizeBytes,
            contentHash: hashes.get(f.abs)!,
          });
        }
      } else {
        const h = createHash('sha256');
        let size = 0;
        for (const f of files) {
          h.update(hashes.get(f.abs)!);
          size += f.sizeBytes;
        }
        report.audiobooks.push({
          rootDir: root,
          relPath: dir,
          tracks: files.map((f) => ({ relPath: f.relPath, sizeBytes: f.sizeBytes, ext: f.ext })),
          sizeBytes: size,
          contentHash: h.digest('hex').slice(0, 32),
        });
      }
    }
  }
  return report;
}

export interface UpsertResult {
  /** Book ids that are new or whose content changed and need indexing. */
  needsIndex: { bookId: string; kind: 'ebook' | 'audio' }[];
  discovered: number;
  missing: number;
  /** Books in a place that could not be read, left as they were. */
  kept: number;
}

/**
 * The generation of facet extraction the current code writes.
 *
 * A book indexed under an older generation carries tags this build would have
 * read differently - or, at generation 0, none at all. Bumping this re-indexes
 * every book once, without touching `scan_state`, so the library stays
 * readable and pairable while the backfill works through it.
 */
export const FACETS_REV = 1;

/** Whether this book predates the current facet extraction. */
function facetsStale(existing: { facets_rev?: unknown }): boolean {
  return Number(existing.facets_rev ?? 0) < FACETS_REV;
}

/**
 * The generation of how an ebook's text is read (epub/sanitize.ts).
 *
 * An ebook that an older generation read as no text at all - every page
 * blank, nothing to sync the narration to - is read once more by this one.
 * Only those: a book that read fine keeps the index its syncs, notes and
 * places were made against, rather than being re-read for nothing.
 */
export const EBOOK_TEXT_REV = 2;

/** Whether this ebook came out of an older reading with no text, and may fare better now. */
function textlessStale(existing: { meta_json?: unknown }): boolean {
  try {
    const meta = JSON.parse(String(existing.meta_json ?? '{}')) as {
      totalChars?: unknown;
      textRev?: unknown;
    };
    return meta.totalChars === 0 && Number(meta.textRev ?? 0) < EBOOK_TEXT_REV;
  } catch {
    return false;
  }
}

/**
 * The generation of the rules that name an audiobook (library/audiobookNaming.ts).
 * An audiobook named by older rules - after its first file's own title - is
 * read again, and stays playable while it is.
 */
export const AUDIO_NAMING_REV = 1;

function namingStale(existing: { meta_json?: unknown }): boolean {
  try {
    const meta = JSON.parse(String(existing.meta_json ?? '{}')) as { namingRev?: unknown };
    return Number(meta.namingRev ?? 0) < AUDIO_NAMING_REV;
  } catch {
    return true;
  }
}

/**
 * The state of a book found again with the bytes it was indexed from: back in
 * service, with nothing to wait for. `scanned_at` is cleared when the bytes
 * change, so it only ever vouches for an index of these.
 */
const STATE_OF_SAME_BYTES =
  "CASE WHEN scanned_at IS NOT NULL AND scan_error IS NULL THEN 'ready' ELSE 'discovered' END";

/**
 * A book that vanished from one path and reappeared at another.
 *
 * Book ids are derived from the path, so renaming a file or reorganising a
 * folder used to mint a brand new book and mark the old one missing - and
 * every highlight, note, bookmark, shelf membership and reading position
 * hangs off the old id. Matching on the content hash of a book the scanner
 * has already marked missing reunites them, which is the difference between
 * tidying a library and losing your marks in it.
 */
function relinkMoved(
  db: DB,
  kind: 'ebook' | 'audio',
  contentHash: string,
  rootDir: string,
  relPath: string,
  stillThere: (kind: string, rootDir: string, relPath: string) => boolean,
): string | null {
  // Gone from where it was: missing since an earlier scan - or not found in
  // this one, which is a folder moved between two scans. Only the first was
  // looked for, and a book moved into a folder of its series came back as a
  // new book, its old self left behind as missing.
  const hit = (
    db
      .prepare(
        `SELECT id, root_dir, rel_path, scan_state FROM books
          WHERE kind = ? AND content_hash = ?`,
      )
      .all(kind, contentHash) as {
      id: string;
      root_dir: string;
      rel_path: string;
      scan_state: string;
    }[]
  ).find((b) => b.scan_state === 'missing' || !stillThere(kind, b.root_dir, b.rel_path));
  if (!hit) return null;
  db.prepare(
    `UPDATE books SET root_dir = ?, rel_path = ?, scan_state = ${STATE_OF_SAME_BYTES} WHERE id = ?`,
  ).run(rootDir, relPath, hit.id);
  return hit.id;
}

/**
 * Forget what we worked out about a book whose content has changed.
 *
 * A pairing says "these two files are the same work", and an alignment says
 * "this sentence is spoken at this second". Both are statements about the
 * CONTENT. Replace the file - a different edition, a re-encode, a corrected
 * EPUB - and they are not stale, they are wrong: the reader would be handed
 * timings for a book they no longer have, and switching would land them in
 * the wrong chapter with no sign that anything was amiss.
 *
 * New bytes are not yet new content: a copy that lost its date, a retagged
 * audiobook, a cover embedded by Calibre. So a book that has a fingerprint
 * keeps its pairs until it has been indexed again and its fingerprint is seen
 * to differ (jobs/handlers.ts); only one without is settled here, by its bytes.
 *
 * Deliberately NOT done when a book merely goes missing. A NAS that fails to
 * mount would otherwise destroy every pairing in the library and hours of
 * computed timings, and `relinkMoved` exists precisely so a file that comes
 * back - even under a new name - is reunited with everything it had. Deleting
 * a book for real already cascades through the foreign keys.
 *
 * The saved .rpalign files are left alone: they are matched by a fingerprint
 * of the text, so the new content simply will not match them, and the old
 * ones stay available for whatever still does.
 */
export function discardPairing(db: DB, bookId: string): number {
  const pairs = db
    .prepare('SELECT id, ebook_id, audio_id FROM pairs WHERE ebook_id = ? OR audio_id = ?')
    .all(bookId, bookId) as { id: string; ebook_id: string; audio_id: string }[];
  if (pairs.length === 0) return 0;
  // Alignments and their segments cascade from the pair.
  db.prepare('DELETE FROM pairs WHERE ebook_id = ? OR audio_id = ?').run(bookId, bookId);
  // Whatever language the pair lent either side goes with it.
  for (const p of pairs) {
    recomputeBookLanguage(db, p.ebook_id);
    recomputeBookLanguage(db, p.audio_id);
  }
  return pairs.length;
}

/** Bring the library's records in line with what a scan found: all of it, or none. */
export function applyScan(db: DB, report: ScanReport): UpsertResult {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = reconcile(db, report);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

interface ExistingBook {
  id: string;
  content_hash: string | null;
  scan_state: string;
  facets_rev: number | null;
  meta_json: string | null;
  fingerprint: string | null;
}

function reconcile(db: DB, report: ScanReport): UpsertResult {
  const needsIndex: UpsertResult['needsIndex'] = [];
  const seen = new Set<string>();
  const now = nowIso();
  // Every place a book is found in this scan: a book whose place is not
  // among them has moved, or gone.
  const here = new Set([
    ...report.ebooks.map((e) => placeKey('ebook', e.rootDir, e.relPath)),
    ...report.audiobooks.map((a) => placeKey('audio', a.rootDir, a.relPath)),
  ]);
  /** In a place that could not be read, or - an audiobook - holding a file that could not be. */
  const unread = (rootDir: string, relPath: string, places = report.unread) =>
    places.some(
      (u) =>
        u.rootDir === rootDir &&
        (u.relPath === '' ||
          u.relPath === relPath ||
          relPath.startsWith(u.relPath + path.sep) ||
          path.dirname(u.relPath) === relPath),
    );
  // Everything moved out of a folder leaves it as empty as an unmounted share.
  // Turning up elsewhere is what tells the two apart.
  const unreadable = report.unread.filter((u) => !u.empty);
  const stillThere = (kind: string, rootDir: string, relPath: string) =>
    here.has(placeKey(kind, rootDir, relPath)) || unread(rootDir, relPath, unreadable);

  const getExisting = db.prepare(
    `SELECT id, content_hash, scan_state, facets_rev, meta_json,
            CASE kind WHEN 'ebook' THEN text_fingerprint ELSE audio_timeline_fingerprint END
              AS fingerprint
       FROM books WHERE kind = ? AND root_dir = ? AND rel_path = ?`,
  );
  const idTaken = db.prepare('SELECT 1 FROM books WHERE id = ?');
  const insert = db.prepare(
    `INSERT INTO books (id, kind, root_dir, rel_path, format, title, size_bytes, content_hash, scan_state, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'discovered', ?)`,
  );
  const newBytes = db.prepare(
    `UPDATE books SET content_hash = ?, size_bytes = ?, scan_state = 'discovered', scanned_at = NULL
      WHERE id = ?`,
  );
  const foundAgain = db.prepare(
    `UPDATE books SET scan_state = ${STATE_OF_SAME_BYTES} WHERE id = ? RETURNING scan_state`,
  );

  const found = [
    ...report.ebooks.map((e) => ({
      ...e,
      kind: 'ebook' as const,
      format: 'epub',
      title: path.basename(e.relPath, '.epub'),
      tracks: null,
    })),
    ...report.audiobooks.map((a) => ({
      ...a,
      kind: 'audio' as const,
      format: a.tracks.length === 1 ? a.tracks[0]!.ext.slice(1) : 'multi',
      title: path.basename(a.relPath).replace(/\.[^.]+$/, ''),
    })),
  ];

  for (const f of found) {
    const existing = getExisting.get(f.kind, f.rootDir, f.relPath) as ExistingBook | undefined;
    if (!existing) {
      const moved = relinkMoved(db, f.kind, f.contentHash, f.rootDir, f.relPath, stillThere);
      // An id comes from the path, and a book that moved away took the id of
      // its old path with it: whatever is there now needs one of its own.
      const own = stableId(f.kind, f.rootDir, f.relPath);
      const id = moved ?? (idTaken.get(own) ? stableId(own, newId()) : own);
      if (!moved)
        insert.run(
          id,
          f.kind,
          f.rootDir,
          f.relPath,
          f.format,
          f.title,
          f.sizeBytes,
          f.contentHash,
          now,
        );
      seen.add(id);
      if (f.tracks) placeTracks(db, id, f.tracks, moved !== null);
      // A moved book is read again for what its folders say about it.
      needsIndex.push({ bookId: id, kind: f.kind });
      continue;
    }

    seen.add(existing.id);
    if (unread(f.rootDir, f.relPath)) continue;
    const changed = existing.content_hash !== f.contentHash;
    let state = existing.scan_state;
    if (changed) {
      newBytes.run(f.contentHash, f.sizeBytes, existing.id);
      state = 'discovered';
      if (!existing.fingerprint) discardPairing(db, existing.id);
    } else if (state === 'missing') {
      state = (foundAgain.get(existing.id) as { scan_state: string }).scan_state;
    }
    if (f.tracks) placeTracks(db, existing.id, f.tracks, !changed);
    // Anything but 'ready' has work left to do ('indexing' is a job that was
    // cut short, or one still going, which the queue will not double). A book
    // re-read only because this build reads better stays in service meanwhile.
    if (
      state !== 'ready' ||
      facetsStale(existing) ||
      (f.kind === 'ebook' ? textlessStale(existing) : namingStale(existing))
    )
      needsIndex.push({ bookId: existing.id, kind: f.kind });
  }

  // Mark books whose files disappeared.
  const gone = db.prepare("UPDATE books SET scan_state = 'missing' WHERE id = ?");
  let missing = 0;
  let kept = 0;
  for (const row of db
    .prepare("SELECT id, root_dir, rel_path FROM books WHERE scan_state != 'missing'")
    .all() as { id: string; root_dir: string; rel_path: string }[]) {
    if (seen.has(row.id)) continue;
    if (unread(row.root_dir, row.rel_path)) {
      kept += 1;
      continue;
    }
    gone.run(row.id);
    missing += 1;
  }

  return { needsIndex, discovered: found.length, missing, kept };
}

/**
 * Record where an audiobook's files are. With the same bytes only their names
 * can have changed, and the lengths measured from them stay: written afresh
 * they are zero until the book is indexed again, and a player opened in the
 * meantime would save the listener's place as the very beginning.
 */
function placeTracks(
  db: DB,
  bookId: string,
  tracks: DiscoveredAudioBook['tracks'],
  sameBytes: boolean,
): void {
  const known = db
    .prepare('SELECT idx, rel_path FROM audio_tracks WHERE book_id = ? ORDER BY idx')
    .all(bookId) as { idx: number; rel_path: string }[];
  if (sameBytes && known.length === tracks.length) {
    const rename = db.prepare(
      'UPDATE audio_tracks SET rel_path = ?, format = ? WHERE book_id = ? AND idx = ?',
    );
    tracks.forEach((t, i) => {
      if (known[i]!.rel_path !== t.relPath)
        rename.run(t.relPath, t.ext.slice(1), bookId, known[i]!.idx);
    });
    return;
  }
  db.prepare('DELETE FROM audio_tracks WHERE book_id = ?').run(bookId);
  const ins = db.prepare(
    'INSERT INTO audio_tracks (book_id, idx, rel_path, size_bytes, format) VALUES (?, ?, ?, ?, ?)',
  );
  tracks.forEach((t, idx) => ins.run(bookId, idx, t.relPath, t.sizeBytes, t.ext.slice(1)));
}
