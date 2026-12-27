// Yönetim panelinin yazma işlemleri.
import { pt } from '../pt';
import { countWords, plainCommas, splitList } from '../words';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, ne, notInArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { Locale } from '../../db/schema';
import { slugify, fromInputDate, toInputDate } from '../format';
import { createImageFromFile, imageUrl, pictureId } from './images';
import { getPostCategory } from './post-categories';
import { cleanReviewText, reviewsOn, reviewTextFromForm, saveReview, saveReviewFromForm, storedReview } from './reviews';
import type { ReviewDisclosure } from '../../db/schema';
import type { ReviewLink } from '../reviews';
import { audit } from './audit';
import { getPage, getSettings, isLinkRow, setSetting } from './content';
import { allLanguages, BUILTIN_LOCALES, cleanI18n, defaultLocale, path, reservedSegments, settingKey } from '../i18n';
import { defaultPrivacy, draftFingerprint } from './privacy';
import { addRedirect, dropRedirectsTo } from './redirects';
import { pingIndexNow } from './indexnow';
import { recordSeoChange } from './seo-impact';
import { ANNOUNCE_GRACE_MS, digestSlotFor, newsletterMode, pendingDigest } from './newsletter';
import { announceDefault } from './modules';
import { enqueueShares, sharesOf, type Share } from './outbox';
import { clearRenderCache, embedOf } from './markdown';
import { describeLink, platformOptions, validLinkUrl } from '../social';
import { LINK_PLACES } from '../../db/schema';
import { LEGACY_ADMIN } from '../admin-path';
import { pageKeywordPool, pageLinkPool } from './page-admin';
import { pageUsesAddress } from './pages';
import { recordFollowers } from './followers';

const { posts, postTranslations, postRevisions, postAutosaves, pages, links, images } = schema;
import { file, FormError, s } from './form-helpers';
export { FormError };
/** Canonical adres: tam adres (https://…) ya da sitedeki bir yol; başka bir şeyse kaydedilmez. */
function cleanCanonical(v: string) {
  if (!v) return null;
  if (v.startsWith('/')) return v.split(/[?#]/)[0]!.replace(/(.)\/+$/, '$1');
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    return u.toString();
  } catch {
    throw new FormError(pt('The canonical address is not valid: enter a full address starting with https:// or a path starting with /.'));
  }
}
/** Yazı, düzenleyicinin açtığı hâlinden sonra başka bir sekmede ya da cihazda kaydedilmiş. */
export class ConflictError extends FormError {}

function uniqueSlug(locale: Locale, wanted: string, postId: number) {
  const base = wanted || 'post';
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
/** Kelime hedefi: 50 ile 50.000 arasında; boş ya da anlamsız bir değer hedefi kaldırır. */
const cleanGoal = (v: string) => {
  const n = Math.round(Number(v));
  return n > 0 ? Math.min(Math.max(n, 50), 50_000) : null;
};

export async function savePost(form: FormData, id: number | null) {
  // Düzenleyici bütün dillerin alanlarını gönderir; formda hiç alanı olmayan dile (ör. düzenleyici açıkken eklenmiş) dokunulmaz.
  const locales = allLanguages().map((l) => l.code).filter((l) => form.has(`title_${l}`));
  // Bir dil, başlığı, metni ya da özeti varsa yazıda kalır; üçü de boşsa o dildeki metin silinir.
  const has = (l: Locale) => Boolean(s(form, `title_${l}`) || stripUploads(s(form, `body_${l}`)).trim() || s(form, `excerpt_${l}`));
  const kept = locales.filter(has);
  const filled = kept.filter((l) => s(form, `title_${l}`));
  if (!kept.length) throw new FormError(pt('Write a title or text to save.'));
  if (s(form, 'status') === 'published') {
    const untitled = kept.find((l) => !s(form, `title_${l}`));
    if (untitled) throw new FormError(pt('To publish, give the {v1} text a title.', { v1: allLanguages().find((x) => x.code === untitled)?.name ?? untitled }));
  }

  const existing = id ? db.select().from(posts).where(eq(posts.id, id)).get() : null;
  if (id && !existing) throw new FormError(pt('Post not found.'));
  if (existing?.deletedAt) throw new FormError(pt('The post is in the trash. Restore it before editing.'));
  // Düzenleyici, elindeki sürümün kayıt zamanını gönderir; arada başka bir kayıt olduysa üzerine yazılmaz.
  const base = s(form, 'base', 40);
  if (existing && base && existing.updatedAt.toISOString() !== base) {
    throw new ConflictError(pt('This post was changed in another tab or on another device.'));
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
  if (upload) {
    coverImageId = await createImageFromFile(upload, s(form, 'coverAlt', 200) || undefined);
  } else if (removeCover) {
    coverImageId = null;
  } else if (form.has('coverId')) {
    // Düzenleyici kapağı önceden yükler ve yalnızca görselin kimliğini gönderir.
    const wanted = s(form, 'coverId', 64) || null;
    if (wanted && !db.select({ id: images.id }).from(images).where(eq(images.id, wanted)).get()) throw new FormError(pt('Cover image not found.'));
    coverImageId = wanted;
    if (coverImageId && form.has('coverAlt')) db.update(images).set({ alt: s(form, 'coverAlt', 200) || null }).where(eq(images.id, coverImageId)).run();
  }

  // Kategori yalnızca formda varsa değişir (API ile gelen eski istemciler alanı göndermeyebilir).
  const wantedCategory = form.has('categoryId') ? Number(s(form, 'categoryId', 12)) || null : undefined;
  if (wantedCategory && !getPostCategory(wantedCategory)) throw new FormError(pt('Category not found.'));
  const values = { status, publishedAt, coverImageId, ...(wantedCategory !== undefined ? { categoryId: wantedCategory } : {}), commentsOpen: form.get('commentsOpen') === 'on', featured: form.get('featured') === 'on', announce: form.get('announce') === 'on', syndicate: form.get('syndicate') === 'on', seoNoindex: form.get('seoNoindex') === 'on', socialImageId, ...(form.has('wordGoal') ? { wordGoal: cleanGoal(s(form, 'wordGoal', 8)) } : {}), updatedAt: new Date() } as const;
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
      focusKeyword: plainCommas(s(form, `focusKeyword_${locale}`, 200)) || null,
      canonicalUrl: cleanCanonical(s(form, `canonicalUrl_${locale}`, 500)),
      socialTitle: s(form, `socialTitle_${locale}`, 120) || null,
      socialDescription: s(form, `socialDescription_${locale}`, 300) || null,
      summary: form.has(`summary_${locale}`) ? s(form, `summary_${locale}`, 600) || null : (before?.summary ?? null),
      body: stripUploads(s(form, `body_${locale}`)).trim(),
      tags: [...new Set(splitList(s(form, `tags_${locale}`, 300)).map((x) => x.toLocaleLowerCase(locale)))].slice(0, 8),
      series: form.has(`series_${locale}`) ? s(form, `series_${locale}`, 80) || null : (before?.series ?? null),
      newsletterNote: form.has(`newsletterNote_${locale}`) ? s(form, `newsletterNote_${locale}`, 500) || null : (before?.newsletterNote ?? null),
      // İnceleme metinleri (Reviews modülü): alanlar formda yoksa önceki değer korunur.
      review: reviewTextFromForm(form, locale, before?.review),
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
  // Puan, inceleme kategorisi ve incelenen şeyin bilgileri (düzenleyici yalnızca Reviews modülü açıkken gönderir).
  saveReviewFromForm(postId, form);
  // Başka yazılardaki bağlantı kartları bu yazının başlığını gösterir.
  if (contentChanged) clearRenderCache();
  // Kaydedilen değişiklikler artık yayında ya da taslakta: bekleyen otomatik kayıt gereksiz.
  db.delete(postAutosaves).where(eq(postAutosaves.postId, postId)).run();
  // Yayındaki yazıda sonradan açılan paylaşım (ilk yayımda paylaşımı outbox başlatır).
  if (existing?.liveAt && status === 'published' && values.syndicate && !existing.syndicate) enqueueShares(postId);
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
const metaOf = (r: Pick<TranslationRow, 'excerpt' | 'tags' | 'series' | 'seoTitle' | 'seoDescription' | 'focusKeyword' | 'summary'>) => ({
  excerpt: r.excerpt ?? null, tags: r.tags, series: r.series ?? null, seoTitle: r.seoTitle ?? null, seoDescription: r.seoDescription ?? null, focusKeyword: r.focusKeyword ?? null,
  // Eski sürümlerle karşılaştırma bozulmasın: kısa yanıt yalnızca yazılmışsa sürüme girer.
  ...(r.summary ? { summary: r.summary } : {}),
});
const metaKey = (r: Parameters<typeof metaOf>[0]) => JSON.stringify(metaOf(r));

/** `label`: sürüme verilen ad. Adı olan sürüm son otuzun dışında kalsa da silinmez. */
function keepRevision(before: TranslationRow, opts: { force: boolean; published?: boolean; label?: string }) {
  if (!before.body.trim()) return;
  const where = and(eq(postRevisions.postId, before.postId), eq(postRevisions.locale, before.locale));
  const last = db.select().from(postRevisions).where(where).orderBy(desc(postRevisions.createdAt), desc(postRevisions.id)).get();
  if (last && last.title === before.title && last.body === before.body && JSON.stringify(last.meta ?? null) === metaKey(before)) {
    if ((opts.published && !last.published) || opts.label) db.update(postRevisions).set({ published: last.published || Boolean(opts.published), ...(opts.label ? { label: opts.label } : {}) }).where(eq(postRevisions.id, last.id)).run();
    return;
  }
  if (!opts.force && last && Date.now() - last.createdAt.getTime() < REVISION_GAP_MS) return;
  db.insert(postRevisions).values({ postId: before.postId, locale: before.locale, title: before.title, body: before.body, meta: metaOf(before), published: Boolean(opts.published), label: opts.label ?? null }).run();
  const keep = db.select({ id: postRevisions.id }).from(postRevisions).where(and(where, isNull(postRevisions.label))).orderBy(desc(postRevisions.createdAt), desc(postRevisions.id)).limit(REVISION_KEEP).all().map((r) => r.id);
  if (keep.length === REVISION_KEEP) db.delete(postRevisions).where(and(where, isNull(postRevisions.label), notInArray(postRevisions.id, keep))).run();
}

/** Eski bir sürüm geri yüklenmeden önce sunucudaki o anki metni, aralık beklemeden sürüm olarak saklar.
 *  Böylece son sürümden sonra yazılanlar geri yüklemeyle kaybolmaz. */
export function snapshotRevision(postId: number, locale: Locale) {
  const row = db.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
  if (row) keepRevision(row, { force: true });
}
const REVISION_LABEL_MAX = 80;
export interface VersionText { title: string; body: string; excerpt?: string; tags?: string; series?: string; seoTitle?: string; seoDescription?: string; focusKeyword?: string }
/** İstekten gelen metin: yalnızca yazı olan alanlar alınır. */
export function versionText(v: unknown): VersionText {
  const d = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const one = (k: string, max: number) => (typeof d[k] === 'string' ? (d[k] as string).slice(0, max) : undefined);
  return { title: one('title', 200) ?? '', body: one('body', 500_000) ?? '', excerpt: one('excerpt', 400), tags: one('tags', 300), series: one('series', 80), seoTitle: one('seoTitle', 120), seoDescription: one('seoDescription', 300), focusKeyword: one('focusKeyword', 200) };
}
/** Düzenleyicideki metni (kaydedilmemiş değişiklikleriyle) adıyla saklar. */
export function nameVersion(postId: number, locale: Locale, name: string, text: VersionText) {
  const row = db.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
  const label = name.trim().slice(0, REVISION_LABEL_MAX);
  const body = stripUploads(text.body).trim();
  if (!row) throw new FormError(pt('Save the post first.'));
  if (!label || !body) throw new FormError(pt('Write a name for the version.'));
  const or = (v: string | undefined, was: string | null) => (v === undefined ? was : v.trim() || null);
  keepRevision({
    ...row, title: text.title.trim().slice(0, 200), body,
    excerpt: or(text.excerpt, row.excerpt), series: or(text.series, row.series), seoTitle: or(text.seoTitle, row.seoTitle), seoDescription: or(text.seoDescription, row.seoDescription), focusKeyword: or(text.focusKeyword, row.focusKeyword),
    tags: text.tags === undefined ? row.tags : splitList(text.tags),
  }, { force: true, label });
}
/** Sürümün adını değiştirir; boş ad, adı kaldırır (sürüm yeniden son otuz kuralına girer). */
export function labelRevision(id: number, name: string) {
  const label = name.trim().slice(0, REVISION_LABEL_MAX) || null;
  if (!db.update(postRevisions).set({ label }).where(eq(postRevisions.id, id)).returning({ id: postRevisions.id }).get()) throw new FormError(pt('Version not found.'));
  return label;
}

/** Sürüm listesi (metinsiz) ve tek bir sürümün tamamı. */
export function listRevisions(postId: number) {
  return db
    .select()
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
    .all()
    .map((r) => ({ id: r.id, locale: r.locale, title: r.title, words: countWords(r.body), published: r.published, label: r.label, createdAt: r.createdAt.toISOString() }));
}
export const getRevision = (id: number) => db.select().from(postRevisions).where(eq(postRevisions.id, id)).get() ?? null;

/** Taslağı oturum açmadan okutan gizli bağlantıyı açar (yeni belirteç) ya da kapatır. */
export function setPreviewLink(id: number, on: boolean) {
  const previewToken = on ? randomBytes(18).toString('base64url') : null;
  const hit = db.update(posts).set({ previewToken }).where(eq(posts.id, id)).returning({ id: posts.id }).get();
  if (!hit) throw new FormError(pt('Post not found.'));
  return previewToken;
}

/** Listeden hızlı fikir kaydı: yalnızca başlığı olan bir taslak (varsayılan dilde) oluşturur. */
export function createIdea(raw: unknown, body = '') {
  const title = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (!title) throw new FormError(pt('Give the idea a title.'));
  const id = db.insert(posts).values({ status: 'draft', commentsOpen: getSettings().commentsDefault !== 'off', announce: announceDefault() }).returning({ id: posts.id }).get().id;
  db.insert(postTranslations).values({ postId: id, locale: defaultLocale(), title, slug: uniqueSlug(defaultLocale(), slugify(title) || `taslak-${id}`, id), body: body.slice(0, 10_000), contentUpdatedAt: new Date() }).run();
  return id;
}

/** Yazılar listesindeki hızlı düzenleme: dillerdeki başlıklar ve kategori. Adres değişmez (yayındaki yazının bağlantıları
 *  kırılmasın; adres düzenleyiciden değiştirilir). Eski başlık sürüm geçmişine girer; yayındaysa site ve arama
 *  motorları düzenleyicideki kayıtta olduğu gibi bilgilendirilir. Değişen dil sayısını döndürür. */
export function quickEditPost(id: number, raw: { titles?: unknown; categoryId?: unknown }) {
  const post = db.select().from(posts).where(and(eq(posts.id, id), isNull(posts.deletedAt))).get();
  if (!post) throw new FormError(pt('Post not found.'));
  const titles = raw.titles && typeof raw.titles === 'object' ? (raw.titles as Record<string, unknown>) : {};
  const now = new Date();
  let changed = 0;
  for (const before of db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all()) {
    const next = titles[before.locale];
    if (typeof next !== 'string') continue;
    const title = next.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!title) throw new FormError(pt('The title cannot be empty.'));
    if (title === before.title) continue;
    // Başlık tek başına değiştiği için 10 dakika kuralı uygulanmaz: eski başlık her zaman geri alınabilsin.
    keepRevision(before, { force: true });
    db.update(postTranslations).set({ title, contentUpdatedAt: now }).where(and(eq(postTranslations.postId, id), eq(postTranslations.locale, before.locale))).run();
    if (post.status === 'published' && !before.seoTitle) {
      recordSeoChange({ postId: id, locale: before.locale, path: path(before.locale, 'posts', before.slug), field: 'seoTitle', before: before.title, after: title });
    }
    changed++;
  }
  const set: Partial<typeof posts.$inferInsert> = {};
  if (changed) Object.assign(set, { contentUpdatedAt: now, updatedAt: now });
  if (raw.categoryId !== undefined) {
    const categoryId = raw.categoryId === null ? null : Number(raw.categoryId);
    if (categoryId !== null && !getPostCategory(categoryId)) throw new FormError(pt('Category not found.'));
    if (categoryId !== post.categoryId) Object.assign(set, { categoryId, updatedAt: now });
  }
  if (!Object.keys(set).length) return 0;
  db.update(posts).set(set).where(eq(posts.id, id)).run();
  // Başka yazılardaki bağlantı kartları bu yazının başlığını gösterir.
  if (changed) clearRenderCache();
  if (post.status === 'published') {
    const trs = db.select({ locale: postTranslations.locale, slug: postTranslations.slug }).from(postTranslations).where(eq(postTranslations.postId, id)).all();
    pingIndexNow(trs.map((t) => path(t.locale, 'posts', t.slug)));
  }
  audit('yazi-hizli-duzenle', db.select({ title: postTranslations.title }).from(postTranslations).where(eq(postTranslations.postId, id)).get()?.title ?? '');
  return Math.max(changed, 1);
}

/** Yazının taslak bir kopyasını oluşturur. Kapak kopyalanmaz: görsel tek yazıya aittir, biri silinince öbürü kapaksız kalırdı. */
export function duplicatePost(id: number) {
  const src = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!src) throw new FormError(pt('Post not found.'));
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all();
  const copyId = db.insert(posts).values({ status: 'draft', categoryId: src.categoryId, commentsOpen: src.commentsOpen, featured: false, announce: announceDefault(), wordGoal: src.wordGoal }).returning({ id: posts.id }).get().id;
  for (const t of trs) {
    // Kopya eki: varsayılan dilde "kopya", diğer dillerde "copy"; başlık düzenleyicide düzeltilir.
    const title = `${t.title} (${t.locale === 'tr' ? 'kopya' : 'copy'})`.slice(0, 200);
    db.insert(postTranslations)
      .values({ postId: copyId, locale: t.locale, title, slug: uniqueSlug(t.locale, slugify(title), copyId), excerpt: t.excerpt, seoTitle: null, seoDescription: t.seoDescription, focusKeyword: t.focusKeyword, summary: t.summary, body: t.body, tags: t.tags, series: t.series, review: cleanReviewText(t.review), contentUpdatedAt: t.contentUpdatedAt })
      .run();
  }
  // İnceleme bilgisi de kopyalanır: aynı kalıpla yeni bir inceleme yazılabilsin.
  const review = storedReview(id);
  if (review) saveReview(copyId, review);
  return copyId;
}

/** Yazılarda ve sayfalarda kullanılan odak anahtar kelimeler: aynı kelimeyi hedefleyen iki sayfa birbiriyle yarışır. */
export function focusKeywordPool(): { postId: number; locale: Locale; keyword: string; title: string }[] {
  return db
    .select({ postId: postTranslations.postId, locale: postTranslations.locale, keyword: postTranslations.focusKeyword, title: postTranslations.title })
    .from(postTranslations)
    .innerJoin(posts, and(eq(posts.id, postTranslations.postId), isNull(posts.deletedAt)))
    .all()
    .flatMap((r) => (r.keyword ? r.keyword.split(',').map((k) => ({ ...r, keyword: k.trim() })).filter((r) => r.keyword) : []))
    .concat(pageKeywordPool());
}

/** İç bağlantı önerileri için yayındaki yazılar ve sayfalar: düzenleyici yazının metnine göre ilgili olanları önerir. */
export function linkPool(): { postId: number; locale: Locale; title: string; path: string; keyword: string; tags: string[] }[] {
  return db
    .select({ postId: postTranslations.postId, locale: postTranslations.locale, title: postTranslations.title, slug: postTranslations.slug, keyword: postTranslations.focusKeyword, tags: postTranslations.tags, noindex: posts.seoNoindex })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .where(eq(posts.status, 'published'))
    .all()
    .filter((r) => !r.noindex)
    .map((r) => ({ postId: r.postId, locale: r.locale, title: r.title, path: path(r.locale, 'posts', r.slug), keyword: (r.keyword ?? '').split(',')[0]?.trim() ?? '', tags: r.tags }))
    .concat(pageLinkPool());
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

/** Yazıyı kalıcı siler. `quiet`: günlüğe yazılmaz ve arama motorlarına bildirilmez (örnek içerik). */
export async function deletePost(id: number, quiet = false) {
  const row = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!row) return;
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all();
  const title = trs[0]?.title;
  for (const t of trs) dropRedirectsTo(path(t.locale, 'posts', t.slug));
  db.delete(posts).where(eq(posts.id, id)).run();
  // Silinen adres arama motorlarına bildirilir: bir sonraki taramada 404 görüp dizinden çıkarırlar.
  if (quiet) return;
  if (row.status === 'published') pingIndexNow(trs.map((t) => path(t.locale, 'posts', t.slug)));
  audit('yazi-sil', title ?? `#${id}`);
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

/** Hakkımda sayfasının portresi (Sayfalar → Hakkımda). Portre sayfanın satırlarında durur: önce metin gerekir. */
export async function savePortrait(form: FormData) {
  const upload = file(form, 'image');
  // Kütüphaneden seçilen görselin kimliği.
  const picked = pictureId(s(form, 'imageId', 20));
  if (!upload && !picked && form.get('removeImage') !== 'on') return;
  const rows = db.select().from(pages).where(eq(pages.key, 'about')).all();
  if (!rows.length) {
    if (upload || picked) throw new FormError(pt('The portrait appears on the About page: write the page’s text under About first.'));
    return;
  }
  const imageId = upload ? await createImageFromFile(upload, pt('Portrait')) : picked;
  db.update(pages).set({ imageId }).where(eq(pages.key, 'about')).run();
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

/** Kısa adresin sorunu (yoksa null): biçim, sitenin kendi adresleriyle çakışma ve başka bir bağlantıda kullanılması.
 *  Kısa adres yalnızca o adreste bir sayfa yokken çalışır; burada bilinen adresler baştan reddedilir. */
export function shortAddressProblem(slug: string, selfId = 0): string | null {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) return pt('A short address has only lowercase letters, digits and hyphens (up to 40).');
  // Sitenin kendi sözcükleri (her dilde) ve serbest sayfalar (bkz. page-admin → addressProblem).
  const taken =
    slug === LEGACY_ADMIN.slice(1) ||
    [defaultLocale(), ...allLanguages().map((l) => l.code)].some((l) => reservedSegments(l).has(slug)) ||
    pageUsesAddress(slug);
  if (taken) return pt('“/{slug}” is already an address of this site. Choose another short address.', { slug });
  const other = db.select({ id: links.id }).from(links).where(and(eq(links.slug, slug), ne(links.id, selfId))).get();
  return other ? pt('Another link already uses the short address “/{slug}”.', { slug }) : null;
}

/** Bağlantıyı, ara başlığı ya da oynatıcıyı kaydeder. Formda bulunmayan alanlar (eski formlar, testler) olduğu gibi
 *  kalır. Yerine yenisi konan ya da kaldırılan görsel medya kütüphanesinde kalır. */
export function saveLink(form: FormData): { id: number } {
  const id = Number(s(form, 'id'));
  const before = id ? db.select().from(links).where(eq(links.id, id)).get() : null;
  const asked = s(form, 'kind', 20);
  const kind = (['auto', 'social', 'button', 'heading', 'embed'] as const).find((k) => k === asked) ?? (before && (isLinkRow(before) || before.kind === 'heading' || before.kind === 'embed') ? before.kind : 'auto');
  if (before && !isLinkRow(before) && before.kind !== 'heading' && before.kind !== 'embed') throw new FormError(pt('This block has nothing to edit.'));
  const label = s(form, 'label', 80);
  // Telefon numarası boşluklarla yazılabilir; adreste boşluk olmaz.
  const url = kind === 'heading' ? '' : s(form, 'url', 500).replace(/^(tel|sms):.*$/, (v) => v.replace(/\s+/g, ''));
  if (kind === 'heading') {
    if (!label) throw new FormError(pt('Enter the heading.'));
  } else if (kind === 'embed') {
    if (!label || !embedOf(url)) throw new FormError(pt('Enter a name and the address of a YouTube or Vimeo video, or of a Spotify track, album, playlist or show.'));
  } else if (!label || !validLinkUrl(url)) throw new FormError(pt('Enter a name and an address: https://…, mailto:, tel:, sms: or a page of this site starting with /.'));
  const link = kind === 'auto' || kind === 'social' || kind === 'button';

  // Diğer dillerdeki ad, açıklama ve adres: { en: { label, note, url } } (JSON)
  let i18n = before?.i18n ?? {};
  if (form.has('i18n')) {
    try {
      i18n = cleanI18n(JSON.parse(s(form, 'i18n', 40_000) || '{}'), { label: 80, note: 160, url: 500 }, before?.i18n);
      // Ara başlığın ve oynatıcının yalnızca adı çevrilir (oynatıcıda dile özel adres de olabilir).
      if (!link) for (const entry of Object.values(i18n)) { delete entry.note; if (kind === 'heading') delete entry.url; }
    } catch {
      // Bozuk gelen çeviriler yok sayılır; önceki değerler kalır.
    }
  }
  for (const [code, entry] of Object.entries(i18n)) {
    if (entry.url && !(kind === 'embed' ? embedOf(entry.url) : validLinkUrl(entry.url))) throw new FormError(pt('The address for {code} is not valid.', { code: code.toUpperCase() }));
  }

  const icon = form.has('icon') ? (platformOptions().some((p) => p.key === s(form, 'icon', 30)) ? s(form, 'icon', 30) : null) : (before?.icon ?? null);
  const seen = describeLink({ id: 0, label, url, followers: null, kind, icon }, defaultLocale());
  // Takipçi sayısı yalnızca hesaplarda tutulur.
  const raw = s(form, 'followers', 20).replace(/[.,\s]/g, '');
  const followers = link && seen.social && /^\d+$/.test(raw) ? Math.min(Number(raw), 2_000_000_000) : null;
  const changed = followers !== null && followers !== (before?.followers ?? null);

  // İlk ve son an: gün (2026-12-10) ya da saatiyle (2026-12-10T18:30).
  const moment = (k: string) => {
    const v = s(form, k, 16);
    return /^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10))) ? v : null;
  };
  const [startsOn, endsOn] = [moment('startsOn'), moment('endsOn')];
  const edge = (v: string, end: boolean) => (v.length === 10 ? `${v}T${end ? '23:59' : '00:00'}` : v);
  if (startsOn && endsOn && edge(endsOn, true) < edge(startsOn, false)) throw new FormError(pt('The last day cannot be before the first day.'));

  // Kısa adres yalnızca gidilecek bir adresi olan satırlarda.
  let slug = before?.slug ?? null;
  if (form.has('slug')) {
    slug = kind === 'heading' ? null : s(form, 'slug', 60).toLowerCase().replace(/^\/+/, '') || null;
    const problem = slug ? shortAddressProblem(slug, id) : null;
    if (problem) throw new FormError(problem);
  }

  let imageId = before?.imageId ?? null;
  if (form.has('imageId')) {
    const wanted = s(form, 'imageId', 20);
    imageId = pictureId(wanted);
  }
  let hideOn = before?.hideOn ?? [];
  if (form.has('hideOn')) {
    try {
      const list = JSON.parse(s(form, 'hideOn', 200) || '[]') as unknown;
      hideOn = LINK_PLACES.filter((p) => Array.isArray(list) && list.includes(p));
    } catch {
      hideOn = [];
    }
  }
  // "Yeni" rozeti: işaretlenince iki hafta görünür; süresi dolmamış rozet yeniden kaydedince uzamaz.
  const today = toInputDate(new Date());
  let badgeUntil = before?.badgeUntil ?? null;
  if (form.has('badge')) badgeUntil = s(form, 'badge') !== '1' ? null : badgeUntil && badgeUntil >= today ? badgeUntil : toInputDate(new Date(Date.now() + 14 * 86_400_000));

  const values = {
    label, i18n, url, kind, icon: link ? icon : null,
    note: link ? (form.has('note') ? s(form, 'note', 160) || null : (before?.note ?? null)) : null,
    imageId: kind === 'heading' ? null : imageId,
    featured: link && (form.has('featured') ? s(form, 'featured') === '1' : (before?.featured ?? false)),
    hideOn: link ? hideOn : [],
    slug,
    badgeUntil: kind === 'heading' ? null : badgeUntil,
    position: Number(s(form, 'position')) || 0,
    startsOn, endsOn,
    followers,
    followersUpdatedAt: followers === null ? null : changed ? new Date() : (before?.followersUpdatedAt ?? new Date()),
  };
  const saved = id ? db.update(links).set(values).where(eq(links.id, id)).returning({ id: links.id }).get() : db.insert(links).values(values).returning({ id: links.id }).get();
  if (!saved) throw new FormError(pt('The link was not found.'));
  if (changed) recordFollowers(saved.id, followers!);
  return { id: saved.id };
}

export interface PostDraft { title: string; slug: string; excerpt: string; body: string; tags: string; series: string; newsletterNote: string; seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; socialTitle: string; socialDescription: string; summary: string; reviewItem: string; reviewVerdict: string; reviewPros: string; reviewCons: string; /** Güncelleme notları, JSON: [{ date, text }] */ reviewUpdates: string }
/** Yazının inceleme bilgisi (Reviews modülü); yazı inceleme değilse `on` kapalıdır ve diğer alanlar boştur. */
export interface ReviewDraft {
  on: boolean; categoryId: number | null; rating: number | null; scores: Record<string, number>; creator: string; url: string; disclosure: ReviewDisclosure | '';
  /** Hüküm rozeti: null kendiliğinden, 0 rozet yok, 1–10 o eşikteki rozet. */
  badge: number | null;
  facts: Record<string, string>;
  links: ReviewLink[];
  /** Önceki puanlar (yalnızca okunur). */
  history: { rating: number; until: string }[];
}
export const blankReview = (): ReviewDraft => ({ on: false, categoryId: null, rating: null, scores: {}, creator: '', url: '', disclosure: '', badge: null, facts: {}, links: [], history: [] });
export interface PostSnapshot {
  id: number | null;
  status: 'draft' | 'published';
  /** <input type="datetime-local"> değeri (İstanbul saati) ya da boş. */
  publishedAt: string;
  updatedAt: string | null;
  commentsOpen: boolean;
  featured: boolean;
  /** Yazı kategorisi; boşsa kategorisiz. */
  categoryId: number | null;
  /** İnceleme bilgisi; Reviews modülü kapalıyken null: düzenleyici alanları göstermez ve göndermez, kayıtlı bilgi yerinde kalır. */
  review: ReviewDraft | null;
  /** Yayımlanınca abonelere duyurulsun mu. */
  announce: boolean;
  /** Yayımlanınca sosyal ağlarda paylaşılsın mı; paylaşımların durumu. */
  syndicate: boolean;
  shares: Share[];
  /** SEO: dizine girmesin. */
  seoNoindex: boolean;
  /** Abonelere duyuruldu mu (bir kez gönderilir). */
  notified: boolean;
  /** Gizli önizleme bağlantısının belirteci; yoksa bağlantı kapalı. */
  previewToken: string | null;
  wordGoal: number | null;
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
  const source = trs.find((t) => t.locale === defaultLocale())?.contentUpdatedAt;
  if (!source) return [];
  return trs.filter((t) => t.locale !== defaultLocale() && t.contentUpdatedAt && source.getTime() - t.contentUpdatedAt.getTime() > 1000).map((t) => t.locale as Locale);
}

/** Çeviriyi gözden geçirildi sayar: değişmese de kaynağıyla güncel kabul edilir. */
export function markTranslationFresh(postId: number, locale: Locale) {
  db.update(postTranslations).set({ contentUpdatedAt: new Date() }).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).run();
}

/** Yazı düzenleyicisinin açılış durumu; kayıttan sonra da aynı biçimde döner. */
export function postSnapshot(id: number | null): PostSnapshot | null {
  if (id === null) return { id: null, status: 'draft', publishedAt: '', updatedAt: null, commentsOpen: getSettings().commentsDefault !== 'off', featured: false, categoryId: null, wordGoal: null, review: reviewsOn() ? blankReview() : null, announce: announceDefault(), syndicate: false, shares: [], seoNoindex: false, notified: false, previewToken: null, cover: null, socialImage: null, drafts: {}, deletedAt: null, announceAfter: null, autosave: null, stale: [] };
  const post = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!post) return null;
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all();
  const drafts: Record<Locale, PostDraft> = {};
  for (const t of trs) {
    drafts[t.locale] = { title: t.title, slug: t.slug, excerpt: t.excerpt ?? '', body: t.body, tags: t.tags.join(', '), series: t.series ?? '', newsletterNote: t.newsletterNote ?? '', seoTitle: t.seoTitle ?? '', seoDescription: t.seoDescription ?? '', focusKeyword: t.focusKeyword ?? '', canonicalUrl: t.canonicalUrl ?? '', socialTitle: t.socialTitle ?? '', socialDescription: t.socialDescription ?? '', summary: t.summary ?? '', reviewItem: t.review?.item ?? '', reviewVerdict: t.review?.verdict ?? '', reviewPros: (t.review?.pros ?? []).join('\n'), reviewCons: (t.review?.cons ?? []).join('\n'), reviewUpdates: JSON.stringify(t.review?.updates ?? []) };
  }
  const cover = post.coverImageId ? db.select().from(images).where(eq(images.id, post.coverImageId)).get() : null;
  const social = post.socialImageId ? db.select().from(images).where(eq(images.id, post.socialImageId)).get() : null;
  const autosave = db.select().from(postAutosaves).where(eq(postAutosaves.postId, id)).get();
  // Haftalık özette bekleyen yazı duyurulmuş sayılmaz: özet gidene kadar iptal edilebilir.
  const digest = pendingDigest();
  const queued = Boolean(digest?.postIds.includes(post.id));
  const eligible = post.status === 'published' && post.announce && post.publishedAt && !post.notifiedAt;
  const review = storedReview(post.id);
  const ready = post.publishedAt ? new Date(Math.max(post.publishedAt.getTime(), post.updatedAt.getTime() + ANNOUNCE_GRACE_MS)) : null;
  return {
    id: post.id,
    status: post.status,
    publishedAt: post.publishedAt ? toInputDate(post.publishedAt, true) : '',
    updatedAt: post.updatedAt.toISOString(),
    commentsOpen: post.commentsOpen,
    featured: post.featured,
    categoryId: post.categoryId,
    review: !reviewsOn() ? null : review ? { on: true, categoryId: review.categoryId, rating: review.rating, scores: review.scores, creator: review.creator ?? '', url: review.url ?? '', disclosure: review.disclosure ?? '', badge: review.badge ?? null, facts: review.facts ?? {}, links: review.links ?? [], history: review.history ?? [] } : blankReview(),
    announce: post.announce,
    syndicate: post.syndicate,
    shares: sharesOf(post),
    seoNoindex: post.seoNoindex,
    notified: Boolean(post.notifiedAt) && !queued,
    previewToken: post.previewToken,
    wordGoal: post.wordGoal,
    cover: cover ? { id: cover.id, url: imageUrl(cover, 960), alt: cover.alt ?? '' } : null,
    socialImage: social ? { id: social.id, url: imageUrl(social, 960), alt: social.alt ?? '' } : null,
    drafts,
    deletedAt: post.deletedAt ? post.deletedAt.toISOString() : null,
    announceAfter: queued && post.announce
      ? digestSlotFor(digest!.createdAt).toISOString()
      : eligible && ready
        ? (newsletterMode() !== 'each' ? digestSlotFor(ready) : ready).toISOString()
        : null,
    autosave: autosave && autosave.updatedAt > post.updatedAt ? { at: autosave.updatedAt.toISOString(), data: autosave.data } : null,
    stale: staleLocales(trs),
  };
}
