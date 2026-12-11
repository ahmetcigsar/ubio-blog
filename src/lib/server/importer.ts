// Letterboxd ve Goodreads dışa aktarımlarını (CSV) kayıtlara çevirir.
// Kayıtlar hemen eklenir; afiş, kapak ve yönetmen bilgisi arka planda tek tek tamamlanır.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { MediaKind } from '../../db/schema';
import { listCategories } from './categories';
import { fromInputDate } from '../format';
import { getSettings, setSetting } from './content';
import { createImageFromUrl } from './images';
import { uniqueMediaSlug } from './media';
import { bestTmdbMatch, searchSource, tmdbCreator, tmdbDetails } from './sources';
import { env, r2Ready } from './env';

const { mediaItems } = schema;

/** RFC 4180: tırnaklı alanlar, alan içinde virgül, çift tırnak ve satır sonu. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

type Draft = {
  kind: MediaKind;
  title: string;
  creator: string | null;
  year: number | null;
  rating: number | null;
  consumedAt: Date;
  note: string | null;
  externalUrl: string | null;
  isbn: string | null;
};

const num = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);
const clean = (v: string | undefined) => (v ?? '').replace(/^="?|"$/g, '').trim();
const date = (v: string | undefined) => (v ? fromInputDate(v.trim().replace(/\//g, '-').slice(0, 10)) : null);
const stripHtml = (v: string) => v.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();

function letterboxd(rows: Record<string, string>[]): Draft[] {
  return rows
    .filter((r) => r.Name)
    .map((r) => {
      const stars = num(r.Rating);
      return {
        kind: 'film',
        title: r.Name!.trim(),
        creator: null,
        year: num(r.Year),
        rating: stars ? Math.round(stars * 2) : null,
        consumedAt: date(r['Watched Date']) ?? date(r.Date) ?? new Date(),
        note: r.Review ? stripHtml(r.Review).slice(0, 1000) || null : null,
        externalUrl: /^https:\/\//.test(r['Letterboxd URI'] ?? '') ? r['Letterboxd URI']! : null,
        isbn: null,
      };
    });
}

function goodreads(rows: Record<string, string>[]): Draft[] {
  return rows
    .filter((r) => r.Title && (r['Exclusive Shelf'] ?? 'read') === 'read')
    .map((r) => {
      const stars = num(r['My Rating']);
      return {
        kind: 'book',
        title: r.Title!.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, '').trim(),
        creator: r.Author?.trim() || null,
        year: num(r['Original Publication Year']) ?? num(r['Year Published']),
        rating: stars ? Math.round(stars * 2) : null,
        consumedAt: date(r['Date Read']) ?? date(r['Date Added']) ?? new Date(),
        note: r['My Review'] ? stripHtml(r['My Review']).slice(0, 1000) || null : null,
        externalUrl: r['Book Id'] ? `https://www.goodreads.com/book/show/${clean(r['Book Id'])}` : null,
        isbn: clean(r.ISBN13) || clean(r.ISBN) || null,
      };
    });
}

export type ImportResult = { format: 'letterboxd' | 'goodreads'; added: number; duplicates: number };

export class ImportError extends Error {}

export function importCsv(text: string): ImportResult {
  const [head, ...body] = parseCsv(text);
  if (!head) throw new ImportError('Dosya boş.');
  const records = body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  const format = head.includes('Letterboxd URI') ? 'letterboxd' : head.includes('Exclusive Shelf') ? 'goodreads' : null;
  if (!format) throw new ImportError('Tanınmayan dosya. Letterboxd (diary.csv, watched.csv, ratings.csv, reviews.csv) ya da Goodreads kitaplık dışa aktarımı yükleyin.');
  const drafts = format === 'letterboxd' ? letterboxd(records) : goodreads(records);
  // Kayıtlar, kaynağı dosyanın türüne uyan ilk kategoriye eklenir (Letterboxd → TMDB, Goodreads → Open Library).
  const wanted = format === 'letterboxd' ? 'tmdb' : 'openlibrary';
  const category = listCategories().find((c) => c.source === wanted);
  if (!category) throw new ImportError(`Bu dosya için otomatik kaynağı “${wanted === 'tmdb' ? 'TMDB' : 'Open Library'}” olan bir kategori gerekli. Kategoriler sayfasından bir kategorinin kaynağını ayarlayıp yeniden deneyin.`);

  let added = 0;
  let duplicates = 0;
  const queue: QueueItem[] = [];
  db.transaction(() => {
    for (const d of drafts) {
      const kinds: MediaKind[] = d.kind === 'book' ? ['book'] : ['film', 'series'];
      // Aynı başlık aynı gün zaten kayıtlıysa atlanır (aynı dosyayı iki kez yüklemek güvenlidir).
      const day = Math.floor(d.consumedAt.getTime() / 86400_000);
      const dup = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(
          and(
            inArray(mediaItems.kind, kinds),
            sql`lower(${mediaItems.title}) = lower(${d.title})`,
            sql`cast(${mediaItems.consumedAt} / 86400 as integer) = ${day}`,
          ),
        )
        .get();
      if (dup) { duplicates++; continue; }
      const row = db
        .insert(mediaItems)
        .values({
          categoryId: category.id,
          kind: d.kind,
          source: 'manual',
          title: d.title.slice(0, 300),
          slug: uniqueMediaSlug(d.title, d.year, null),
          creator: d.creator,
          year: d.year,
          rating: d.rating,
          noteTr: d.note,
          externalUrl: d.externalUrl,
          consumedAt: d.consumedAt,
        })
        .returning({ id: mediaItems.id })
        .get();
      queue.push({ id: row.id, isbn: d.isbn });
      added++;
    }
  });
  enqueue(queue);
  return { format, added, duplicates };
}

// --- Arka planda tamamlama ---

type QueueItem = { id: number; isbn: string | null };
const QUEUE_KEY = 'importQueue';

const readQueue = (): QueueItem[] => {
  try { return JSON.parse(getSettings()[QUEUE_KEY] || '[]'); } catch { return []; }
};
const writeQueue = (q: QueueItem[]) => setSetting(QUEUE_KEY, JSON.stringify(q));

function enqueue(items: QueueItem[]) {
  if (!items.length) return;
  writeQueue([...readQueue(), ...items]);
  startEnrichment();
}

export const enrichmentPending = () => readQueue().length;

async function enrich({ id, isbn }: QueueItem) {
  const item = db.select().from(mediaItems).where(eq(mediaItems.id, id)).get();
  if (!item || item.imageId) return;
  const canStore = r2Ready || env.dev;
  if (item.kind === 'book') {
    const [hit] = await searchSource('openlibrary', [item.title, item.creator].filter(Boolean).join(' ')).catch(() => []);
    const imageUrl = hit?.imageUrl ?? (isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg` : null);
    const imageId = canStore && imageUrl ? await createImageFromUrl(imageUrl, item.title).catch(() => null) : null;
    db.update(mediaItems)
      .set({ imageId, year: item.year ?? hit?.year ?? null, ...(hit && !item.externalUrl ? { externalUrl: hit.externalUrl } : {}) })
      .where(eq(mediaItems.id, id))
      .run();
    return;
  }
  if (!env.tmdbKey) return;
  const hit = await bestTmdbMatch(item.title, item.year);
  if (!hit) return;
  const imageId = canStore && hit.imageUrl ? await createImageFromUrl(hit.imageUrl, item.title).catch(() => null) : null;
  const details = await tmdbDetails(hit.sourceId);
  db.update(mediaItems)
    .set({
      kind: hit.kind,
      source: 'tmdb',
      sourceId: hit.sourceId,
      creator: item.creator ?? (await tmdbCreator(hit.sourceId)),
      imageId,
      externalUrl: hit.externalUrl,
      ...(details
        ? {
            genres: details.genres,
            runtime: details.runtime,
            overviewTr: details.overviewTr,
            overviewEn: details.overviewEn,
            ...(!item.titleEn && details.titleEn && details.titleEn !== item.title ? { titleEn: details.titleEn } : {}),
          }
        : {}),
    })
    .where(eq(mediaItems.id, id))
    .run();
}

let running = false;
/** Kuyruğu sırayla işler; sunucu yeniden başlarsa kaldığı yerden sürer. */
export function startEnrichment() {
  if (running) return;
  running = true;
  (async () => {
    try {
      for (let q = readQueue(); q.length; q = readQueue()) {
        const next = q[0]!;
        try {
          await enrich(next);
        } catch (err) {
          console.error('[aktarım] tamamlanamadı:', next, err);
        }
        // Bu arada yeni bir dosya yüklenmiş olabilir: kuyruk yeniden okunup yalnızca işlenen çıkarılır.
        writeQueue(readQueue().filter((x) => x.id !== next.id));
        await new Promise((r) => setTimeout(r, 350));
      }
    } finally {
      running = false;
    }
  })();
}

let detailsRunning = false;
/** TMDB kayıtlarından tür, süre ve özeti henüz alınmamış olanları arka planda tamamlar (sunucu açılırken bir kez). */
export function startDetailBackfill() {
  if (detailsRunning || !env.tmdbKey) return;
  detailsRunning = true;
  (async () => {
    try {
      const rows = db.select().from(mediaItems).where(and(eq(mediaItems.source, 'tmdb'), isNull(mediaItems.genres))).all();
      for (const item of rows) {
        if (!item.sourceId) continue;
        const d = await tmdbDetails(item.sourceId);
        // Yanıt alınamadıysa sonraki açılışta yeniden denenir; alındıysa boş da olsa yazılır.
        if (d) {
          db.update(mediaItems)
            .set({
              genres: d.genres,
              runtime: d.runtime,
              overviewTr: d.overviewTr,
              overviewEn: d.overviewEn,
              ...(!item.titleEn && d.titleEn && d.titleEn !== item.title ? { titleEn: d.titleEn } : {}),
            })
            .where(eq(mediaItems.id, item.id))
            .run();
        }
        await new Promise((r) => setTimeout(r, 350));
      }
    } catch (err) {
      console.error('[kayıt] ek bilgiler tamamlanamadı:', err);
    } finally {
      detailsRunning = false;
    }
  })();
}
