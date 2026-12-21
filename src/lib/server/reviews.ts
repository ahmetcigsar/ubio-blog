// İncelemeler (Reviews modülü). Bir inceleme, `post_reviews` tablosunda satırı olan bir yazıdır: puanı, inceleme kategorisi,
// ölçüt puanları ve incelenen şeyin bilgileri o satırda; dile göre metinleri (incelenen şeyin adı, kısa hüküm, artılar,
// eksiler) yazının o dildeki çeviri satırındadır. Modül kapalıyken satırlar durur ama hiçbir yerde okunmaz: incelemeler
// sıradan yazı olarak görünür.
//
// İnceleme kategorileri yazı kategorilerinden bağımsızdır ve iki seviyelidir (Film → Bilim kurgu). Tür ve ölçütler üst
// kategoride tanımlanır, alt kategoriler devralır. Sitedeki adres /incelemeler/<üst>/<alt> · /en/reviews/<top>/<sub>.
import { panelLocale, pt } from '../pt';
import { displayName } from '../locale';
import { UserError } from './http';
import { and, asc, count, eq, inArray, isNotNull, isNull, sum } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import type { ReviewCriterion, ReviewDisclosure, ReviewKind, ReviewText } from '../../db/schema';
import { slugify } from '../format';
import { allLanguages, cleanI18n, defaultLocale, encodeSegment, fallbacks, intlTag, localized, own, path, t, type Locale } from '../i18n';
import { cleanItemSeo, type ItemSeo } from '../item-seo';
import { noteLines, ratingMax, ratingText, REVIEW_DISCLOSURES, REVIEW_KINDS, REVIEW_LIMITS, validRating, type ReviewScale } from '../reviews';
import { listPosts, type PostRow } from './content';
import { FormError, s } from './form-helpers';
import { moduleOn, moduleState } from './modules';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo } from './redirects';

const { reviewCategories, postReviews, posts, postTranslations, reviewVotes } = schema;

export type ReviewCategory = typeof reviewCategories.$inferSelect;
export type ReviewRow = typeof postReviews.$inferSelect;
type Slugged = Pick<ReviewCategory, 'slug' | 'i18n'>;
type Placed = Slugged & Pick<ReviewCategory, 'parentId'>;

// --- Modülün durumu ve ayarları ---

export const reviewsOn = () => moduleOn('reviews');
/** Puanın gösterimi: beş yıldız ya da 10 üzerinden (Modüller → İncelemeler). */
export const reviewScale = (): ReviewScale => (moduleState('reviews').settings.scale === 'ten' ? 'ten' : 'stars');
/** İnceleme kutusunun yazıdaki yeri. */
export const reviewBoxPlace = (): 'top' | 'bottom' => (moduleState('reviews').settings.box === 'bottom' ? 'bottom' : 'top');
/** Okuyucular da puan verebilir mi (Modüller → İncelemeler → "Okuyucular da puan versin"; kapalı başlar). */
export const readerRatingsOn = () => reviewsOn() && moduleState('reviews').settings.readers === true;

// --- Kategoriler ---

// Kategoriler ve inceleme satırları her liste sayfasında gerekir: veri değişene kadar bellekte tutulur. Damgaya bağlı olduğu
// için dışarıdan gelen değişiklikte de (yedekten dönüş, varsayılan dil değişikliği) kendiliğinden tazelenir.
const categoryCache = new Map<string, { stamp: string; at: number; value: ReviewCategory[] }>();
/** Bütün kategoriler (üst ve alt), panelde verilen sırayla. */
export const listReviewCategories = (): ReviewCategory[] =>
  memo(categoryCache, 'all', () => db.select().from(reviewCategories).orderBy(asc(reviewCategories.position), asc(reviewCategories.id)).all());
export const getReviewCategory = (id: number | null | undefined) => (id ? listReviewCategories().find((c) => c.id === id) ?? null : null);
export const topReviewCategories = () => listReviewCategories().filter((c) => !c.parentId);
export const reviewSubcategories = (id: number) => listReviewCategories().filter((c) => c.parentId === id);
const parentOf = (c: Pick<ReviewCategory, 'parentId'>) => getReviewCategory(c.parentId);
/** Kategorinin üst kategorisi; kendisi üstse kendisi. Tür ve ölçütler buradan okunur. */
export const reviewRootOf = (c: ReviewCategory) => parentOf(c) ?? c;
/** Kategorinin kendisi ve alt kategorileri: üst kategorinin sayfası hepsinin incelemelerini listeler. */
const branchIds = (id: number) => [id, ...reviewSubcategories(id).map((c) => c.id)];

export const reviewCategorySlug = (c: Slugged, locale: Locale) => localized(c, 'slug', locale) || c.slug;
export const reviewCategoryTitle = (c: Pick<ReviewCategory, 'title' | 'i18n'>, locale: Locale) => localized(c, 'title', locale);
export const reviewCategoryIntro = (c: Pick<ReviewCategory, 'intro' | 'i18n'>, locale: Locale) => localized(c, 'intro', locale) || null;

/** Kategori sayfası: /incelemeler/film · /incelemeler/film/bilim-kurgu */
export function reviewCategoryPath(locale: Locale, c: Placed) {
  const parent = parentOf(c);
  return `${path(locale, 'reviews')}/${[...(parent ? [parent] : []), c].map((x) => encodeSegment(reviewCategorySlug(x, locale))).join('/')}`;
}
/** Bütün incelemelerin akışı ve bir üst kategorinin akışı (alt kategorilerinin incelemeleriyle). */
export const reviewsFeedPath = (locale: Locale) => `${path(locale, 'reviews')}/rss.xml`;
export const reviewCategoryFeedPath = (locale: Locale, c: ReviewCategory) => `${reviewCategoryPath(locale, reviewRootOf(c))}/rss.xml`;

/** Adres parçalarından kategori: ['film'] ya da ['film', 'bilim-kurgu']. */
export function reviewCategoryBySlugs(locale: Locale, slugs: string[]) {
  if (slugs.length < 1 || slugs.length > 2) return null;
  const top = topReviewCategories().find((c) => reviewCategorySlug(c, locale) === slugs[0]);
  if (!top || slugs.length === 1) return top ?? null;
  return reviewSubcategories(top.id).find((c) => reviewCategorySlug(c, locale) === slugs[1]) ?? null;
}

/** Ölçütün bir dildeki adı; o dilde yoksa yedek dillere, o da yoksa yazılmış ilk ada düşer. */
export const criterionName = (c: ReviewCriterion, locale: Locale) =>
  fallbacks(locale).map((l) => c.names[l]).find((v) => v?.trim()) ?? Object.values(c.names).find((v) => v.trim()) ?? '';

/** Kategori sayfasının SEO alanları (SEO → Toplu düzenleme → Sayfalar). */
export function saveReviewCategorySeo(id: number, seo: ItemSeo) {
  db.update(reviewCategories).set({ seo: cleanItemSeo(seo) }).where(eq(reviewCategories.id, id)).run();
}

/** Panelin İncelemeler sayfasının satırları: her üst kategori, ardından alt kategorileri. `count` kategorinin kendi
 *  incelemeleri (taslaklar dahil), `total` alt kategorileriyle birlikte. */
export function reviewCategoryRows() {
  const counts = new Map(db.select({ id: postReviews.categoryId, n: count() }).from(postReviews).where(isNotNull(postReviews.categoryId)).groupBy(postReviews.categoryId).all().map((r) => [r.id!, r.n]));
  const row = (c: ReviewCategory) => ({
    ...c, createdAt: undefined,
    count: counts.get(c.id) ?? 0,
    total: branchIds(c.id).reduce((n, id) => n + (counts.get(id) ?? 0), 0),
    path: reviewCategoryPath(defaultLocale(), c),
  });
  return topReviewCategories().flatMap((top) => [row(top), ...reviewSubcategories(top.id).map(row)]);
}
export type ReviewCategoryRow = ReturnType<typeof reviewCategoryRows>[number];

/** Yazı düzenleyicisinin seçim listesi: üst kategoriler ve alt kategorileri; tür ve ölçütler üst kategoriden. */
export function reviewCategoryOptions() {
  const locale = defaultLocale();
  return listReviewCategories().map((c) => {
    const root = reviewRootOf(c);
    return { id: c.id, parentId: c.parentId, title: c.title, kind: root.kind, criteria: root.criteria.map((x) => ({ id: x.id, name: criterionName(x, locale) })) };
  });
}
export type ReviewCategoryOption = ReturnType<typeof reviewCategoryOptions>[number];

export class ReviewError extends UserError {}

type Fields = 'title' | 'slug' | 'intro';
export interface ReviewCategoryInput {
  title: string;
  slug?: string;
  intro?: string;
  /** Üst kategori; boşsa kategori üst seviyededir. */
  parentId?: number | null;
  kind?: string;
  /** [{ id?, names: { tr: 'Senaryo', en: 'Writing' } }] */
  criteria?: unknown;
  i18n?: Record<Locale, Partial<Record<Fields, string>>>;
}

function cleanCriteria(input: unknown, before: ReviewCriterion[]): ReviewCriterion[] {
  const known = new Set(allLanguages().map((l) => l.code));
  const used = new Set<string>();
  const out: ReviewCriterion[] = [];
  for (const raw of Array.isArray(input) ? input : []) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as { id?: unknown; names?: unknown };
    const names = Object.fromEntries(
      Object.entries(o.names && typeof o.names === 'object' ? (o.names as Record<string, unknown>) : {})
        .flatMap(([code, v]) => (known.has(code) && typeof v === 'string' && v.trim() ? [[code, v.trim().slice(0, REVIEW_LIMITS.criterion)]] : [])),
    );
    if (!Object.keys(names).length) continue;
    // Kimlik kalıcıdır: var olan ölçüt kendi kimliğini korur (puanlar ona bağlıdır), yenisine rastgele kimlik verilir.
    let id = typeof o.id === 'string' && before.some((c) => c.id === o.id) && !used.has(o.id) ? o.id : '';
    while (!id || used.has(id)) id = crypto.randomUUID().replaceAll('-', '').slice(0, 8);
    used.add(id);
    out.push({ id, names });
    if (out.length === REVIEW_LIMITS.criteria) break;
  }
  return out;
}

function checkSlug(locale: Locale, slug: string, parentId: number | null, id: number | null) {
  const where = displayName(locale, panelLocale());
  if (!slug) throw new ReviewError(pt('The {where} address cannot be empty.', { where }));
  // Akışın adresi (/incelemeler/rss.xml) kategori adresi olamaz; slugify noktayı attığı için ayrıca denetlenmez.
  const clash = listReviewCategories().find((c) => c.id !== id && (c.parentId ?? null) === parentId && reviewCategorySlug(c, locale) === slug);
  if (clash) throw new ReviewError(pt('The address “{slug}” is used by the category “{title}” ({locale}).', { slug, title: clash.title, locale: locale.toUpperCase() }));
}

/** Kategorinin ve alt kategorilerinin her dildeki adresi (`kimlik:dil` → adres): adres değişince yönlendirme için. */
function pathsOf(id: number) {
  const out = new Map<string, string>();
  for (const cid of branchIds(id)) {
    const c = getReviewCategory(cid);
    if (c) for (const { code } of allLanguages()) out.set(`${cid}:${code}`, reviewCategoryPath(code, c));
  }
  return out;
}

export function saveReviewCategory(input: ReviewCategoryInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const existing = id ? getReviewCategory(id) : null;
  if (id && !existing) throw new ReviewError(pt('Category not found.'));
  const title = clean(input.title, 80);
  if (!title) throw new ReviewError(pt('Give the category a name.'));

  const parentId = input.parentId === undefined ? (existing?.parentId ?? null) : Number(input.parentId) || null;
  if (parentId) {
    const parent = getReviewCategory(parentId);
    if (!parent || parent.parentId || parentId === id) throw new ReviewError(pt('Choose a top-level category as the parent.'));
    if (existing && reviewSubcategories(existing.id).length) throw new ReviewError(pt('A category that has subcategories cannot become a subcategory itself.'));
  }
  const slug = slugify(clean(input.slug, 60), 60) || existing?.slug || slugify(title, 60);
  const i18n = cleanI18n(input.i18n, { title: 80, slug: 60, intro: 300 }, existing?.i18n);
  for (const [code, entry] of Object.entries(i18n)) {
    const own_ = slugify(entry.slug ?? '', 60) || (existing ? own(existing, 'slug', code) : null) || slugify(entry.title ?? '', 60);
    if (own_) entry.slug = own_;
    else delete entry.slug;
  }
  const values = {
    parentId, title, slug, intro: clean(input.intro, 300) || null, i18n,
    // Tür ve ölçütler üst kategorinindir; alt kategori devralır.
    kind: (parentId ? 'Thing' : REVIEW_KINDS.find((k) => k.value === input.kind)?.value ?? existing?.kind ?? 'Thing') as ReviewKind,
    criteria: parentId ? [] : input.criteria === undefined ? (existing?.criteria ?? []) : cleanCriteria(input.criteria, existing?.criteria ?? []),
  };
  for (const l of allLanguages()) checkSlug(l.code, reviewCategorySlug(values, l.code), parentId, id);

  const before = existing ? pathsOf(existing.id) : null;
  const siblings = listReviewCategories().filter((c) => (c.parentId ?? null) === parentId);
  const saved = existing
    ? (db.update(reviewCategories).set(values).where(eq(reviewCategories.id, existing.id)).run(), existing.id)
    : db.insert(reviewCategories).values({ ...values, position: Math.max(-1, ...siblings.map((c) => c.position)) + 1 }).returning({ id: reviewCategories.id }).get().id;

  for (const [key, to] of pathsOf(saved)) {
    // Adres artık gerçek bir sayfa: oradan başka yere giden eski yönlendirme kalmasın.
    dropRedirectsFrom(to);
    const from = before?.get(key);
    if (from && from !== to) addRedirect(from, to);
  }
  return saved;
}

/** Kategori silinir; incelemeleri silinmez. Alt kategorinin incelemeleri üst kategorisine geçer; üst kategori silinirse alt
 *  kategorileri de silinir ve hepsinin incelemeleri kategorisiz kalır. Eski adresler bir üst sayfaya yönlenir. */
export function deleteReviewCategory(id: number) {
  const row = getReviewCategory(id);
  if (!row) return null;
  const ids = branchIds(id);
  const old = pathsOf(id);
  const up = Object.fromEntries(allLanguages().map(({ code }) => [code, row.parentId ? reviewCategoryPath(code, getReviewCategory(row.parentId)!) : path(code, 'reviews')]));
  db.transaction((tx) => {
    tx.update(postReviews).set({ categoryId: row.parentId ?? null }).where(inArray(postReviews.categoryId, ids)).run();
    // Önce alt kategoriler: göçlerde ve Cloudflare'de yabancı anahtar zincirine güvenilmez.
    if (ids.length > 1) tx.delete(reviewCategories).where(inArray(reviewCategories.id, ids.slice(1))).run();
    tx.delete(reviewCategories).where(eq(reviewCategories.id, id)).run();
  });
  for (const [key, from] of old) {
    dropRedirectsTo(from);
    addRedirect(from, up[key.split(':')[1]!]!);
  }
  return row;
}

/** Sıra: kardeş kategorilerin kimlikleri istenen sırayla verilir. */
export function reorderReviewCategories(ids: unknown) {
  const order = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const known = new Set(listReviewCategories().map((c) => c.id));
  db.transaction((tx) => {
    order.filter((x) => known.has(x)).forEach((cid, position) => tx.update(reviewCategories).set({ position }).where(eq(reviewCategories.id, cid)).run());
  });
}

/** Kategorinin adları, üstten alta (varsayılan dilde): ['Film', 'Bilim kurgu']. Dışa aktarım bunu yazar. */
export function reviewCategoryNames(id: number | null | undefined) {
  const c = getReviewCategory(id);
  return c ? [...(c.parentId ? [getReviewCategory(c.parentId)?.title ?? ''] : []), c.title].filter(Boolean) : [];
}

/** Adları verilen kategoriyi bulur ya da açar (içe aktarma): ilk ad üst kategori, ikincisi onun alt kategorisi. Ad,
 *  varsayılan dildeki başlıkla ya da adresle eşleşir. */
export function ensureReviewCategory(names: string[]): number | null {
  let parentId: number | null = null;
  for (const raw of names.slice(0, 2)) {
    const title = raw.trim().slice(0, 80);
    const slug = slugify(title, 60);
    if (!title || !slug) break;
    const found = listReviewCategories().find((c) => (c.parentId ?? null) === parentId && (c.title.toLocaleLowerCase() === title.toLocaleLowerCase() || c.slug === slug));
    try {
      parentId = found?.id ?? saveReviewCategory({ title, slug, parentId }, null);
    } catch (err) {
      if (err instanceof ReviewError) break;
      throw err;
    }
  }
  return parentId;
}

// --- İnceleme satırları ---

const reviewCache = new Map<string, { stamp: string; at: number; value: Map<number, ReviewRow> }>();
const reviewRows = () => memo(reviewCache, 'all', () => new Map(db.select().from(postReviews).all().map((r) => [r.postId, r])));

/** Yazının kayıtlı inceleme bilgisi, modül kapalıyken de (panel ve dışa aktarım). */
export const storedReview = (postId: number) => reviewRows().get(postId) ?? null;
/** Yazı bir inceleme mi (modül açıkken); değilse null. Sitedeki her gösterim bunu kullanır. */
export const reviewOf = (postId: number) => (reviewsOn() ? storedReview(postId) : null);
/** Yazılar listesinden, ana sayfadan ve ana akıştan çıkarılacak yazılar: "incelemeleri yazıların arasında gösterme"
 *  seçiliyse incelemeler; değilse null. */
export const reviewsOutOfStream = (): { has(id: number): boolean } | null => (reviewsOn() && !moduleState('reviews').settings.inPosts ? reviewRows() : null);

const cleanUrl = (v: string) => {
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    // Aşağıdaki hata.
  }
  throw new FormError(pt('The link of the reviewed item is not valid: enter a full address starting with https://.'));
};

export interface ReviewInput { categoryId?: unknown; rating?: unknown; scores?: unknown; creator?: unknown; url?: unknown; disclosure?: unknown }

/** İnceleme bilgisini yazar. Geçersiz puan boş sayılır; ölçüt puanlarından yalnızca kategorinin ölçütlerine ait olanlar kalır. */
export function saveReview(postId: number, input: ReviewInput) {
  const categoryId = Number(input.categoryId) || null;
  const category = getReviewCategory(categoryId);
  if (categoryId && !category) throw new FormError(pt('Review category not found.'));
  const allowed = new Set(category ? reviewRootOf(category).criteria.map((c) => c.id) : []);
  const scores = Object.fromEntries(
    Object.entries(input.scores && typeof input.scores === 'object' ? (input.scores as Record<string, unknown>) : {}).filter((e): e is [string, number] => allowed.has(e[0]) && validRating(e[1])),
  );
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const values = {
    categoryId,
    rating: validRating(input.rating) ? input.rating : null,
    scores,
    creator: text(input.creator, REVIEW_LIMITS.creator) || null,
    url: cleanUrl(text(input.url, REVIEW_LIMITS.url)),
    disclosure: (REVIEW_DISCLOSURES.find((d) => d.value === input.disclosure)?.value ?? null) as ReviewDisclosure | null,
  };
  db.insert(postReviews).values({ postId, ...values }).onConflictDoUpdate({ target: postReviews.postId, set: values }).run();
}

/** Yazı artık inceleme değil: satırı silinir (dile göre metinleri çeviri satırlarında kalır). */
export const dropReview = (postId: number) => void db.delete(postReviews).where(eq(postReviews.postId, postId)).run();

/** Yazı kaydında (bkz. admin → savePost): düzenleyici inceleme alanlarını yalnızca modül açıkken gönderir. Formda `review`
 *  alanı yoksa (modül kapalı, eski istemci) yazının inceleme bilgisine dokunulmaz. */
export function saveReviewFromForm(postId: number, form: FormData) {
  if (!form.has('review') || !reviewsOn()) return;
  if (form.get('review') !== 'on') return dropReview(postId);
  let scores: unknown = {};
  try {
    scores = JSON.parse(s(form, 'reviewScores', 2000) || '{}');
  } catch {
    // Bozuk değer: ölçüt puanı yok sayılır.
  }
  const rating = s(form, 'reviewRating', 4);
  saveReview(postId, { categoryId: s(form, 'reviewCategoryId', 12), rating: rating ? Number(rating) : null, scores, creator: s(form, 'reviewCreator'), url: s(form, 'reviewUrl'), disclosure: s(form, 'reviewDisclosure', 20) });
}

/** Temizlenmiş inceleme metni; hiçbir alanı dolu değilse null. */
export function cleanReviewText(input: { item?: unknown; verdict?: unknown; pros?: unknown; cons?: unknown } | null | undefined): ReviewText | null {
  const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const lines = (v: unknown) => noteLines(Array.isArray(v) ? v.filter((x) => typeof x === 'string').join('\n') : typeof v === 'string' ? v : '');
  const text: ReviewText = {};
  const item = line(input?.item, REVIEW_LIMITS.item);
  const verdict = line(input?.verdict, REVIEW_LIMITS.verdict);
  const pros = lines(input?.pros);
  const cons = lines(input?.cons);
  if (item) text.item = item;
  if (verdict) text.verdict = verdict;
  if (pros.length) text.pros = pros;
  if (cons.length) text.cons = cons;
  return Object.keys(text).length ? text : null;
}

/** Yazının bir dildeki inceleme metinleri, formdan. Alanlar formda yoksa önceki değer korunur. */
export function reviewTextFromForm(form: FormData, locale: Locale, before: ReviewText | null | undefined): ReviewText | null {
  if (!form.has(`reviewItem_${locale}`)) return before ?? null;
  return cleanReviewText({ item: s(form, `reviewItem_${locale}`), verdict: s(form, `reviewVerdict_${locale}`), pros: s(form, `reviewPros_${locale}`, 4000), cons: s(form, `reviewCons_${locale}`, 4000) });
}

// --- Okuyucu puanları ---

const voteCache = new Map<string, { stamp: string; at: number; value: Map<number, { sum: number; votes: number }> }>();
const voteTotals = () =>
  memo(voteCache, 'all', () => new Map(
    db.select({ postId: reviewVotes.postId, sum: sum(reviewVotes.rating), votes: count() }).from(reviewVotes).groupBy(reviewVotes.postId).all()
      .map((r) => [r.postId, { sum: Number(r.sum) || 0, votes: r.votes }]),
  ));

/** Bir incelemenin okuyucu puanı: ortalama (1–10, ondalıklı) ve puan sayısı; puan yoksa ortalama null. */
export function readerStats(postId: number): { average: number | null; votes: number } {
  const t = voteTotals().get(postId);
  return t && t.votes ? { average: t.sum / t.votes, votes: t.votes } : { average: null, votes: 0 };
}

/** Panel özeti: toplam okuyucu puanı ve puan alan inceleme sayısı. */
export function readerTotals() {
  const all = [...voteTotals().values()];
  return { votes: all.reduce((n, x) => n + x.votes, 0), posts: all.length };
}

/** Okuyucunun puanını yazar; aynı kişi (IP özeti) puanını değiştirirse yenisi geçer. Yalnızca modül ve okuyucu puanı
 *  açıkken, yayımlanmış bir incelemeye. */
export function saveReaderVote(postId: number, rating: unknown, voter: string): { average: number | null; votes: number } | null {
  if (!readerRatingsOn() || !validRating(rating) || !reviewOf(postId)) return null;
  const post = db.select({ status: posts.status, publishedAt: posts.publishedAt, deletedAt: posts.deletedAt }).from(posts).where(eq(posts.id, postId)).get();
  if (!post || post.deletedAt || post.status !== 'published' || !post.publishedAt || post.publishedAt.getTime() > Date.now()) return null;
  const mine = db.select({ id: reviewVotes.id }).from(reviewVotes).where(and(eq(reviewVotes.postId, postId), eq(reviewVotes.voter, voter))).get();
  if (mine) db.update(reviewVotes).set({ rating, createdAt: new Date() }).where(eq(reviewVotes.id, mine.id)).run();
  else db.insert(reviewVotes).values({ postId, rating, voter }).run();
  return readerStats(postId);
}

// --- Paneldeki özet ---

/** Panelin İncelemeler sayfasındaki özet: sayılar, puan dağılımı, eksiği olan ve son düzenlenen incelemeler. Çöpteki
 *  yazılar sayılmaz. Metinler (ad, hüküm) varsayılan dildendir; o dilde çevirisi olmayan yazıda ilk çevirisinden. */
export function reviewOverview() {
  const main = defaultLocale();
  const rows = db
    .select({ id: posts.id, status: posts.status, publishedAt: posts.publishedAt, updatedAt: posts.updatedAt, rating: postReviews.rating, categoryId: postReviews.categoryId, scores: postReviews.scores })
    .from(postReviews)
    .innerJoin(posts, eq(posts.id, postReviews.postId))
    .where(isNull(posts.deletedAt))
    .all();
  const texts = new Map<number, { title: string; review: ReviewText | null; locale: Locale }>();
  for (const t of db.select({ postId: postTranslations.postId, locale: postTranslations.locale, title: postTranslations.title, review: postTranslations.review }).from(postTranslations).innerJoin(postReviews, eq(postReviews.postId, postTranslations.postId)).all())
    if (!texts.has(t.postId) || t.locale === main) texts.set(t.postId, t);
  const now = Date.now();
  const items = rows.map((r) => {
    const t = texts.get(r.id);
    const category = getReviewCategory(r.categoryId);
    const root = category ? reviewRootOf(category) : null;
    const missing: ('rating' | 'category' | 'verdict' | 'criteria')[] = [];
    if (!r.rating) missing.push('rating');
    if (!category) missing.push('category');
    if (!t?.review?.verdict) missing.push('verdict');
    if (root?.criteria.some((c) => !validRating(r.scores[c.id]))) missing.push('criteria');
    const state = r.status === 'draft' ? 'draft' : r.publishedAt && r.publishedAt.getTime() > now ? 'scheduled' : 'published';
    return {
      id: r.id, state: state as 'draft' | 'scheduled' | 'published', rating: r.rating, updatedAt: r.updatedAt,
      title: t?.title ?? '', item: t?.review?.item ?? null,
      category: category ? [root && root.id !== category.id ? root.title : null, category.title].filter(Boolean).join(' › ') : null,
      missing,
    };
  });
  const live = items.filter((x) => x.state === 'published');
  const rated = live.filter((x) => x.rating);
  // Dağılım beş dilimdir: beş yıldızda her yıldız, 10 üzerinden 1–2, 3–4… (puan 1–10 saklanır).
  const buckets = [0, 0, 0, 0, 0];
  for (const x of rated) buckets[Math.ceil(x.rating! / 2) - 1]!++;
  return {
    total: items.length,
    published: live.length,
    drafts: items.length - live.length,
    average: rated.length ? rated.reduce((n, x) => n + x.rating!, 0) / rated.length : null,
    buckets,
    missing: items.filter((x) => x.missing.length).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
    recent: [...items].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, 6),
  };
}
export type ReviewOverview = ReturnType<typeof reviewOverview>;

// --- Sitede ---

export type ReviewedPost = PostRow & { review: ReviewRow };

/** Bir dilde yayımlanmış incelemeler. `category`: o kategori ve alt kategorileri. `sort`: tarih (varsayılan) ya da puan. */
export function listReviews(locale: Locale, opts: { category?: number; sort?: 'date' | 'rating'; limit?: number } = {}): ReviewedPost[] {
  if (!reviewsOn()) return [];
  const map = reviewRows();
  const branch = opts.category ? new Set(branchIds(opts.category)) : null;
  const rows = listPosts(locale).flatMap((r) => {
    const review = map.get(r.post.id);
    return review && (!branch || (review.categoryId !== null && branch.has(review.categoryId))) ? [{ ...r, review }] : [];
  });
  if (opts.sort === 'rating') rows.sort((a, b) => (b.review.rating ?? 0) - (a.review.rating ?? 0) || b.post.publishedAt!.getTime() - a.post.publishedAt!.getTime());
  return opts.limit ? rows.slice(0, opts.limit) : rows;
}

/** Yazının sonundaki "benzer incelemeler": önce aynı alt kategoriden, sonra aynı üst kategorinin diğerlerinden, en yeniden
 *  eskiye. Kategorisiz incelemede boştur. */
export function relatedReviews(locale: Locale, postId: number, limit = 3): ReviewedPost[] {
  const category = getReviewCategory(reviewOf(postId)?.categoryId);
  if (!category) return [];
  const all = listReviews(locale, { category: reviewRootOf(category).id }).filter((r) => r.post.id !== postId);
  return [...all.filter((r) => r.review.categoryId === category.id), ...all.filter((r) => r.review.categoryId !== category.id)].slice(0, limit);
}

/** Okuyucu puanının sitede yazılışı: "3,8 / 5 · 12 okuyucu puanı" ya da henüz yoksa davet. */
export function readerSummary(locale: Locale, stats: { average: number | null; votes: number }) {
  const d = t(locale);
  const scale = reviewScale();
  if (!stats.average) return d.review.noReaders;
  const avg = (scale === 'ten' ? stats.average : stats.average / 2).toLocaleString(intlTag(locale), { maximumFractionDigits: 1 });
  return d.review.readerSummary({ avg, max: ratingMax(scale), n: stats.votes });
}

/** Bir dilde incelemesi olan kategoriler: kategori kimliği → inceleme sayısı (üst kategoride alt kategorileriyle). */
export function reviewCounts(locale: Locale) {
  const counts = new Map<number, number>();
  for (const { review } of listReviews(locale)) {
    const c = getReviewCategory(review.categoryId);
    if (!c) continue;
    counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
    if (c.parentId) counts.set(c.parentId, (counts.get(c.parentId) ?? 0) + 1);
  }
  return counts;
}

/** İncelemenin sitede gösterilen hâli. */
export interface ReviewView {
  /** 1–10; puan verilmemişse null. */
  rating: number | null;
  /** Ölçekteki metni ("4,5" ya da "9") ve ölçeğin üst sınırı (5 ya da 10). */
  ratingText: string | null;
  max: number;
  scale: ReviewScale;
  /** İncelenen şeyin adı; yazılmamışsa yazının başlığı. */
  item: string;
  verdict: string | null;
  pros: string[];
  cons: string[];
  /** Kategori yolu: üst kategori, varsa alt kategori. */
  categories: { name: string; path: string }[];
  criteria: { name: string; score: number; text: string }[];
  creator: string | null;
  url: string | null;
  disclosure: ReviewDisclosure | null;
  kind: ReviewKind;
  postId: number;
  /** Okuyucu puanı (açıksa): ortalama 1–10 ve puan sayısı; kapalıysa null. */
  readers: { average: number | null; votes: number } | null;
}

/** Yazı listelerindeki yıldızlar için: yazı puanı olan bir incelemeyse puanı ve ölçekteki yazılışı; değilse null. */
export function reviewStars(locale: Locale, postId: number): { rating: number; text: string; max: number } | null {
  const rating = reviewOf(postId)?.rating;
  if (!rating) return null;
  const scale = reviewScale();
  return { rating, text: ratingText(rating, scale, intlTag(locale)), max: ratingMax(scale) };
}

// İncelenen şeyin adı çoğu zaman her dilde aynıdır: çeviride yazılmamışsa varsayılan dildeki ad kullanılır.
const defaultItem = (postId: number) => listPosts(defaultLocale()).find((r) => r.post.id === postId)?.tr.review?.item;

export function reviewView(locale: Locale, row: { post: { id: number }; tr: { title: string; review: ReviewText | null } }, review: ReviewRow | null = reviewOf(row.post.id)): ReviewView | null {
  if (!review) return null;
  const scale = reviewScale();
  const tag = intlTag(locale);
  const category = getReviewCategory(review.categoryId);
  const root = category ? reviewRootOf(category) : null;
  const text = row.tr.review ?? {};
  return {
    rating: review.rating,
    ratingText: review.rating ? ratingText(review.rating, scale, tag) : null,
    max: ratingMax(scale),
    scale,
    item: text.item || (locale === defaultLocale() ? undefined : defaultItem(row.post.id)) || row.tr.title,
    verdict: text.verdict ?? null,
    pros: text.pros ?? [],
    cons: text.cons ?? [],
    categories: category ? [...(root && root.id !== category.id ? [root] : []), category].map((c) => ({ name: reviewCategoryTitle(c, locale), path: reviewCategoryPath(locale, c) })) : [],
    criteria: (root?.criteria ?? []).flatMap((c) => {
      const score = review.scores[c.id];
      return validRating(score) ? [{ name: criterionName(c, locale), score, text: ratingText(score, scale, tag) }] : [];
    }),
    creator: review.creator,
    url: review.url,
    disclosure: review.disclosure,
    kind: root?.kind ?? 'Thing',
    postId: row.post.id,
    readers: readerRatingsOn() ? readerStats(row.post.id) : null,
  };
}
