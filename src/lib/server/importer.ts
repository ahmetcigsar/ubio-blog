// Letterboxd ve Goodreads dışa aktarımlarını (CSV) kayıtlara çevirir.
// Kayıtlar hemen eklenir; afiş, kapak ve yönetmen bilgisi arka planda tek tek tamamlanır.
import { pt } from '../pt';
import { UserError } from './http';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { MediaKind, MediaStatus } from '../../db/schema';
import { listCategories, storesReview } from './categories';
import { fromInputDate } from '../format';
import { getSettings, setSetting } from './content';
import { createImageFromUrl } from './images';
import { uniqueMediaSlug } from './media';
import { bestTmdbMatch, mergeTmdbI18n, searchSource, tmdbCreator, tmdbDetails } from './sources';
import { env } from './env';
import { storageConfig } from './providers';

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

export type Draft = {
  kind: MediaKind;
  title: string;
  creator: string | null;
  year: number | null;
  rating: number | null;
  consumedAt: Date;
  note: string | null;
  externalUrl: string | null;
  isbn: string | null;
  status: MediaStatus;
  /** Kaç kez izlendi / okundu. */
  times: number;
};

const num = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);
const clean = (v: string | undefined) => (v ?? '').replace(/^="?|"$/g, '').trim();
const date = (v: string | undefined) => (v ? fromInputDate(v.trim().replace(/\//g, '-').slice(0, 10)) : null);
const stripHtml = (v: string) => v.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
const dayOf = (d: Date) => Math.floor(d.getTime() / 86400_000);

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
        status: 'done',
        times: 1,
      };
    });
}

/** Goodreads rafları kayıt durumlarına karşılık gelir; özel raflar (örn. yarım bırakılanlar) alınmaz. */
const SHELVES: Record<string, MediaStatus> = { read: 'done', 'currently-reading': 'current', 'to-read': 'planned' };

function goodreads(rows: Record<string, string>[]): Draft[] {
  return rows
    .filter((r) => r.Title && SHELVES[r['Exclusive Shelf'] || 'read'])
    .map((r) => {
      const status = SHELVES[r['Exclusive Shelf'] || 'read']!;
      const stars = num(r['My Rating']);
      return {
        kind: 'book',
        title: r.Title!.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, '').trim(),
        creator: r.Author?.trim() || null,
        year: num(r['Original Publication Year']) ?? num(r['Year Published']),
        rating: stars ? Math.round(stars * 2) : null,
        // Okunanlarda okuma tarihi; okunmakta olan ve okunacaklarda rafa eklendiği gün.
        consumedAt: (status === 'done' ? date(r['Date Read']) : null) ?? date(r['Date Added']) ?? new Date(),
        note: r['My Review'] ? stripHtml(r['My Review']).slice(0, 1000) || null : null,
        externalUrl: r['Book Id'] ? `https://www.goodreads.com/book/show/${clean(r['Book Id'])}` : null,
        isbn: clean(r.ISBN13) || clean(r.ISBN) || null,
        status,
        times: status === 'done' ? Math.min(Math.max(num(r['Read Count']) ?? 1, 1), 99) : 1,
      };
    });
}

/** Aynı eserin dosyadaki satırlarını (Letterboxd günlüğündeki tekrar izlemeler) tek kayda indirir:
 *  kaç kez = farklı günlerin sayısı, tarih = en yenisi; puan ve not en yeni satırdan alınır. */
export function mergeDrafts(drafts: Draft[]): Draft[] {
  const groups = new Map<string, Draft[]>();
  for (const d of drafts) {
    const key = `${d.kind}|${d.title.toLocaleLowerCase('tr')}|${d.year ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.values()].map((rows) => {
    if (rows.length === 1) return rows[0]!;
    const sorted = [...rows].sort((a, b) => b.consumedAt.getTime() - a.consumedAt.getTime());
    const latest = sorted[0]!;
    const days = new Set(rows.map((r) => dayOf(r.consumedAt))).size;
    return {
      ...latest,
      rating: sorted.find((r) => r.rating)?.rating ?? null,
      note: sorted.find((r) => r.note)?.note ?? null,
      creator: sorted.find((r) => r.creator)?.creator ?? null,
      externalUrl: latest.externalUrl ?? sorted.find((r) => r.externalUrl)?.externalUrl ?? null,
      times: Math.min(Math.max(days, ...rows.map((r) => r.times)), 99),
    };
  });
}

const RANK: Record<MediaStatus, number> = { planned: 0, current: 1, done: 2 };

/** Var olan kayda dosyadan gelenleri işler. Yeniden yüklemek güvenlidir: kaç kez en büyüğüyle, tarih en yenisiyle
 *  birleşir; puan ve not yalnızca boşsa doldurulur. Değişecek bir şey yoksa null döner. */
export function mergeIntoExisting(
  existing: { status: MediaStatus; times: number; consumedAt: Date; rating: number | null; note: string | null },
  d: Draft,
) {
  const set: { status?: MediaStatus; times?: number; consumedAt?: Date; rating?: number; note?: string } = {};
  if (RANK[d.status] > RANK[existing.status]) {
    // Listedeki kitap okunmuş: durum ve tarih dosyadakine geçer.
    set.status = d.status;
    set.consumedAt = d.consumedAt;
  } else if (d.status === existing.status && dayOf(d.consumedAt) > dayOf(existing.consumedAt)) set.consumedAt = d.consumedAt;
  if (d.status === 'done' && d.times > existing.times) set.times = d.times;
  if (!existing.rating && d.rating) set.rating = d.rating;
  if (!existing.note && d.note) set.note = d.note;
  return Object.keys(set).length ? set : null;
}

export type ImportResult = { format: 'letterboxd' | 'goodreads'; added: number; updated: number; duplicates: number };

export class ImportError extends UserError {}

export function importCsv(text: string): ImportResult {
  const [head, ...body] = parseCsv(text);
  if (!head) throw new ImportError(pt('The file is empty.'));
  const records = body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  const format = head.includes('Letterboxd URI') ? 'letterboxd' : head.includes('Exclusive Shelf') ? 'goodreads' : null;
  if (!format) throw new ImportError(pt('Unrecognised file. Upload a Letterboxd (diary.csv, watched.csv, ratings.csv, reviews.csv) or Goodreads library export.'));
  // Kayıtlar, kaynağı dosyanın türüne uyan ilk kategoriye eklenir (Letterboxd → TMDB, Goodreads → Open Library).
  const wanted = format === 'letterboxd' ? 'tmdb' : 'openlibrary';
  const category = listCategories().find((c) => c.source === wanted);
  if (!category) throw new ImportError(pt('This file needs a category whose automatic source is “{v1}”. Set the source of a category on the Categories page and try again.', { v1: wanted === 'tmdb' ? 'TMDB' : 'Open Library' }));
  // Review'suz kategoride durum ve kaç kez tutulmaz: yalnızca bitenler, birer kez eklenir.
  const review = storesReview(category.id);
  const drafts = mergeDrafts(format === 'letterboxd' ? letterboxd(records) : goodreads(records))
    .filter((d) => review || d.status === 'done')
    .map((d) => (review ? d : { ...d, times: 1 }));

  let added = 0;
  let updated = 0;
  let duplicates = 0;
  const queue: QueueItem[] = [];
  db.transaction(() => {
    for (const d of drafts) {
      const kinds: MediaKind[] = d.kind === 'book' ? ['book'] : ['film', 'series'];
      // Aynı eser zaten kayıtlıysa (aynı başlık; iki tarafta da yıl varsa aynı yıl) yeni kayıt açılmaz, var olan güncellenir.
      const existing = db
        .select()
        .from(mediaItems)
        .where(
          and(
            inArray(mediaItems.kind, kinds),
            sql`lower(${mediaItems.title}) = lower(${d.title})`,
            d.year ? or(isNull(mediaItems.year), eq(mediaItems.year, d.year)) : undefined,
          ),
        )
        .orderBy(desc(mediaItems.consumedAt))
        .get();
      if (existing) {
        const set = review && storesReview(existing.categoryId) ? mergeIntoExisting(existing, d) : null;
        if (set) {
          db.update(mediaItems).set({ ...set, updatedAt: new Date() }).where(eq(mediaItems.id, existing.id)).run();
          updated++;
        } else duplicates++;
        continue;
      }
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
          note: d.note,
          externalUrl: d.externalUrl,
          consumedAt: d.consumedAt,
          status: d.status,
          times: d.times,
        })
        .returning({ id: mediaItems.id })
        .get();
      queue.push({ id: row.id, isbn: d.isbn });
      added++;
    }
  });
  enqueue(queue);
  return { format, added, updated, duplicates };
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
  void startEnrichment();
}

export const enrichmentPending = () => readQueue().length;

async function enrich({ id, isbn }: QueueItem) {
  const item = db.select().from(mediaItems).where(eq(mediaItems.id, id)).get();
  if (!item || item.imageId) return;
  const canStore = storageConfig().ready;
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
            overview: details.overview,
            i18n: mergeTmdbI18n(item.i18n, details, item.title),
          }
        : {}),
    })
    .where(eq(mediaItems.id, id))
    .run();
}

let running = false;
/** Kuyruğu sırayla işler; yarıda kesilirse sonraki turda kaldığı yerden sürer. */
export async function startEnrichment() {
  if (running) return;
  running = true;
  await (async () => {
    try {
      for (let q = readQueue(); q.length; q = readQueue()) {
        const next = q[0]!;
        try {
          await enrich(next);
        } catch (err) {
          console.error('[import] could not be completed:', next, err);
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
/** TMDB kayıtlarından tür, süre ve özeti henüz alınmamış olanları arka planda tamamlar (günde bir). */
export async function startDetailBackfill() {
  if (detailsRunning || !env.tmdbKey) return;
  detailsRunning = true;
  await (async () => {
    try {
      const rows = db.select().from(mediaItems).where(and(eq(mediaItems.source, 'tmdb'), isNull(mediaItems.genres))).all();
      for (const item of rows) {
        if (!item.sourceId) continue;
        const d = await tmdbDetails(item.sourceId);
        // Yanıt alınamadıysa sonraki turda yeniden denenir; alındıysa boş da olsa yazılır.
        if (d) {
          db.update(mediaItems)
            .set({
              genres: d.genres,
              runtime: d.runtime,
              overview: d.overview,
              i18n: mergeTmdbI18n(item.i18n, d, item.title),
            })
            .where(eq(mediaItems.id, item.id))
            .run();
        }
        await new Promise((r) => setTimeout(r, 350));
      }
    } catch (err) {
      console.error('[entry] extra details could not be fetched:', err);
    } finally {
      detailsRunning = false;
    }
  })();
}
