// Kayıtlar (film, dizi, kitap, müzik ve diğer kategorilerin kayıtları): kaydet, hızlı ve toplu güncelle, çöpe taşı,
// düzenleyicinin açılış durumu. Yazılarla ilgili işlemler admin.ts'te ve posts.ts'tedir.
import { pt } from '../pt';
import { eq, inArray } from 'drizzle-orm';
import { contains } from '../../db/contains';
import { db, schema } from '../../db';
import type { Locale, MediaExtra, MediaKind, MediaSource, MediaStatus } from '../../db/schema';
import { fromInputDate, toInputDate } from '../format';
import { createImageFromFile, createImageFromSite, createImageFromUrl, ImageError, imageUrl, releaseImage } from './images';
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

/** Önceki bitirmelerin tarihleri: geçerli YYYY-AA-GG, yinelenmeyen, eskiden yeniye; en çok 98. */
function cleanPlays(raw: string): string[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(raw || '[]');
  } catch {
    rows = [];
  }
  const out = [...new Set((Array.isArray(rows) ? rows : []).filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fromInputDate(d) !== null))].sort().slice(-98);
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
  if (!category) throw new FormError(pt('Choose a section.'));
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
    if (!upload && !remote && form.get('removeImage') === 'on' && imageId) {
      // "Kapağı kaldır": görsel başka yerde kullanılmıyorsa kayıttan sonra silinir.
      oldImage = imageId;
      imageId = null;
    } else if (upload) {
      oldImage = imageId;
      imageId = await createImageFromFile(upload, title);
    } else if (remote) {
      oldImage = imageId;
      // Kaynaktan gelen kapak izinli adreslerden; elle yapıştırılan adres güvenli indirmeyle (iç ağa istek yok).
      imageId = form.get('imageFromSite') === 'on' ? await createImageFromSite(remote, title) : await createImageFromUrl(remote, title);
    } else if (/^[A-Za-z0-9_-]{12}$/.test(s(form, 'imageId')) && s(form, 'imageId') !== imageId) {
      // Görseller kütüphanesinden seçilen kapak: yeniden yüklenmez, aynı görsel kullanılır.
      const picked = db.select({ id: images.id }).from(images).where(eq(images.id, s(form, 'imageId'))).get();
      if (!picked) throw new FormError(pt('Image not found.'));
      oldImage = imageId;
      imageId = picked.id;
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
    // Başlama tarihi ve önceki bitirmeler: form göndermediyse (eski istemci) kayıtlı değer korunur.
    startedAt: !review ? null : form.has('startedAt') ? fromInputDate(s(form, 'startedAt')) : existing?.startedAt ?? null,
    plays: !review ? null : form.has('plays') ? cleanPlays(s(form, 'plays', 5000)) : existing?.plays ?? null,
    updatedAt: new Date(),
  };
  // Tekrar sayısı günlükteki bitirmelerden az olamaz (günlük + son bitirme).
  if (values.plays) values.times = Math.min(Math.max(values.times, values.plays.length + 1), 99);
  if (paused) {
    const keep = existing && storesReview(existing.categoryId) ? existing : null;
    Object.assign(values, { creator: keep?.creator ?? null, year: keep?.year ?? null, rating: keep?.rating ?? null, favorite: keep?.favorite ?? false, status: keep?.status ?? 'done', times: keep?.times ?? 1, startedAt: keep?.startedAt ?? null, plays: keep?.plays ?? null });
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
export function patchMedia(id: number, patch: { rating?: unknown; favorite?: unknown; status?: unknown; note?: unknown; consumedAt?: unknown }) {
  const set: { rating?: number | null; favorite?: boolean; status?: MediaStatus; consumedAt?: Date; startedAt?: Date; note?: string | null; updatedAt?: Date } = { updatedAt: new Date() };
  // Satırdan hızlı düzenleme: not ve tarih.
  if ('note' in patch) set.note = typeof patch.note === 'string' ? patch.note.trim().slice(0, 1000) || null : null;
  if ('consumedAt' in patch) {
    const d = typeof patch.consumedAt === 'string' ? fromInputDate(patch.consumedAt.slice(0, 10)) : null;
    if (!d) throw new FormError(pt('Choose a valid date.'));
    set.consumedAt = d;
  }
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status as MediaStatus)) throw new FormError(pt('Invalid status.'));
    set.status = patch.status as MediaStatus;
    const before = db.select({ status: mediaItems.status, consumedAt: mediaItems.consumedAt, startedAt: mediaItems.startedAt }).from(mediaItems).where(eq(mediaItems.id, id)).get();
    if (before && !set.consumedAt && statusMovesDate(before.status, set.status)) set.consumedAt = new Date();
    // Süren kayıt bitince başladığı gün kaybolmasın.
    if (before && before.status === 'current' && set.status === 'done' && !before.startedAt) set.startedAt = before.consumedAt;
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
export function bulkPatchMedia(ids: unknown, patch: { favorite?: unknown; status?: unknown; consumedAt?: unknown; categoryId?: unknown; rating?: unknown }) {
  const list = cleanIds(ids);
  if (!list.length) throw new FormError(pt('Select entries.'));
  const set: { favorite?: boolean; status?: MediaStatus; consumedAt?: Date; categoryId?: number; rating?: number | null; times?: number; updatedAt: Date } = { updatedAt: new Date() };
  if ('rating' in patch) {
    const r = Number(patch.rating);
    if (patch.rating !== null && !(Number.isInteger(r) && r >= 1 && r <= 10)) throw new FormError(pt('The rating must be between 1 and 10.'));
    set.rating = patch.rating === null ? null : r;
  }
  if ('categoryId' in patch) {
    const target = getCategory(Number(patch.categoryId));
    if (!target) throw new FormError(pt('Section not found.'));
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
    const before = set.status ? db.select({ id: mediaItems.id, status: mediaItems.status, consumedAt: mediaItems.consumedAt, startedAt: mediaItems.startedAt }).from(mediaItems).where(inArray(mediaItems.id, list)).all() : [];
    const dated = set.consumedAt ? [] : before.filter((r) => statusMovesDate(r.status, set.status!)).map((r) => r.id);
    const changed = db.update(mediaItems).set(set).where(inArray(mediaItems.id, list)).returning({ id: mediaItems.id }).all().length;
    if (dated.length) db.update(mediaItems).set({ consumedAt: set.updatedAt }).where(inArray(mediaItems.id, dated)).run();
    // Süren kayıtlar bitince başladıkları gün başlama tarihi olur.
    if (set.status === 'done') for (const r of before.filter((x) => x.status === 'current' && !x.startedAt)) db.update(mediaItems).set({ startedAt: r.consumedAt }).where(eq(mediaItems.id, r.id)).run();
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
  /** Başlama tarihi (YYYY-AA-GG) ya da boş. */
  startedAt: string;
  /** Önceki bitirmelerin tarihleri. */
  plays: string[];
  /** Kaynaktan gelen türler (varsayılan dilde), süre ve özet: düzenleyicide yalnızca gösterilir. */
  details: { genres: string[]; runtime: number | null; overview: string };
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
    return { id: null, categoryId: category.id, kind: defaultKind(category), source: 'manual', sourceId: '', title: '', status: 'done', times: 1, creator: '', year: '', rating: null, favorite: false, note: '', i18n: {}, extras: [], consumedAt: toInputDate(new Date()), startedAt: '', plays: [], details: { genres: [], runtime: null, overview: '' }, externalUrl: '', image: null, slug: null, seo: {} };
  }
  const m = db.select().from(mediaItems).where(eq(mediaItems.id, id)).get();
  if (!m) return null;
  const img = m.imageId ? db.select().from(images).where(eq(images.id, m.imageId)).get() : null;
  return {
    id: m.id, categoryId: m.categoryId ?? listCategories()[0]?.id ?? 0, kind: m.kind, source: m.source, sourceId: m.sourceId ?? '', title: m.title, status: m.status, times: m.times, creator: m.creator ?? '', year: m.year ? String(m.year) : '',
    rating: m.rating, favorite: m.favorite, note: m.note ?? '', i18n: editableI18n(m.i18n), extras: m.extras ?? [], consumedAt: toInputDate(m.consumedAt),
    startedAt: m.startedAt ? toInputDate(m.startedAt) : '', plays: m.plays ?? [],
    details: { genres: m.genres?.[defaultLocale()] ?? Object.values(m.genres ?? {})[0] ?? [], runtime: m.runtime, overview: m.i18n?.[defaultLocale()]?.overview ?? m.overview ?? '' },
    externalUrl: m.externalUrl ?? '', image: img ? imageUrl(img, 480) : null, slug: m.slug, seo: m.seo ?? {},
  };
}

/** Başlığı verilen metni içeren ya da ona eşit kayıtlar (en çok 5): elle eklenen kaydın yinelenme uyarısı. */
export function similarEntries(title: string, except: number | null) {
  const t = title.trim().slice(0, 120);
  if (t.length < 3) return [];
  return db
    .select({ id: mediaItems.id, title: mediaItems.title, year: mediaItems.year, categoryId: mediaItems.categoryId })
    .from(mediaItems)
    .where(contains(mediaItems.title, t))
    .limit(6)
    .all()
    .filter((r) => r.id !== except)
    .slice(0, 5)
    .map((r) => ({ ...r, category: getCategory(r.categoryId)?.title ?? '' }));
}

/** Seçili kayıtlar CSV olarak (Kayıtlar'daki toplu işlem): başlık satırı İngilizce alan adlarıdır, tablolama
 *  programlarında Türkçe harfler bozulmasın diye başta BOM vardır. Sorgu parçalıdır (Durable Object sınırı). */
export function entriesCsv(ids: number[]) {
  const rows: (typeof mediaItems.$inferSelect)[] = [];
  for (let i = 0; i < ids.length; i += 90) rows.push(...db.select().from(mediaItems).where(inArray(mediaItems.id, ids.slice(i, i + 90))).all());
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const cell = (v: unknown) => {
    const t = v === null || v === undefined ? '' : String(v);
    // Tablolama programı formül sanmasın.
    const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ['title', 'section', 'creator', 'year', 'status', 'rating', 'favorite', 'started', 'finished', 'times', 'note', 'link'];
  const lines = rows.map((r) => [r.title, getCategory(r.categoryId)?.title ?? '', r.creator, r.year, r.status, r.rating, r.favorite ? 1 : 0, r.startedAt ? toInputDate(r.startedAt) : '', toInputDate(r.consumedAt), r.times, r.note, r.externalUrl].map(cell).join(','));
  return `\uFEFF${[head.join(','), ...lines].join('\r\n')}\r\n`;
}

/** Kaydı çöp kutusuna taşır (30 gün içinde geri alınabilir). */
export function deleteMedia(id: number) {
  const [row] = trashMedia([id]);
  if (!row) return;
  pingRecordsGone([row]);
  audit('kayit-sil', row.title);
}
