// Yönetim panelinin yazma işlemleri.
import { randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, isNull, ne, notInArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { Locale, MediaExtra, MediaKind, MediaSource, MediaStatus } from '../../db/schema';
import { mediaTitle, slugify, fromInputDate, toInputDate } from '../format';
import { createImageFromFile, createImageFromUrl, ImageError, imageUrl, releaseImage, releaseImages } from './images';
import { dropOverviews, mergeTmdbI18n, tmdbCreator, tmdbDetails } from './sources';
import { mediaPath, uniqueMediaSlug } from './media';
import { categoryTitle, getCategory, listCategories, storesReview, type Category } from './categories';
import { audit } from './audit';
import { getPage, getSettings, setSetting } from './content';
import { allLanguages, BUILTIN_LOCALES, cleanI18n, DEFAULT_LOCALE, path, settingKey } from '../i18n';
import { defaultPrivacy, draftFingerprint } from './privacy';
import { addRedirect, dropRedirectsTo } from './redirects';
import { pingIndexNow, pingRecordsGone } from './indexnow';
import { cleanItemSeo, type ItemSeo } from '../item-seo';
import { recordSeoChange } from './seo-impact';
import { statusMovesDate } from '../modules';
import { ANNOUNCE_GRACE_MS, digestSlotFor, newsletterMode, pendingDigest } from './newsletter';
import { announceDefault } from './modules';
import { clearRenderCache } from './markdown';

const { posts, postTranslations, postRevisions, postAutosaves, mediaItems, pages, links, images } = schema;
const s = (form: FormData, key: string, max = 100_000) => {
  const v = form.get(key);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
};
const file = (form: FormData, key: string) => {
  const v = form.get(key);
  return v instanceof File && v.size > 0 ? v : null;
};

export class FormError extends Error {}
/** Canonical adres: tam adres (https://…) ya da sitedeki bir yol; başka bir şeyse kaydedilmez. */
function cleanCanonical(v: string) {
  if (!v) return null;
  if (v.startsWith('/')) return v.split(/[?#]/)[0]!.replace(/(.)\/+$/, '$1');
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    return u.toString();
  } catch {
    throw new FormError('Canonical adres geçerli değil: https:// ile başlayan tam bir adres ya da / ile başlayan bir yol yazın.');
  }
}
/** Yazı, düzenleyicinin açtığı hâlinden sonra başka bir sekmede ya da cihazda kaydedilmiş. */
export class ConflictError extends FormError {}

function uniqueSlug(locale: Locale, wanted: string, postId: number) {
  const base = wanted || 'yazi';
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const clash = db
      .select({ id: postTranslations.postId })
      .from(postTranslations)
      .where(and(eq(postTranslations.locale, locale), eq(postTranslations.slug, slug), ne(postTranslations.postId, postId)))
      .get();
    if (!clash) return slug;
  }
}

/** Arka planda yüklenen görselin düzenleyicideki yer tutucusu (bkz. MarkdownPane). Yükleme sürerken kayıt
 *  gelirse metne yazılmaz: sekme kapanırsa sitede ya da taslakta kırık bir görsel kalmasın. */
export const UPLOAD_PLACEHOLDER = /!\[[^\]\n]*\]\(yukleniyor-[a-z0-9]+\)[ \t]*\n{0,2}/g;
export const stripUploads = (body: string) => body.replace(UPLOAD_PLACEHOLDER, '');

/** Yazıyı kaydeder; `id` yoksa yenisini oluşturur. Kaydedilen yazının kimliğini döndürür.
 *  Taslak başlıksız da kaydedilir (önce metin, sonra başlık yazılabilsin); yayımlamak için metni olan her dilde başlık gerekir. */
export async function savePost(form: FormData, id: number | null) {
  // Düzenleyici bütün dillerin alanlarını gönderir; formda hiç alanı olmayan dile (ör. düzenleyici açıkken eklenmiş) dokunulmaz.
  const locales = allLanguages().map((l) => l.code).filter((l) => form.has(`title_${l}`));
  // Bir dil, başlığı, metni ya da özeti varsa yazıda kalır; üçü de boşsa o dildeki metin silinir.
  const has = (l: Locale) => Boolean(s(form, `title_${l}`) || stripUploads(s(form, `body_${l}`)).trim() || s(form, `excerpt_${l}`));
  const kept = locales.filter(has);
  const filled = kept.filter((l) => s(form, `title_${l}`));
  if (!kept.length) throw new FormError('Kaydetmek için başlık ya da metin yazın.');
  if (s(form, 'status') === 'published') {
    const untitled = kept.find((l) => !s(form, `title_${l}`));
    if (untitled) throw new FormError(`Yayımlamak için ${allLanguages().find((x) => x.code === untitled)?.name ?? untitled} metne başlık yazın.`);
  }

  const existing = id ? db.select().from(posts).where(eq(posts.id, id)).get() : null;
  if (id && !existing) throw new FormError('Yazı bulunamadı.');
  if (existing?.deletedAt) throw new FormError('Yazı çöp kutusunda. Düzenlemek için önce geri alın.');
  // Düzenleyici, elindeki sürümün kayıt zamanını gönderir; arada başka bir kayıt olduysa üzerine yazılmaz.
  const base = s(form, 'base', 40);
  if (existing && base && existing.updatedAt.toISOString() !== base) {
    throw new ConflictError('Bu yazı başka bir sekmede ya da cihazda değiştirilmiş.');
  }

  const status = s(form, 'status') === 'published' ? 'published' : 'draft';
  // Tarih alanı boşsa: taslakta tarih silinir; ilk yayımlamada şu an yazılır (eski, ileri bir tarih
  // yazıyı habersizce zamanlamasın); zaten yayındaki yazıda eski tarih korunur.
  const publishedAt =
    fromInputDate(s(form, 'publishedAt')) ?? (status === 'published' ? ((existing?.status === 'published' ? existing.publishedAt : null) ?? new Date()) : null);

  let coverImageId = existing?.coverImageId ?? null;
  // Paylaşım görseli kütüphaneden seçilir (yalnızca var olan bir görsel); alan gelmezse korunur.
  let socialImageId = existing?.socialImageId ?? null;
  if (form.has('socialImageId')) {
    const wanted = s(form, 'socialImageId', 64) || null;
    socialImageId = wanted && db.select({ id: images.id }).from(images).where(eq(images.id, wanted)).get() ? wanted : null;
  }
  const upload = file(form, 'cover');
  const removeCover = form.get('removeCover') === 'on';
  let oldCover: string | null = null;
  if (upload) {
    oldCover = coverImageId;
    coverImageId = await createImageFromFile(upload, s(form, 'coverAlt', 200) || undefined);
  } else if (removeCover) {
    oldCover = coverImageId;
    coverImageId = null;
  } else if (form.has('coverId')) {
    // Düzenleyici kapağı önceden yükler ve yalnızca görselin kimliğini gönderir.
    const wanted = s(form, 'coverId', 64) || null;
    if (wanted && !db.select({ id: images.id }).from(images).where(eq(images.id, wanted)).get()) throw new FormError('Kapak görseli bulunamadı.');
    if (wanted !== coverImageId) {
      oldCover = coverImageId;
      coverImageId = wanted;
    }
    if (coverImageId && form.has('coverAlt')) db.update(images).set({ alt: s(form, 'coverAlt', 200) || null }).where(eq(images.id, coverImageId)).run();
  }

  const values = { status, publishedAt, coverImageId, commentsOpen: form.get('commentsOpen') === 'on', featured: form.get('featured') === 'on', announce: form.get('announce') === 'on', seoNoindex: form.get('seoNoindex') === 'on', socialImageId, updatedAt: new Date() } as const;
  const postId = existing
    ? (db.update(posts).set(values).where(eq(posts.id, existing.id)).run(), existing.id)
    : db.insert(posts).values({ ...values, contentUpdatedAt: new Date() }).returning({ id: posts.id }).get().id;
  const firstPublish = status === 'published' && existing?.status !== 'published';
  // Metin (başlık ya da gövde) değişti mi: sitedeki "Güncellendi" tarihi yalnızca buna bakar.
  let contentChanged = firstPublish;

  for (const locale of locales) {
    const title = s(form, `title_${locale}`, 200);
    const before = db.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
    if (!kept.includes(locale)) {
      if (before) contentChanged = true;
      if (before) dropRedirectsTo(path(locale, 'posts', before.slug));
      db.delete(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).run();
      continue;
    }
    const row = {
      title,
      // Başlıksız taslağın geçici adresi; başlık yazılınca ondan üretilir.
      slug: uniqueSlug(locale, slugify(s(form, `slug_${locale}`, 120) || title) || `taslak-${postId}`, postId),
      excerpt: s(form, `excerpt_${locale}`, 400) || null,
      seoTitle: s(form, `seoTitle_${locale}`, 120) || null,
      seoDescription: s(form, `seoDescription_${locale}`, 300) || null,
      focusKeyword: s(form, `focusKeyword_${locale}`, 200) || null,
      canonicalUrl: cleanCanonical(s(form, `canonicalUrl_${locale}`, 500)),
      socialTitle: s(form, `socialTitle_${locale}`, 120) || null,
      socialDescription: s(form, `socialDescription_${locale}`, 300) || null,
      body: stripUploads(s(form, `body_${locale}`)).trim(),
      tags: [...new Set(s(form, `tags_${locale}`, 300).split(',').map((x) => x.trim().toLocaleLowerCase(locale)).filter(Boolean))].slice(0, 8),
      series: form.has(`series_${locale}`) ? s(form, `series_${locale}`, 80) || null : (before?.series ?? null),
      newsletterNote: form.has(`newsletterNote_${locale}`) ? s(form, `newsletterNote_${locale}`, 500) || null : (before?.newsletterNote ?? null),
    };
    const textChanged = !before || before.title !== row.title || before.body !== row.body;
    if (textChanged) contentChanged = true;
    // Bu dildeki metnin tarihi: varsayılan dildeki metin bir çeviriden sonra değişince o çeviri "eski" sayılır.
    const contentUpdatedAt = textChanged ? new Date() : (before?.contentUpdatedAt ?? null);
    if (before && (before.title !== row.title || before.body !== row.body || metaKey(before) !== metaKey(row))) keepRevision(before, { force: firstPublish });
    db.insert(postTranslations)
      .values({ postId, locale, ...row, contentUpdatedAt })
      .onConflictDoUpdate({ target: [postTranslations.postId, postTranslations.locale], set: { ...row, contentUpdatedAt } })
      .run();
    // Yayımlanan metin de sürüm olarak işaretlenir: geçmişte "yayımlanan hâl" görülebilsin.
    if (firstPublish) keepRevision({ postId, locale, ...row } as typeof postTranslations.$inferSelect, { force: true, published: true });
    // Yayındaki yazının aramada görünen başlığı ya da açıklaması değiştiyse etkisini ölçmek için kaydedilir.
    if (before && existing?.status === 'published') {
      const where = path(locale, 'posts', row.slug);
      recordSeoChange({ postId, locale, path: where, field: 'seoTitle', before: before.seoTitle || before.title, after: row.seoTitle || row.title });
      recordSeoChange({ postId, locale, path: where, field: 'seoDescription', before: before.seoDescription || before.excerpt, after: row.seoDescription || row.excerpt });
    }
    // Yayımlanmış bir yazının adresi değiştiyse eski adres yenisine yönlendirilir.
    if (before && before.slug !== row.slug && existing?.status === 'published') {
      addRedirect(path(locale, 'posts', before.slug), path(locale, 'posts', row.slug));
    }
  }
  if (contentChanged) db.update(posts).set({ contentUpdatedAt: new Date() }).where(eq(posts.id, postId)).run();
  // Başka yazılardaki bağlantı kartları bu yazının başlığını gösterir.
  if (contentChanged) clearRenderCache();
  // Kaydedilen değişiklikler artık yayında ya da taslakta: bekleyen otomatik kayıt gereksiz.
  db.delete(postAutosaves).where(eq(postAutosaves.postId, postId)).run();
  if (oldCover) await releaseImage(oldCover);
  if (firstPublish) {
    audit('yazi-yayimla', filled.map((l) => s(form, `title_${l}`, 200)).find(Boolean) ?? '');
    // Abonelere duyuru hemen değil, bekleme süresinden sonraki turda gider (bkz. newsletter.ts ANNOUNCE_GRACE_MS).
  }
  return postId;
}

const REVISION_GAP_MS = 10 * 60_000;
const REVISION_KEEP = 30;

/** Değişmeden önceki metni sürüm olarak saklar. Taslak otomatik kaydı her birkaç saniyede bir çalıştığı için
 *  aynı yazıya en fazla on dakikada bir sürüm yazılır; yayımlama anında ise her zaman. */
type TranslationRow = typeof postTranslations.$inferSelect;
/** Sürümde metnin yanında saklanan alanlar. */
const metaOf = (r: Pick<TranslationRow, 'excerpt' | 'tags' | 'series' | 'seoTitle' | 'seoDescription' | 'focusKeyword'>) => ({
  excerpt: r.excerpt ?? null, tags: r.tags, series: r.series ?? null, seoTitle: r.seoTitle ?? null, seoDescription: r.seoDescription ?? null, focusKeyword: r.focusKeyword ?? null,
});
const metaKey = (r: Parameters<typeof metaOf>[0]) => JSON.stringify(metaOf(r));

function keepRevision(before: TranslationRow, opts: { force: boolean; published?: boolean }) {
  if (!before.body.trim()) return;
  const where = and(eq(postRevisions.postId, before.postId), eq(postRevisions.locale, before.locale));
  const last = db.select().from(postRevisions).where(where).orderBy(desc(postRevisions.createdAt), desc(postRevisions.id)).get();
  if (last && last.title === before.title && last.body === before.body && JSON.stringify(last.meta ?? null) === metaKey(before)) {
    if (opts.published && !last.published) db.update(postRevisions).set({ published: true }).where(eq(postRevisions.id, last.id)).run();
    return;
  }
  if (!opts.force && last && Date.now() - last.createdAt.getTime() < REVISION_GAP_MS) return;
  db.insert(postRevisions).values({ postId: before.postId, locale: before.locale, title: before.title, body: before.body, meta: metaOf(before), published: Boolean(opts.published) }).run();
  const keep = db.select({ id: postRevisions.id }).from(postRevisions).where(where).orderBy(desc(postRevisions.createdAt), desc(postRevisions.id)).limit(REVISION_KEEP).all().map((r) => r.id);
  if (keep.length === REVISION_KEEP) db.delete(postRevisions).where(and(where, notInArray(postRevisions.id, keep))).run();
}

/** Eski bir sürüm geri yüklenmeden önce sunucudaki o anki metni, aralık beklemeden sürüm olarak saklar.
 *  Böylece son sürümden sonra yazılanlar geri yüklemeyle kaybolmaz. */
export function snapshotRevision(postId: number, locale: Locale) {
  const row = db.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
  if (row) keepRevision(row, { force: true });
}

/** Sürüm listesi (metinsiz) ve tek bir sürümün tamamı. */
export function listRevisions(postId: number) {
  return db
    .select()
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
    .all()
    .map((r) => ({ id: r.id, locale: r.locale, title: r.title, words: r.body.trim().split(/\s+/).filter(Boolean).length, published: r.published, createdAt: r.createdAt.toISOString() }));
}
export const getRevision = (id: number) => db.select().from(postRevisions).where(eq(postRevisions.id, id)).get() ?? null;

/** Taslağı oturum açmadan okutan gizli bağlantıyı açar (yeni belirteç) ya da kapatır. */
export function setPreviewLink(id: number, on: boolean) {
  const previewToken = on ? randomBytes(18).toString('base64url') : null;
  const hit = db.update(posts).set({ previewToken }).where(eq(posts.id, id)).returning({ id: posts.id }).get();
  if (!hit) throw new FormError('Yazı bulunamadı.');
  return previewToken;
}

/** Listeden hızlı fikir kaydı: yalnızca başlığı olan bir taslak (varsayılan dilde) oluşturur. */
export function createIdea(raw: unknown) {
  const title = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (!title) throw new FormError('Fikir için bir başlık yazın.');
  const id = db.insert(posts).values({ status: 'draft', commentsOpen: getSettings().commentsDefault !== 'off', announce: announceDefault() }).returning({ id: posts.id }).get().id;
  db.insert(postTranslations).values({ postId: id, locale: DEFAULT_LOCALE, title, slug: uniqueSlug(DEFAULT_LOCALE, slugify(title) || `taslak-${id}`, id), body: '', contentUpdatedAt: new Date() }).run();
  return id;
}

/** Yazının taslak bir kopyasını oluşturur. Kapak kopyalanmaz: görsel tek yazıya aittir, biri silinince öbürü kapaksız kalırdı. */
export function duplicatePost(id: number) {
  const src = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!src) throw new FormError('Yazı bulunamadı.');
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all();
  const copyId = db.insert(posts).values({ status: 'draft', commentsOpen: src.commentsOpen, featured: false, announce: announceDefault() }).returning({ id: posts.id }).get().id;
  for (const t of trs) {
    // Kopya eki: varsayılan dilde "kopya", diğer dillerde "copy"; başlık düzenleyicide düzeltilir.
    const title = `${t.title} (${t.locale === DEFAULT_LOCALE ? 'kopya' : 'copy'})`.slice(0, 200);
    db.insert(postTranslations)
      .values({ postId: copyId, locale: t.locale, title, slug: uniqueSlug(t.locale, slugify(title), copyId), excerpt: t.excerpt, seoTitle: null, seoDescription: t.seoDescription, focusKeyword: t.focusKeyword, body: t.body, tags: t.tags, series: t.series, contentUpdatedAt: t.contentUpdatedAt })
      .run();
  }
  return copyId;
}

/** Yazılarda kullanılan odak anahtar kelimeler: aynı kelimeyi hedefleyen iki yazı birbiriyle yarışır. */
export function focusKeywordPool(): { postId: number; locale: Locale; keyword: string; title: string }[] {
  return db
    .select({ postId: postTranslations.postId, locale: postTranslations.locale, keyword: postTranslations.focusKeyword, title: postTranslations.title })
    .from(postTranslations)
    .innerJoin(posts, and(eq(posts.id, postTranslations.postId), isNull(posts.deletedAt)))
    .all()
    .flatMap((r) => (r.keyword ? r.keyword.split(',').map((k) => ({ ...r, keyword: k.trim() })).filter((r) => r.keyword) : []));
}

/** İç bağlantı önerileri için yayındaki yazılar: düzenleyici yazının metnine göre ilgili olanları önerir. */
export function linkPool(): { postId: number; locale: Locale; title: string; path: string; keyword: string; tags: string[] }[] {
  return db
    .select({ postId: postTranslations.postId, locale: postTranslations.locale, title: postTranslations.title, slug: postTranslations.slug, keyword: postTranslations.focusKeyword, tags: postTranslations.tags, noindex: posts.seoNoindex })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .where(eq(posts.status, 'published'))
    .all()
    .filter((r) => !r.noindex)
    .map((r) => ({ postId: r.postId, locale: r.locale, title: r.title, path: path(r.locale, 'posts', r.slug), keyword: (r.keyword ?? '').split(',')[0]?.trim() ?? '', tags: r.tags }));
}

/** Sitedeki bütün etiketler (taslaklar dahil), dil başına, en çok kullanılandan aza: düzenleyicide öneri olarak. */
export function tagPool(): Record<Locale, string[]> {
  const out = new Map<Locale, Map<string, number>>();
  for (const r of db.select({ locale: postTranslations.locale, tags: postTranslations.tags }).from(postTranslations).innerJoin(posts, and(eq(posts.id, postTranslations.postId), isNull(posts.deletedAt))).all()) {
    let m = out.get(r.locale);
    if (!m) out.set(r.locale, (m = new Map()));
    for (const g of r.tags) m.set(g, (m.get(g) ?? 0) + 1);
  }
  const sorted = (m: Map<string, number>, l: Locale) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], l)).map(([g]) => g).slice(0, 200);
  return Object.fromEntries([...out].map(([l, m]) => [l, sorted(m, l)]));
}

export async function deletePost(id: number) {
  const row = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!row) return;
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all();
  const title = trs[0]?.title;
  for (const t of trs) dropRedirectsTo(path(t.locale, 'posts', t.slug));
  db.delete(posts).where(eq(posts.id, id)).run();
  // Silinen adres arama motorlarına bildirilir: bir sonraki taramada 404 görüp dizinden çıkarırlar.
  if (row.status === 'published') pingIndexNow(trs.map((t) => path(t.locale, 'posts', t.slug)));
  audit('yazi-sil', title ?? `#${id}`);
  await releaseImage(row.coverImageId);
}

const KINDS: MediaKind[] = ['film', 'series', 'book', 'music', 'other'];
/** Elle girilen kaydın biçimi: kaynağı olan kategoride o kaynağın biçimi, diğerlerinde genel. */
const defaultKind = (c: Category): MediaKind => (c.source === 'tmdb' ? 'film' : c.source === 'openlibrary' ? 'book' : c.source === 'music' ? 'music' : 'other');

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
          .filter(([code]) => code !== DEFAULT_LOCALE && known.has(code))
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
const SOURCES: MediaSource[] = ['tmdb', 'openlibrary', 'spotify', 'youtube', 'manual'];

export async function saveMedia(form: FormData, id: number | null) {
  const category = getCategory(Number(s(form, 'categoryId')));
  const title = s(form, 'title', 300);
  if (!category) throw new FormError('Kategori seçin.');
  if (!title) throw new FormError('Başlık yazın ya da aramadan bir sonuç seçin.');
  const kind = KINDS.includes(s(form, 'kind') as MediaKind) ? (s(form, 'kind') as MediaKind) : defaultKind(category);
  // Review modülü kapalı kategoride puan, durum, kişi ve yıl tutulmaz.
  const review = category.review;
  // Modül Panel → Modüller'den kapatıldıysa kategori review'lu kalır ama formda bu alanlar yoktur: kayıtlı değerler korunur.
  const paused = !review && storesReview(category.id);

  const existing = id ? db.select().from(mediaItems).where(eq(mediaItems.id, id)).get() : null;
  if (id && !existing) throw new FormError('Kayıt bulunamadı.');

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
    if (!STATUSES.includes(patch.status as MediaStatus)) throw new FormError('Geçersiz durum.');
    set.status = patch.status as MediaStatus;
    const before = db.select({ status: mediaItems.status }).from(mediaItems).where(eq(mediaItems.id, id)).get();
    if (before && statusMovesDate(before.status, set.status)) set.consumedAt = new Date();
  }
  if ('rating' in patch) {
    const r = Number(patch.rating);
    set.rating = patch.rating === null ? null : Number.isInteger(r) && r >= 1 && r <= 10 ? r : undefined;
    if (set.rating === undefined) throw new FormError('Puan 1 ile 10 arasında olmalı.');
  }
  if ('favorite' in patch) set.favorite = patch.favorite === true;
  if (Object.keys(set).length < 2) throw new FormError('Değişiklik yok.');
  const row = db.update(mediaItems).set(set).where(eq(mediaItems.id, id)).returning({ id: mediaItems.id }).get();
  if (!row) throw new FormError('Kayıt bulunamadı.');
}

const cleanIds = (ids: unknown) => [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 2000);

/** Toplu değişiklik: seçilen kayıtların favori, durum, tarih ya da kategorisini birlikte değiştirir. */
export function bulkPatchMedia(ids: unknown, patch: { favorite?: unknown; status?: unknown; consumedAt?: unknown; categoryId?: unknown }) {
  const list = cleanIds(ids);
  if (!list.length) throw new FormError('Kayıt seçin.');
  const set: { favorite?: boolean; status?: MediaStatus; consumedAt?: Date; categoryId?: number; rating?: null; times?: number; updatedAt: Date } = { updatedAt: new Date() };
  if ('categoryId' in patch) {
    const target = getCategory(Number(patch.categoryId));
    if (!target) throw new FormError('Kategori bulunamadı.');
    set.categoryId = target.id;
    // Review modülü kapalı kategoriye taşınan kayıt puanını ve durumunu bırakır.
    // (Modül kapalıyken kategorinin kendi ayarına bakılır: review'lu kategoriler arası taşımada bilgi korunur.)
    if (!storesReview(target.id)) Object.assign(set, { rating: null, favorite: false, status: 'done', times: 1 });
    for (const row of db.select({ categoryId: mediaItems.categoryId, slug: mediaItems.slug }).from(mediaItems).where(inArray(mediaItems.id, list)).all()) redirectMoved(row, target.id);
  }
  if ('favorite' in patch) set.favorite = patch.favorite === true;
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status as MediaStatus)) throw new FormError('Geçersiz durum.');
    set.status = patch.status as MediaStatus;
  }
  if ('consumedAt' in patch) {
    const d = typeof patch.consumedAt === 'string' ? fromInputDate(patch.consumedAt.slice(0, 10)) : null;
    if (!d) throw new FormError('Geçerli bir tarih seçin.');
    set.consumedAt = d;
  }
  if (Object.keys(set).length < 2) throw new FormError('Değişiklik yok.');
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

export async function bulkDeleteMedia(ids: unknown) {
  const list = cleanIds(ids);
  if (!list.length) throw new FormError('Kayıt seçin.');
  const rows = db.select().from(mediaItems).where(inArray(mediaItems.id, list)).all();
  db.delete(mediaItems).where(inArray(mediaItems.id, rows.map((r) => r.id))).run();
  pingRecordsGone(rows);
  audit('kayit-sil', rows.length === 1 ? rows[0]!.title : `${rows.length} kayıt (toplu)`);
  await releaseImages(rows.map((r) => r.imageId));
  return rows.length;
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

export async function deleteMedia(id: number) {
  const row = db.select().from(mediaItems).where(eq(mediaItems.id, id)).get();
  if (!row) return;
  db.delete(mediaItems).where(eq(mediaItems.id, id)).run();
  pingRecordsGone([row]);
  audit('kayit-sil', row.title);
  await releaseImage(row.imageId);
}

export async function saveAbout(form: FormData) {
  const current = db.select().from(pages).where(eq(pages.key, 'about')).all();
  const before = current[0]?.imageId ?? null;
  // Önce metin kaydedilir: görsel yüklemesi başarısız olursa yazılanlar kaybolmasın.
  for (const locale of allLanguages().map((l) => l.code)) {
    if (!form.has(`body_${locale}`)) continue;
    const row = { title: s(form, `title_${locale}`, 120), body: s(form, `body_${locale}`), imageId: before, updatedAt: new Date() };
    if (!row.body && !row.title) {
      db.delete(pages).where(and(eq(pages.key, 'about'), eq(pages.locale, locale))).run();
      continue;
    }
    db.insert(pages).values({ key: 'about', locale, ...row }).onConflictDoUpdate({ target: [pages.key, pages.locale], set: row }).run();
  }
}

/** Hakkımda sayfasının portresi (Site → Profil → Görseller). Portre sayfanın satırlarında durur: önce metin gerekir. */
export async function savePortrait(form: FormData) {
  const upload = file(form, 'image');
  if (!upload && form.get('removeImage') !== 'on') return;
  const rows = db.select().from(pages).where(eq(pages.key, 'about')).all();
  if (!rows.length) {
    if (upload) throw new FormError('Portre Hakkımda sayfasında görünür: önce Hakkımda bölümünden sayfanın metnini yazın.');
    return;
  }
  const before = rows[0]!.imageId ?? null;
  const imageId = upload ? await createImageFromFile(upload, 'Portre') : null;
  db.update(pages).set({ imageId }).where(eq(pages.key, 'about')).run();
  if (before) await releaseImage(before);
}

export function savePrivacy(form: FormData) {
  for (const locale of allLanguages().map((l) => l.code)) {
    if (!form.has(`pbody_${locale}`)) continue;
    const body = s(form, `pbody_${locale}`);
    const title = s(form, `ptitle_${locale}`, 120);
    const before = getPage('privacy', locale)?.page;
    // Metin değişmediyse kayıt (ve sitede görünen "güncellendi" tarihi) yerinde kalır.
    if (before && before.body === body && before.title === title) continue;
    // Taslağın kayıt anındaki hali: site ayarları değişip taslak farklılaşınca panel uyarır (bkz. privacyStale).
    const draft = BUILTIN_LOCALES.includes(locale) ? defaultPrivacy(locale) : defaultPrivacy('en');
    if (!body || body === draft) {
      db.delete(pages).where(and(eq(pages.key, 'privacy'), eq(pages.locale, locale))).run();
      continue;
    }
    const row = { title, body, imageId: null, updatedAt: new Date() };
    db.insert(pages).values({ key: 'privacy', locale, ...row }).onConflictDoUpdate({ target: [pages.key, pages.locale], set: row }).run();
    setSetting(settingKey('privacyDraft', locale), draftFingerprint(draft));
  }
}

export function saveLink(form: FormData) {
  const url = s(form, 'url', 500);
  const label = s(form, 'label', 80);
  if (!label || !/^(https?:\/\/|mailto:)/.test(url)) throw new FormError('Bağlantı için ad ve https:// ile başlayan bir adres yazın.');
  const raw = s(form, 'followers', 20).replace(/[.,\s]/g, '');
  const followers = /^\d+$/.test(raw) ? Math.min(Number(raw), 2_000_000_000) : null;
  const id = Number(s(form, 'id'));
  const before = id ? db.select().from(links).where(eq(links.id, id)).get() : null;
  const changed = followers !== null && followers !== (before?.followers ?? null);
  const values = {
    label,
    // Diğer dillerdeki ad: { en: { label } } (JSON)
    i18n: (() => {
      try {
        return cleanI18n(JSON.parse(s(form, 'i18n', 20_000) || '{}'), { label: 80 }, before?.i18n);
      } catch {
        return before?.i18n ?? {};
      }
    })(),
    url,
    position: Number(s(form, 'position')) || 0,
    followers,
    followersUpdatedAt: followers === null ? null : changed ? new Date() : (before?.followersUpdatedAt ?? new Date()),
  };
  if (id) db.update(links).set(values).where(eq(links.id, id)).run();
  else db.insert(links).values(values).run();
}

export interface PostDraft { title: string; slug: string; excerpt: string; body: string; tags: string; series: string; newsletterNote: string; seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; socialTitle: string; socialDescription: string }
export interface PostSnapshot {
  id: number | null;
  status: 'draft' | 'published';
  /** <input type="datetime-local"> değeri (İstanbul saati) ya da boş. */
  publishedAt: string;
  updatedAt: string | null;
  commentsOpen: boolean;
  featured: boolean;
  /** Yayımlanınca abonelere duyurulsun mu. */
  announce: boolean;
  /** SEO: dizine girmesin. */
  seoNoindex: boolean;
  /** Abonelere duyuruldu mu (bir kez gönderilir). */
  notified: boolean;
  /** Gizli önizleme bağlantısının belirteci; yoksa bağlantı kapalı. */
  previewToken: string | null;
  cover: { id: string; url: string; alt: string } | null;
  /** Paylaşım kartı için kapaktan farklı görsel. */
  socialImage: { id: string; url: string; alt: string } | null;
  /** Dil başına metin; çevirisi olmayan dil yer almaz. */
  drafts: Record<Locale, PostDraft>;
  /** Çöp kutusuna taşındığı an (ISO); değilse boş. */
  deletedAt: string | null;
  /** Abonelere duyurunun en erken gideceği an (ISO): yayında, duyuru açık ve henüz gönderilmemişse. */
  announceAfter: string | null;
  /** Yayındaki yazının sunucuda bekleyen (yayına alınmamış) otomatik kaydı. */
  autosave: { at: string; data: string } | null;
  /** Varsayılan dildeki metin kendisinden sonra değiştiği için gözden geçirilmesi gereken çeviriler. */
  stale: Locale[];
}

/** Kaynağı (varsayılan dildeki metin) kendisinden sonra değişmiş çeviriler. Aynı kayıtta birlikte değişenler eski sayılmaz. */
export function staleLocales(trs: { locale: string; contentUpdatedAt: Date | null }[]): Locale[] {
  const source = trs.find((t) => t.locale === DEFAULT_LOCALE)?.contentUpdatedAt;
  if (!source) return [];
  return trs.filter((t) => t.locale !== DEFAULT_LOCALE && t.contentUpdatedAt && source.getTime() - t.contentUpdatedAt.getTime() > 1000).map((t) => t.locale as Locale);
}

/** Çeviriyi gözden geçirildi sayar: değişmese de kaynağıyla güncel kabul edilir. */
export function markTranslationFresh(postId: number, locale: Locale) {
  db.update(postTranslations).set({ contentUpdatedAt: new Date() }).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).run();
}

/** "Bu kayıt hakkında yaz": yeni yazının kayıttan dolan başlangıcı. Başlık kaydın adı, metnin başında kaydın kartı
 *  (kendi satırındaki adres), kapak kaydın görseli (görsel paylaşılır; kayıt kullandıkça silinmez), etiket kategorinin adı. */
export function recordSeed(id: number, locale: Locale, origin: string): { draft: PostDraft; cover: PostSnapshot['cover'] } | null {
  const item = db.select().from(mediaItems).where(eq(mediaItems.id, id)).get();
  if (!item || !item.slug) return null;
  const title = mediaTitle(item, locale).slice(0, 200);
  const category = getCategory(item.categoryId);
  const tag = category ? categoryTitle(category, locale).toLocaleLowerCase(locale) : '';
  const image = item.imageId ? db.select().from(images).where(eq(images.id, item.imageId)).get() : null;
  return {
    draft: { title, slug: slugify(title), excerpt: '', body: `${origin}${mediaPath(locale, item)}\n\n`, tags: tag, series: '', newsletterNote: '', seoTitle: '', seoDescription: '', focusKeyword: '', canonicalUrl: '', socialTitle: '', socialDescription: '' },
    cover: image ? { id: image.id, url: imageUrl(image, 960), alt: image.alt ?? title } : null,
  };
}

/** Yazı düzenleyicisinin açılış durumu; kayıttan sonra da aynı biçimde döner. */
export function postSnapshot(id: number | null): PostSnapshot | null {
  if (id === null) return { id: null, status: 'draft', publishedAt: '', updatedAt: null, commentsOpen: getSettings().commentsDefault !== 'off', featured: false, announce: announceDefault(), seoNoindex: false, notified: false, previewToken: null, cover: null, socialImage: null, drafts: {}, deletedAt: null, announceAfter: null, autosave: null, stale: [] };
  const post = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!post) return null;
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all();
  const drafts: Record<Locale, PostDraft> = {};
  for (const t of trs) {
    drafts[t.locale] = { title: t.title, slug: t.slug, excerpt: t.excerpt ?? '', body: t.body, tags: t.tags.join(', '), series: t.series ?? '', newsletterNote: t.newsletterNote ?? '', seoTitle: t.seoTitle ?? '', seoDescription: t.seoDescription ?? '', focusKeyword: t.focusKeyword ?? '', canonicalUrl: t.canonicalUrl ?? '', socialTitle: t.socialTitle ?? '', socialDescription: t.socialDescription ?? '' };
  }
  const cover = post.coverImageId ? db.select().from(images).where(eq(images.id, post.coverImageId)).get() : null;
  const social = post.socialImageId ? db.select().from(images).where(eq(images.id, post.socialImageId)).get() : null;
  const autosave = db.select().from(postAutosaves).where(eq(postAutosaves.postId, id)).get();
  // Haftalık özette bekleyen yazı duyurulmuş sayılmaz: özet gidene kadar iptal edilebilir.
  const digest = pendingDigest();
  const queued = Boolean(digest?.postIds.includes(post.id));
  const eligible = post.status === 'published' && post.announce && post.publishedAt && !post.notifiedAt;
  const ready = post.publishedAt ? new Date(Math.max(post.publishedAt.getTime(), post.updatedAt.getTime() + ANNOUNCE_GRACE_MS)) : null;
  return {
    id: post.id,
    status: post.status,
    publishedAt: post.publishedAt ? toInputDate(post.publishedAt, true) : '',
    updatedAt: post.updatedAt.toISOString(),
    commentsOpen: post.commentsOpen,
    featured: post.featured,
    announce: post.announce,
    seoNoindex: post.seoNoindex,
    notified: Boolean(post.notifiedAt) && !queued,
    previewToken: post.previewToken,
    cover: cover ? { id: cover.id, url: imageUrl(cover, 960), alt: cover.alt ?? '' } : null,
    socialImage: social ? { id: social.id, url: imageUrl(social, 960), alt: social.alt ?? '' } : null,
    drafts,
    deletedAt: post.deletedAt ? post.deletedAt.toISOString() : null,
    announceAfter: queued && post.announce
      ? digestSlotFor(digest!.createdAt).toISOString()
      : eligible && ready
        ? (newsletterMode() === 'weekly' ? digestSlotFor(ready) : ready).toISOString()
        : null,
    autosave: autosave && autosave.updatedAt > post.updatedAt ? { at: autosave.updatedAt.toISOString(), data: autosave.data } : null,
    stale: staleLocales(trs),
  };
}
