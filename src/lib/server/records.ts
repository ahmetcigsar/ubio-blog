// Kayıtlar (film, dizi, kitap, müzik ve diğer kategorilerin kayıtları): kaydet, hızlı ve toplu güncelle, çöpe taşı,
// düzenleyicinin açılış durumu. Yazılarla ilgili işlemler admin.ts'te ve posts.ts'tedir.
import { pt } from '../pt';
import { eq, inArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { Locale, MediaExtra, MediaKind, MediaSource, MediaStatus } from '../../db/schema';
import { fromInputDate, toInputDate } from '../format';
import { createImageFromFile, createImageFromUrl, ImageError, imageUrl, releaseImage } from './images';
import { dropOverviews, mergeTmdbI18n, tmdbCreator, tmdbDetails } from './sources';
import { mediaPath, uniqueMediaSlug } from './media';
import { getCategory, listCategories, storesReview, type Category } from './categories';
import { audit } from './audit';
import { allLanguages, cleanI18n, defaultLocale } from '../i18n';
import { addRedirect } from './redirects';
import { pingRecordsGone } from './indexnow';
import { cleanItemSeo, type ItemSeo } from '../item-seo';
import { statusMovesDate } from '../modules';
import { trashMedia } from './media-trash';
import { file, FormError, s } from './form-helpers';
import { clearRenderCache } from './markdown';

const { mediaItems, images } = schema;

const KINDS: MediaKind[] = ['film', 'series', 'book', 'music', 'game', 'other'];
/** Elle girilen kaydın biçimi: kaynağı olan kategoride o kaynağın biçimi, diğerlerinde genel. */
const defaultKind = (c: Category): MediaKind => (c.source === 'tmdb' ? 'film' : c.source === 'openlibrary' ? 'book' : c.source === 'music' ? 'music' : c.source === 'igdb' ? 'game' : 'other');

/** Serbest "ek bilgi" satırları: boş satırlar atılır, uzunluklar sınırlanır. */
function cleanExtras(raw: string): MediaExtra[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(raw || '[]');
  } catch {
    rows = [];
  }
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const known = new Set(allLanguages().map((l) => l.code));
  const out = (Array.isArray(rows) ? rows : [])
    .map((r): MediaExtra => {
      // Diğer dillerdeki adlar: yalnızca kayıtlı diller (varsayılan dil sütunda) ve dolu adlar.
      const labels = Object.fromEntries(
        Object.entries(r?.labels && typeof r.labels === 'object' ? (r.labels as Record<string, unknown>) : {})
          .filter(([code]) => code !== defaultLocale() && known.has(code))
          .map(([code, v]) => [code, text(v, 60)])
          .filter(([, v]) => v),
      );
      return { label: text(r?.label, 60), ...(Object.keys(labels).length ? { labels } : {}), value: text(r?.value, 300) };
    })
    .filter((r) => r.label && r.value)
    .slice(0, 20);
  return out.length ? out : null;
}

/** Kategorisi değişen kaydın eski adresi yenisine yönlenir. */
function redirectMoved(before: { categoryId: number | null; slug: string | null }, categoryId: number) {
  if (!before.slug || !before.categoryId || before.categoryId === categoryId) return;
  for (const { code } of allLanguages()) addRedirect(mediaPath(code, before), mediaPath(code, { categoryId, slug: before.slug }));
}
/** Düzenleyiciden gelen diğer dillerdeki başlık ve not; kaynaktan gelen özetler (düzenleyicide yok) korunur. */
function mediaI18n(raw: string, before: MediaI18n | null | undefined): MediaI18n {
  let input: unknown = {};
  try {
    input = JSON.parse(raw || '{}');
  } catch {}
  const out: MediaI18n = cleanI18n(input, { title: 300, note: 1000 }, before);
  for (const [code, { overview }] of Object.entries(before ?? {})) if (overview && out[code]?.overview === undefined) out[code] = { ...out[code], overview };
  return out;
}
type MediaI18n = typeof mediaItems.$inferSelect.i18n;
const STATUSES: MediaStatus[] = ['done', 'current', 'planned'];
const SOURCES: MediaSource[] = ['tmdb', 'openlibrary', 'spotify', 'youtube', 'igdb', 'manual'];

export async function saveMedia(form: FormData, id: number | null) {
  const category = getCategory(Number(s(form, 'categoryId')));
  const title = s(form, 'title', 300);
  if (!category) throw new FormError(pt('Choose a collection.'));
  if (!title) throw new FormError(pt('Type a title or choose a search result.'));
  const kind = KINDS.includes(s(form, 'kind') as MediaKind) ? (s(form, 'kind') as MediaKind) : defaultKind(category);
  // Review modülü kapalı kategoride puan, durum, kişi ve yıl tutulmaz.
  const review = category.review;
  // Modül Panel → Modüller'den kapatıldıysa kategori review'lu kalır ama formda bu alanlar yoktur: kayıtlı değerler korunur.
  const paused = !review && storesReview(category.id);

  const existing = id ? db.select().from(mediaItems).where(eq(mediaItems.id, id)).get() : null;
  if (id && !existing) throw new FormError(pt('Entry not found.'));

  const source = (SOURCES.includes(s(form, 'source') as MediaSource) ? s(form, 'source') : 'manual') as MediaSource;
  const sourceId = s(form, 'sourceId', 200) || null;
  const rating = Number(s(form, 'rating'));
  const year = Number(s(form, 'year'));
  let creator = review ? s(form, 'creator', 300) || null : null;
  if (review && !creator && source === 'tmdb' && sourceId) creator = await tmdbCreator(sourceId);

  let imageId = existing?.imageId ?? null;
  let oldImage: string | null = null;
  const upload = file(form, 'image');
  const remote = s(form, 'imageUrl', 500);
  try {
    if (upload) {
      oldImage = imageId;
      imageId = await createImageFromFile(upload, title);
    } else if (remote) {
      oldImage = imageId;
      imageId = await createImageFromUrl(remote, title);
    }
  } catch (err) {
    if (err instanceof ImageError) throw new FormError(err.message);
    throw err;
  }

  const values = {
    categoryId: category.id,
    kind,
    source,
    sourceId,
    title,
    creator,
    year: review && Number.isInteger(year) && year > 0 ? year : null,
    imageId,
    externalUrl: /^https?:\/\//.test(s(form, 'externalUrl', 500)) ? s(form, 'externalUrl', 500) : null,
    rating: review && rating >= 1 && rating <= 10 ? Math.round(rating) : null,
    favorite: review && form.get('favorite') === 'on',
    note: s(form, 'note', 1000) || null,
    i18n: mediaI18n(s(form, 'i18n', 100_000), existing?.i18n),
    // Düzenleyiciden gelmezse (eski istemci) kayıtlı SEO ayarları korunur.
    seo: form.has('seo') ? cleanItemSeo(s(form, 'seo', 20_000), allLanguages().map((l) => l.code)) : existing?.seo ?? {},
    extras: cleanExtras(s(form, 'extras', 20_000)),
    consumedAt: fromInputDate(s(form, 'consumedAt')) ?? existing?.consumedAt ?? new Date(),
    status: (!review ? 'done' : STATUSES.includes(s(form, 'status') as MediaStatus) ? s(form, 'status') : (existing?.status ?? 'done')) as MediaStatus,
    times: review ? Math.min(Math.max(Math.round(Number(s(form, 'times')) || existing?.times || 1), 1), 99) : 1,
    updatedAt: new Date(),
  };
  if (paused) {
    const keep = existing && storesReview(existing.categoryId) ? existing : null;
    Object.assign(values, { creator: keep?.creator ?? null, year: keep?.year ?? null, rating: keep?.rating ?? null, favorite: keep?.favorite ?? false, status: keep?.status ?? 'done', times: keep?.times ?? 1 });
  }
  // TMDB kaydı yeni seçildiyse (ya da ek bilgileri hiç alınmadıysa) türler, süre ve özet tamamlanır.
  let details: Partial<typeof mediaItems.$inferInsert> = {};
  if (source === 'tmdb' && sourceId && (existing?.sourceId !== sourceId || !existing?.genres)) {
    const d = await tmdbDetails(sourceId);
    if (d) {
      details = { genres: d.genres, runtime: d.runtime, overview: d.overview };
      values.i18n = mergeTmdbI18n(values.i18n, d, title);
    }
  } else if (source !== 'tmdb' && existing?.source === 'tmdb') {
    details = { genres: null, runtime: null, overview: null };
    values.i18n = dropOverviews(values.i18n);
  }
  // Adres bir kez verilir; başlık sonradan düzeltilse de paylaşılmış bağlantılar bozulmaz.
  const slug = existing?.slug ?? uniqueMediaSlug(title, values.year, existing?.id ?? null);
  const savedId = existing
    ? (db.update(mediaItems).set({ ...values, ...details, slug }).where(eq(mediaItems.id, existing.id)).run(), existing.id)
    : db.insert(mediaItems).values({ ...values, ...details, slug }).returning({ id: mediaItems.id }).get().id;
  if (existing) redirectMoved(existing, category.id);
  if (oldImage) await releaseImage(oldImage);
  // Yazılardaki kayıt kartları kaydın başlığını ve kapağını gösterir.
  clearRenderCache();
  return savedId;
}

/** Listeden hızlı değişiklik: puan, favori ve durum. Durum değişince tarih de güncellenir (bkz. statusMovesDate). */
export function patchMedia(id: number, patch: { rating?: unknown; favorite?: unknown; status?: unknown }) {
  const set: { rating?: number | null; favorite?: boolean; status?: MediaStatus; consumedAt?: Date; updatedAt?: Date } = { updatedAt: new Date() };
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status as MediaStatus)) throw new FormError(pt('Invalid status.'));
    set.status = patch.status as MediaStatus;
    const before = db.select({ status: mediaItems.status }).from(mediaItems).where(eq(mediaItems.id, id)).get();
    if (before && statusMovesDate(before.status, set.status)) set.consumedAt = new Date();
  }
  if ('rating' in patch) {
    const r = Number(patch.rating);
    set.rating = patch.rating === null ? null : Number.isInteger(r) && r >= 1 && r <= 10 ? r : undefined;
    if (set.rating === undefined) throw new FormError(pt('The rating must be between 1 and 10.'));
  }
  if ('favorite' in patch) set.favorite = patch.favorite === true;
  if (Object.keys(set).length < 2) throw new FormError(pt('No changes.'));
  const row = db.update(mediaItems).set(set).where(eq(mediaItems.id, id)).returning({ id: mediaItems.id }).get();
  if (!row) throw new FormError(pt('Entry not found.'));
}

const cleanIds = (ids: unknown) => [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 2000);

/** Toplu değişiklik: seçilen kayıtların favori, durum, tarih ya da kategorisini birlikte değiştirir. */
export function bulkPatchMedia(ids: unknown, patch: { favorite?: unknown; status?: unknown; consumedAt?: unknown; categoryId?: unknown }) {
  const list = cleanIds(ids);
  if (!list.length) throw new FormError(pt('Select entries.'));
  const set: { favorite?: boolean; status?: MediaStatus; consumedAt?: Date; categoryId?: number; rating?: null; times?: number; updatedAt: Date } = { updatedAt: new Date() };
  if ('categoryId' in patch) {
    const target = getCategory(Number(patch.categoryId));
    if (!target) throw new FormError(pt('Collection not found.'));
    set.categoryId = target.id;
    // Review modülü kapalı kategoriye taşınan kayıt puanını ve durumunu bırakır.
    // (Modül kapalıyken kategorinin kendi ayarına bakılır: review'lu kategoriler arası taşımada bilgi korunur.)
    if (!storesReview(target.id)) Object.assign(set, { rating: null, favorite: false, status: 'done', times: 1 });
    for (const row of db.select({ categoryId: mediaItems.categoryId, slug: mediaItems.slug }).from(mediaItems).where(inArray(mediaItems.id, list)).all()) redirectMoved(row, target.id);
  }
  if ('favorite' in patch) set.favorite = patch.favorite === true;
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status as MediaStatus)) throw new FormError(pt('Invalid status.'));
    set.status = patch.status as MediaStatus;
  }
  if ('consumedAt' in patch) {
    const d = typeof patch.consumedAt === 'string' ? fromInputDate(patch.consumedAt.slice(0, 10)) : null;
    if (!d) throw new FormError(pt('Choose a valid date.'));
    set.consumedAt = d;
  }
  if (Object.keys(set).length < 2) throw new FormError(pt('No changes.'));
  return db.transaction(() => {
    // Tarih elle seçilmediyse, durumu gerçekten değişen kayıtların tarihi bugüne çekilir (bkz. statusMovesDate).
    const dated = set.status && !set.consumedAt
      ? db.select({ id: mediaItems.id, status: mediaItems.status }).from(mediaItems).where(inArray(mediaItems.id, list)).all().filter((r) => statusMovesDate(r.status, set.status!)).map((r) => r.id)
      : [];
    const changed = db.update(mediaItems).set(set).where(inArray(mediaItems.id, list)).returning({ id: mediaItems.id }).all().length;
    if (dated.length) db.update(mediaItems).set({ consumedAt: set.updatedAt }).where(inArray(mediaItems.id, dated)).run();
    return changed;
  });
}

/** Seçili kayıtları çöp kutusuna taşır (30 gün içinde geri alınabilir; bkz. media-trash). */
export function bulkDeleteMedia(ids: unknown) {
  const list = cleanIds(ids);
  if (!list.length) throw new FormError(pt('Select entries.'));
  const rows = trashMedia(list);
  pingRecordsGone(rows);
  audit('kayit-sil', rows.length === 1 ? rows[0]!.title : pt('{rows} {rows|entry|entries} (bulk)', { rows: rows.length }));
  return rows.map((r) => r.id);
}

export interface MediaSnapshot {
  id: number | null;
  categoryId: number;
  kind: MediaKind;
  source: MediaSource;
  sourceId: string;
  title: string;
  status: MediaStatus;
  times: number;
  creator: string;
  year: string;
  rating: number | null;
  favorite: boolean;
  note: string;
  /** Diğer dillerdeki başlık ve not: { en: { title, note } } */
  i18n: Record<Locale, { title?: string; note?: string }>;
  extras: MediaExtra[];
  consumedAt: string;
  externalUrl: string;
  image: string | null;
  slug: string | null;
  /** Sayfaya özel arama başlığı, açıklama ve noindex. */
  seo: ItemSeo;
}

/** Düzenleyicide yalnızca başlık ve not değişir; özet kaynaktan gelir. */
const editableI18n = (i18n: MediaI18n | null) =>
  Object.fromEntries(Object.entries(i18n ?? {}).map(([code, { title, note }]) => [code, { ...(title ? { title } : {}), ...(note ? { note } : {}) }]).filter(([, e]) => Object.keys(e as object).length));

/** Kayıt düzenleyicisinin açılış durumu. */
export function mediaSnapshot(id: number | null, categoryId?: number | null): MediaSnapshot | null {
  if (id === null) {
    const category = getCategory(categoryId) ?? listCategories()[0];
    if (!category) return null;
    return { id: null, categoryId: category.id, kind: defaultKind(category), source: 'manual', sourceId: '', title: '', status: 'done', times: 1, creator: '', year: '', rating: null, favorite: false, note: '', i18n: {}, extras: [], consumedAt: toInputDate(new Date()), externalUrl: '', image: null, slug: null, seo: {} };
  }
  const m = db.select().from(mediaItems).where(eq(mediaItems.id, id)).get();
  if (!m) return null;
  const img = m.imageId ? db.select().from(images).where(eq(images.id, m.imageId)).get() : null;
  return {
    id: m.id, categoryId: m.categoryId ?? listCategories()[0]?.id ?? 0, kind: m.kind, source: m.source, sourceId: m.sourceId ?? '', title: m.title, status: m.status, times: m.times, creator: m.creator ?? '', year: m.year ? String(m.year) : '',
    rating: m.rating, favorite: m.favorite, note: m.note ?? '', i18n: editableI18n(m.i18n), extras: m.extras ?? [], consumedAt: toInputDate(m.consumedAt),
    externalUrl: m.externalUrl ?? '', image: img ? imageUrl(img, 480) : null, slug: m.slug, seo: m.seo ?? {},
  };
}

/** Kaydı çöp kutusuna taşır (30 gün içinde geri alınabilir). */
export function deleteMedia(id: number) {
  const [row] = trashMedia([id]);
  if (!row) return;
  pingRecordsGone([row]);
  audit('kayit-sil', row.title);
}
