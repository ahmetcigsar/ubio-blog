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
import type { ReviewCollectionRule, ReviewCriterion, ReviewDisclosure, ReviewKind, ReviewText } from '../../db/schema';
import { slugify } from '../format';
import { allLanguages, cleanI18n, defaultLocale, encodeSegment, fallbacks, intlTag, localized, own, path, t, type Locale } from '../i18n';
import { cleanItemSeo, type ItemSeo } from '../item-seo';
import {
  badgeFor, cleanFacts, cleanLinks, isScale, levelFor, noteLines, parseBadges, parseLevels, ratingMax, ratingSuffix, ratingText, ratingTone, REVIEW_DISCLOSURES, REVIEW_FACTS,
  REVIEW_KINDS, REVIEW_LIMITS, validRating, type RatingIcon, type ReviewConfig, type ReviewLink, type ReviewScale,
} from '../reviews';
import { formatDate } from '../format';
import { listPosts, type PostRow } from './content';
import { FormError, s } from './form-helpers';
import { moduleOn, moduleState } from './modules';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo } from './redirects';

const { reviewCategories, reviewCollections, postReviews, posts, postTranslations, reviewVotes } = schema;

export type ReviewCategory = typeof reviewCategories.$inferSelect;
export type ReviewRow = typeof postReviews.$inferSelect;
type Slugged = Pick<ReviewCategory, 'slug' | 'i18n'>;
type Placed = Slugged & Pick<ReviewCategory, 'parentId'>;

// --- Modülün durumu ve ayarları ---

export const reviewsOn = () => moduleOn('reviews');
/** Modülün ayarları (Modüller → İncelemeler): puanın gösterimi, görünüm, listeler, okuyucular. */
export const reviewLook = () => moduleState('reviews').settings;
/** Puanın sitedeki gösterimi; bir kategori kendi ölçeğini seçmiş olabilir (bkz. scaleOf). */
export const reviewScale = (): ReviewScale => (isScale(reviewLook().scale) ? (reviewLook().scale as ReviewScale) : 'stars');
/** Beş yıldızda yarım yıldız kapalıysa puan tam yıldızla verilir ve gösterilir. */
export const wholeStars = (scale: ReviewScale) => scale === 'stars' && reviewLook().half === false;
/** Puanın simgesi ve (seçildiyse) emoji. */
export function ratingIcon(): { icon: RatingIcon; emoji: string } {
  const s = reviewLook();
  const icon = (['star', 'heart', 'dot', 'square', 'bar', 'emoji', 'none'] as const).find((x) => x === s.icon) ?? 'star';
  const emoji = [...new Intl.Segmenter().segment(String(s.emoji ?? '').trim())][0]?.segment ?? '';
  return icon === 'emoji' && !emoji ? { icon: 'star', emoji: '' } : { icon, emoji };
}
/** İnceleme kutusunun yazıdaki yeri: önce, sonra ya da geniş ekranda yanında. */
export const reviewBoxPlace = (): 'top' | 'bottom' | 'side' => (reviewLook().box === 'bottom' ? 'bottom' : reviewLook().box === 'side' ? 'side' : 'top');
/** Dile göre ayar metni: o dilde yoksa yedek dillere düşer. */
const localSetting = (v: unknown, locale: Locale) => {
  const o = v && typeof v === 'object' ? (v as Record<string, string>) : {};
  return fallbacks(locale).map((l) => o[l]).find((x) => x?.trim()) ?? '';
};
/** Hüküm rozetleri ve puan düzeylerinin adları, bir dilde. */
export const reviewBadges = (locale: Locale) => parseBadges(localSetting(reviewLook().badges, locale));
export const reviewLevels = (locale: Locale) => parseLevels(localSetting(reviewLook().levels, locale));
/** Yazı düzenleyicisine giden ayarlar (rozet ve düzey adları varsayılan dilde). */
export function reviewConfig(): ReviewConfig {
  const s = reviewLook();
  const overall = s.overall === 'average' || s.overall === 'manual' ? s.overall : 'both';
  return { scale: reviewScale(), half: s.half !== false, overall, badges: reviewBadges(defaultLocale()), levels: reviewLevels(defaultLocale()) };
}
/** Puana göre renk açıksa puanın tonu; kapalıysa null. */
export const toneOf = (rating: number | null) => (rating && reviewLook().toneByScore ? ratingTone(rating) : null);

/** Sitenin stillerine eklenen renkler (Base.astro): incelemelerin rengi, simgelerin rengi ve kategorilerin renkleri. Renkler
 *  yalnızca #rrggbb olarak kaydedilir; başka bir şey buraya giremez. */
export function reviewCss(): string {
  if (!reviewsOn()) return '';
  const s = reviewLook();
  const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  const out: string[] = [];
  if (hex(s.accent)) out.push(`.c-reviews{--c:${s.accent}}`);
  if (hex(s.starColor)) out.push(`.rating,.rb-score,.rb-r-btns,.rv-icons{--star:${s.starColor}}`);
  return out.join('');
}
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
/** Kategorinin ölçeği: üst kategorinin seçtiği, yoksa modülün. */
export const scaleOf = (c: ReviewCategory | null | undefined): ReviewScale => {
  const own = c ? reviewRootOf(c).scale : null;
  return isScale(own) ? own : reviewScale();
};
/** Bir incelemenin ölçeği (kategorisinden). */
export const postScale = (postId: number) => scaleOf(getReviewCategory(reviewOf(postId)?.categoryId));
/** Kategorinin rengi ve simgesi: alt kategori boş bıraktıysa üst kategorininki. */
export const categoryColor = (c: ReviewCategory | null | undefined) => (c ? c.color ?? reviewRootOf(c).color ?? null : null);
export const categoryIcon = (c: ReviewCategory | null | undefined) => (c ? c.icon ?? reviewRootOf(c).icon ?? null : null);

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
    return {
      id: c.id, parentId: c.parentId, title: c.title, kind: root.kind, scale: scaleOf(c), icon: categoryIcon(c),
      criteria: root.criteria.map((x) => ({ id: x.id, name: criterionName(x, locale), weight: x.weight ?? 1 })),
    };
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
  /** [{ id?, names: { tr: 'Senaryo', en: 'Writing' }, weight? }] */
  criteria?: unknown;
  /** Puanın bu kategorideki gösterimi (yalnızca üst kategori); boş: modülün ayarı. */
  scale?: unknown;
  /** #rrggbb ya da boş; bir emoji ya da boş. */
  color?: unknown;
  icon?: unknown;
  i18n?: Record<Locale, Partial<Record<Fields, string>>>;
}

function cleanCriteria(input: unknown, before: ReviewCriterion[]): ReviewCriterion[] {
  const known = new Set(allLanguages().map((l) => l.code));
  const used = new Set<string>();
  const out: ReviewCriterion[] = [];
  for (const raw of Array.isArray(input) ? input : []) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as { id?: unknown; names?: unknown; weight?: unknown };
    const names = Object.fromEntries(
      Object.entries(o.names && typeof o.names === 'object' ? (o.names as Record<string, unknown>) : {})
        .flatMap(([code, v]) => (known.has(code) && typeof v === 'string' && v.trim() ? [[code, v.trim().slice(0, REVIEW_LIMITS.criterion)]] : [])),
    );
    if (!Object.keys(names).length) continue;
    // Kimlik kalıcıdır: var olan ölçüt kendi kimliğini korur (puanlar ona bağlıdır), yenisine rastgele kimlik verilir.
    let id = typeof o.id === 'string' && before.some((c) => c.id === o.id) && !used.has(o.id) ? o.id : '';
    while (!id || used.has(id)) id = crypto.randomUUID().replaceAll('-', '').slice(0, 8);
    used.add(id);
    const weight = Math.round(Number(o.weight));
    out.push({ id, names, ...(Number.isFinite(weight) && weight > 1 ? { weight: Math.min(100, weight) } : {}) });
    if (out.length === REVIEW_LIMITS.criteria) break;
  }
  return out;
}

/** Kategori simgesi: tek bir emoji ya da işaret (harf ve rakam değil); geçersizse boş. */
function cleanIcon(v: unknown) {
  const first = typeof v === 'string' ? [...new Intl.Segmenter().segment(v.trim())][0]?.segment ?? '' : '';
  return first && /\p{Extended_Pictographic}|\p{So}/u.test(first) ? first : null;
}

function checkSlug(locale: Locale, slug: string, parentId: number | null, id: number | null) {
  const where = displayName(locale, panelLocale());
  if (!slug) throw new ReviewError(pt('The {where} address cannot be empty.', { where }));
  // Akışın adresi (/incelemeler/rss.xml) kategori adresi olamaz; slugify noktayı attığı için ayrıca denetlenmez.
  const clash = listReviewCategories().find((c) => c.id !== id && (c.parentId ?? null) === parentId && reviewCategorySlug(c, locale) === slug);
  if (clash) throw new ReviewError(pt('The address “{slug}” is used by the category “{title}” ({locale}).', { slug, title: clash.title, locale: locale.toUpperCase() }));
  // Üst kategoriler ve derlemeler aynı adres düzeyindedir (/incelemeler/<adres>).
  const taken = parentId ? null : listReviewCollections().find((c) => collectionSlug(c, locale) === slug);
  if (taken) throw new ReviewError(pt('The address “{slug}” is used by the collection “{title}” ({locale}).', { slug, title: taken.title, locale: locale.toUpperCase() }));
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
    scale: parentId ? null : input.scale === undefined ? (existing?.scale ?? null) : isScale(input.scale) ? input.scale : null,
    color: input.color === undefined ? (existing?.color ?? null) : typeof input.color === 'string' && /^#[0-9a-f]{6}$/i.test(input.color) ? input.color.toLowerCase() : null,
    icon: input.icon === undefined ? (existing?.icon ?? null) : cleanIcon(input.icon),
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

export interface ReviewInput {
  categoryId?: unknown; rating?: unknown; scores?: unknown; creator?: unknown; url?: unknown; disclosure?: unknown;
  /** Verilmezse önceki değer korunur (içe aktarma, kopya). */
  badge?: unknown; facts?: unknown; links?: unknown;
}

/** Ağırlıklı ölçüt ortalaması (1–10); puanlanmış ölçüt yoksa null. */
export function criteriaAverage(category: ReviewCategory | null, scores: Record<string, number>) {
  const list = category ? reviewRootOf(category).criteria : [];
  let total = 0;
  let sum = 0;
  for (const c of list) {
    const v = scores[c.id];
    if (!validRating(v)) continue;
    total += c.weight ?? 1;
    sum += v * (c.weight ?? 1);
  }
  return total ? Math.min(10, Math.max(1, Math.round(sum / total))) : null;
}

/** İnceleme bilgisini yazar. Geçersiz puan boş sayılır; ölçüt puanlarından yalnızca kategorinin ölçütlerine ait olanlar kalır.
 *  "Genel puan her zaman ölçütlerin ortalaması" seçiliyse ve ölçüt puanı varsa genel puan ortalamadır. Yayımlanmış bir
 *  incelemenin puanı değişince eski puan tarihiyle geçmişe eklenir (sitede "önceki puan" olarak görünebilir). */
export function saveReview(postId: number, input: ReviewInput) {
  const categoryId = Number(input.categoryId) || null;
  const category = getReviewCategory(categoryId);
  if (categoryId && !category) throw new FormError(pt('Review category not found.'));
  const allowed = new Set(category ? reviewRootOf(category).criteria.map((c) => c.id) : []);
  const scores = Object.fromEntries(
    Object.entries(input.scores && typeof input.scores === 'object' ? (input.scores as Record<string, unknown>) : {}).filter((e): e is [string, number] => allowed.has(e[0]) && validRating(e[1])),
  );
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const before = storedReview(postId);
  const average = reviewLook().overall === 'average' ? criteriaAverage(category, scores) : null;
  const rating = average ?? (validRating(input.rating) ? input.rating : null);
  const badge = input.badge === undefined ? (before?.badge ?? null) : input.badge === null || input.badge === '' ? null : Number(input.badge) === 0 ? 0 : validRating(Number(input.badge)) ? Number(input.badge) : null;
  const kind = category ? reviewRootOf(category).kind : 'Thing';
  let history = before?.history ?? [];
  if (before?.rating && before.rating !== rating && isLive(postId)) history = [...history, { rating: before.rating, until: new Date().toISOString().slice(0, 10) }].slice(-10);
  const values = {
    categoryId,
    rating,
    scores,
    creator: text(input.creator, REVIEW_LIMITS.creator) || null,
    url: cleanUrl(text(input.url, REVIEW_LIMITS.url)),
    disclosure: (REVIEW_DISCLOSURES.find((d) => d.value === input.disclosure)?.value ?? null) as ReviewDisclosure | null,
    badge,
    facts: input.facts === undefined ? (before?.facts ?? {}) : cleanFacts(kind, input.facts),
    links: input.links === undefined ? (before?.links ?? []) : cleanLinks(input.links),
    history,
  };
  db.insert(postReviews).values({ postId, ...values }).onConflictDoUpdate({ target: postReviews.postId, set: values }).run();
}

/** Yazı yayında mı (taslak, ileri tarihli ya da çöpte değil). */
function isLive(postId: number) {
  const post = db.select({ status: posts.status, publishedAt: posts.publishedAt, deletedAt: posts.deletedAt }).from(posts).where(eq(posts.id, postId)).get();
  return Boolean(post && !post.deletedAt && post.status === 'published' && post.publishedAt && post.publishedAt.getTime() <= Date.now());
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
  const json = (name: string, fallback: unknown) => {
    if (!form.has(name)) return undefined;
    try {
      return JSON.parse(s(form, name, 6000) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  };
  const rating = s(form, 'reviewRating', 4);
  saveReview(postId, {
    categoryId: s(form, 'reviewCategoryId', 12), rating: rating ? Number(rating) : null, scores, creator: s(form, 'reviewCreator'), url: s(form, 'reviewUrl'), disclosure: s(form, 'reviewDisclosure', 20),
    badge: form.has('reviewBadge') ? s(form, 'reviewBadge', 4) : undefined, facts: json('reviewFacts', {}), links: json('reviewLinks', []),
  });
}

/** Temizlenmiş inceleme metni; hiçbir alanı dolu değilse null. */
export function cleanReviewText(input: { item?: unknown; verdict?: unknown; pros?: unknown; cons?: unknown; updates?: unknown } | null | undefined): ReviewText | null {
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
  const updates = cleanUpdates(input?.updates);
  if (updates.length) text.updates = updates;
  return Object.keys(text).length ? text : null;
}

/** Güncelleme notları: geçerli tarihli ve metinli olanlar, en yeniden eskiye. */
export function cleanUpdates(raw: unknown): { date: string; text: string }[] {
  return (Array.isArray(raw) ? raw : [])
    .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {}))
    .map((x) => ({ date: typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && !Number.isNaN(Date.parse(x.date)) ? x.date : '', text: typeof x.text === 'string' ? x.text.replace(/\s+/g, ' ').trim().slice(0, REVIEW_LIMITS.update) : '' }))
    .filter((x) => x.date && x.text)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, REVIEW_LIMITS.updates);
}

/** Yazının bir dildeki inceleme metinleri, formdan. Alanlar formda yoksa önceki değer korunur. */
export function reviewTextFromForm(form: FormData, locale: Locale, before: ReviewText | null | undefined): ReviewText | null {
  if (!form.has(`reviewItem_${locale}`)) return before ?? null;
  let updates: unknown = before?.updates ?? [];
  if (form.has(`reviewUpdates_${locale}`)) {
    try {
      updates = JSON.parse(s(form, `reviewUpdates_${locale}`, 8000) || '[]');
    } catch {
      // Bozuk değer: önceki notlar kalır.
    }
  }
  return cleanReviewText({ item: s(form, `reviewItem_${locale}`), verdict: s(form, `reviewVerdict_${locale}`), pros: s(form, `reviewPros_${locale}`, 4000), cons: s(form, `reviewCons_${locale}`, 4000), updates });
}

// --- Okuyucu puanları ---

const voteCache = new Map<string, { stamp: string; at: number; value: Map<number, { sum: number; votes: number }> }>();
const voteTotals = () =>
  memo(voteCache, 'all', () => new Map(
    db.select({ postId: reviewVotes.postId, sum: sum(reviewVotes.rating), votes: count() }).from(reviewVotes).groupBy(reviewVotes.postId).all()
      .map((r) => [r.postId, { sum: Number(r.sum) || 0, votes: r.votes }]),
  ));

// Okuyucuların ölçüt puanları: yazı → ölçüt → toplam ve sayı (yalnızca ölçüt puanı veren okuyuculardan).
const criteriaVoteCache = new Map<string, { stamp: string; at: number; value: Map<number, Map<string, { sum: number; n: number }>> }>();
const criteriaVotes = () =>
  memo(criteriaVoteCache, 'all', () => {
    const out = new Map<number, Map<string, { sum: number; n: number }>>();
    for (const r of db.select({ postId: reviewVotes.postId, scores: reviewVotes.scores }).from(reviewVotes).all()) {
      for (const [id, v] of Object.entries(r.scores ?? {})) {
        if (!validRating(v)) continue;
        const m = out.get(r.postId) ?? out.set(r.postId, new Map()).get(r.postId)!;
        const x = m.get(id) ?? { sum: 0, n: 0 };
        m.set(id, { sum: x.sum + v, n: x.n + 1 });
      }
    }
    return out;
  });

export interface ReaderStats { average: number | null; votes: number; /** Ölçüt başına okuyucu ortalaması (1–10). */ criteria: Record<string, number> }
/** Bir incelemenin okuyucu puanı: ortalama (1–10, ondalıklı), puan sayısı ve ölçüt ortalamaları; puan yoksa ortalama null. */
export function readerStats(postId: number): ReaderStats {
  const t = voteTotals().get(postId);
  const criteria = Object.fromEntries([...(criteriaVotes().get(postId) ?? new Map<string, { sum: number; n: number }>())].map(([id, x]) => [id, x.sum / x.n]));
  return t && t.votes ? { average: t.sum / t.votes, votes: t.votes, criteria } : { average: null, votes: 0, criteria: {} };
}
/** Okuyucular ölçütlere de puan verebilir mi. */
export const readerCriteriaOn = () => readerRatingsOn() && reviewLook().readerCriteria === true;

/** Panel özeti: toplam okuyucu puanı ve puan alan inceleme sayısı. */
export function readerTotals() {
  const all = [...voteTotals().values()];
  return { votes: all.reduce((n, x) => n + x.votes, 0), posts: all.length };
}

/** Okuyucunun puanını yazar; aynı kişi (IP özeti) puanını değiştirirse yenisi geçer. Yalnızca modül ve okuyucu puanı
 *  açıkken, yayımlanmış bir incelemeye. */
export function saveReaderVote(postId: number, rating: unknown, voter: string, rawScores?: unknown): ReaderStats | null {
  const review = reviewOf(postId);
  if (!readerRatingsOn() || !validRating(rating) || !review) return null;
  const category = getReviewCategory(review.categoryId);
  const allowed = new Set(readerCriteriaOn() && category ? reviewRootOf(category).criteria.map((c) => c.id) : []);
  const scores = Object.fromEntries(
    Object.entries(rawScores && typeof rawScores === 'object' ? (rawScores as Record<string, unknown>) : {}).filter((e): e is [string, number] => allowed.has(e[0]) && validRating(e[1])),
  );
  const post = db.select({ status: posts.status, publishedAt: posts.publishedAt, deletedAt: posts.deletedAt }).from(posts).where(eq(posts.id, postId)).get();
  if (!post || post.deletedAt || post.status !== 'published' || !post.publishedAt || post.publishedAt.getTime() > Date.now()) return null;
  const mine = db.select({ id: reviewVotes.id }).from(reviewVotes).where(and(eq(reviewVotes.postId, postId), eq(reviewVotes.voter, voter))).get();
  if (mine) db.update(reviewVotes).set({ rating, scores, createdAt: new Date() }).where(eq(reviewVotes.id, mine.id)).run();
  else db.insert(reviewVotes).values({ postId, rating, scores, voter }).run();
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
      id: r.id, state: state as 'draft' | 'scheduled' | 'published', rating: r.rating, categoryId: r.categoryId, updatedAt: r.updatedAt,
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
export function readerSummary(locale: Locale, stats: { average: number | null; votes: number }, scale = reviewScale()) {
  const d = t(locale);
  if (!stats.average) return d.review.noReaders;
  return d.review.readerSummary({ avg: ratingText(stats.average, scale, intlTag(locale)), of: ratingSuffix(scale), n: stats.votes });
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
  /** Ölçekteki metni ("4,5" · "9" · "%90" · "A") ve yanındaki ölçek (" / 5"; yüzde ve harf notunda boş). */
  ratingText: string | null;
  suffix: string;
  /** Ölçeğin üst sınırı (yapısal veri ve grafikler için). */
  max: number;
  scale: ReviewScale;
  /** Beş yıldızda yarım yıldız kapalı mı. */
  whole: boolean;
  /** Puana göre renk açıksa tonu. */
  tone: 'low' | 'mid' | 'high' | null;
  /** Puan düzeyinin adı ("Mükemmel") ve hüküm rozeti; ayarlanmamışsa null. */
  level: string | null;
  badge: string | null;
  /** İncelenen şeyin adı; yazılmamışsa yazının başlığı. */
  item: string;
  verdict: string | null;
  pros: string[];
  cons: string[];
  /** Kategori yolu: üst kategori, varsa alt kategori. */
  categories: { name: string; path: string }[];
  /** Kategorinin rengi (#rrggbb) ve simgesi (emoji). */
  color: string | null;
  icon: string | null;
  /** Puanlanmış ölçütler; `readers`: okuyucuların o ölçütteki ortalaması (1–10), yoksa null. */
  criteria: { id: string; name: string; score: number; text: string; readers: number | null }[];
  /** Türe özel bilgiler, sitenin dilinde yazılmış (kutuda gösterilecekler); `factData` hepsinin kayıtlı değeri (yapısal veri). */
  facts: { key: string; label: string; value: string }[];
  factData: Record<string, string>;
  links: ReviewLink[];
  /** Önceki puanlar ("4 / 5 · Mart 2026'ya kadar") ve dile göre güncelleme notları, en yeniden eskiye. */
  history: { text: string; until: string; date: Date }[];
  updates: { date: Date; text: string }[];
  creator: string | null;
  url: string | null;
  disclosure: ReviewDisclosure | null;
  kind: ReviewKind;
  postId: number;
  /** Okuyucu puanı (açıksa): ortalama 1–10, puan sayısı ve ölçüt ortalamaları; kapalıysa null. */
  readers: ReaderStats | null;
  /** Okuyucular ölçütlere de puan verebilir mi. */
  readerCriteria: boolean;
}

/** Yazı listelerindeki yıldızlar için (bkz. components/Stars): yazı puanı olan bir incelemeyse puanı ve kategorisinin
 *  ölçeğindeki yazılışı; değilse null. */
export function reviewStars(locale: Locale, postId: number): { rating: number; text: string; suffix: string; whole: boolean; tone: ReturnType<typeof toneOf> } | null {
  const review = reviewOf(postId);
  if (!review?.rating) return null;
  const scale = scaleOf(getReviewCategory(review.categoryId));
  const whole = wholeStars(scale);
  return { rating: review.rating, text: ratingText(review.rating, scale, intlTag(locale), whole), suffix: ratingSuffix(scale), whole, tone: toneOf(review.rating) };
}

// İncelenen şeyin adı çoğu zaman her dilde aynıdır: çeviride yazılmamışsa varsayılan dildeki ad kullanılır.
const defaultItem = (postId: number) => listPosts(defaultLocale()).find((r) => r.post.id === postId)?.tr.review?.item;

/** Türe özel bilginin sitedeki adı ve değeri (dilin iletileriyle). */
function factsOf(locale: Locale, kind: ReviewKind, facts: Record<string, string>) {
  const d = t(locale);
  const tag = intlTag(locale);
  const names = d.review.facts as Record<string, string>;
  return (REVIEW_FACTS[kind] ?? []).flatMap((def) => {
    const v = facts[def.key];
    if (!v || def.type === 'currency') return [];
    // Film ve dizide "platform" nerede izleneceğidir.
    const name = def.key === 'platform' && (kind === 'Movie' || kind === 'TVSeries') ? names.watch! : names[def.key] ?? def.key;
    let value = v;
    if (def.type === 'number') value = Number(v).toLocaleString(tag) + (def.key === 'runtime' ? ` ${d.review.minutes}` : def.key === 'length' ? ` ${d.review.hours}` : '');
    if (def.type === 'price') value = facts.currency ? Number(v).toLocaleString(tag, { style: 'currency', currency: facts.currency }) : Number(v).toLocaleString(tag);
    if (def.type === 'date') value = formatDate(new Date(`${v}T12:00:00Z`), locale);
    return [{ key: def.key, label: name, value }];
  });
}

export function reviewView(locale: Locale, row: { post: { id: number }; tr: { title: string; review: ReviewText | null } }, review: ReviewRow | null = reviewOf(row.post.id)): ReviewView | null {
  if (!review) return null;
  const category = getReviewCategory(review.categoryId);
  const root = category ? reviewRootOf(category) : null;
  const scale = scaleOf(category);
  const whole = wholeStars(scale);
  const tag = intlTag(locale);
  const text = row.tr.review ?? {};
  const readers = readerRatingsOn() ? readerStats(row.post.id) : null;
  const look = reviewLook();
  const kind = root?.kind ?? 'Thing';
  const badges = reviewBadges(locale);
  // Rozet: incelemede seçilen (0 = rozet yok), yoksa puanın ulaştığı.
  const badge = review.badge === 0 ? null : review.badge ? badges.find((b) => b.min === review.badge)?.label ?? null : badgeFor(review.rating, badges)?.label ?? null;
  return {
    rating: review.rating,
    ratingText: review.rating ? ratingText(review.rating, scale, tag, whole) : null,
    suffix: ratingSuffix(scale),
    max: ratingMax(scale),
    scale,
    whole,
    tone: toneOf(review.rating),
    level: levelFor(review.rating, reviewLevels(locale)),
    badge,
    item: text.item || (locale === defaultLocale() ? undefined : defaultItem(row.post.id)) || row.tr.title,
    verdict: text.verdict ?? null,
    pros: text.pros ?? [],
    cons: text.cons ?? [],
    categories: category ? [...(root && root.id !== category.id ? [root] : []), category].map((c) => ({ name: reviewCategoryTitle(c, locale), path: reviewCategoryPath(locale, c) })) : [],
    color: categoryColor(category),
    icon: categoryIcon(category),
    criteria: (root?.criteria ?? []).flatMap((c) => {
      const score = review.scores[c.id];
      return validRating(score) ? [{ id: c.id, name: criterionName(c, locale), score, text: ratingText(score, scale, tag), readers: readers?.criteria[c.id] ?? null }] : [];
    }),
    facts: look.showFacts === false ? [] : factsOf(locale, kind, review.facts ?? {}),
    factData: review.facts ?? {},
    links: look.showLinks === false ? [] : review.links ?? [],
    history: look.showHistory === false ? [] : (review.history ?? []).map((h) => ({ text: ratingText(h.rating, scale, tag, whole) + ratingSuffix(scale), until: h.until, date: new Date(`${h.until}T12:00:00Z`) })).reverse(),
    updates: look.showHistory === false ? [] : (text.updates ?? []).map((u) => ({ date: new Date(`${u.date}T12:00:00Z`), text: u.text })),
    creator: review.creator,
    url: review.url,
    disclosure: review.disclosure,
    kind,
    postId: row.post.id,
    readers,
    readerCriteria: readerCriteriaOn() && (root?.criteria.length ?? 0) > 0,
  };
}

// --- Derlemeler ---

export type ReviewCollection = typeof reviewCollections.$inferSelect;
const collectionCache = new Map<string, { stamp: string; at: number; value: ReviewCollection[] }>();
/** Bütün derlemeler, panelde verilen sırayla. */
export const listReviewCollections = (): ReviewCollection[] =>
  memo(collectionCache, 'all', () => db.select().from(reviewCollections).orderBy(asc(reviewCollections.position), asc(reviewCollections.id)).all());
export const getReviewCollection = (id: number | null | undefined) => (id ? listReviewCollections().find((c) => c.id === id) ?? null : null);
export const collectionSlug = (c: Slugged, locale: Locale) => localized(c, 'slug', locale) || c.slug;
export const collectionTitle = (c: Pick<ReviewCollection, 'title' | 'i18n'>, locale: Locale) => localized(c, 'title', locale);
export const collectionIntro = (c: Pick<ReviewCollection, 'intro' | 'i18n'>, locale: Locale) => localized(c, 'intro', locale) || null;
/** Derlemenin sayfası: /incelemeler/2026-nin-en-iyileri */
export const collectionPath = (locale: Locale, c: Slugged) => `${path(locale, 'reviews')}/${encodeSegment(collectionSlug(c, locale))}`;
export const collectionBySlug = (locale: Locale, slug: string) => listReviewCollections().find((c) => collectionSlug(c, locale) === slug) ?? null;

/** Derlemenin kuralına uyan, bir dilde yayımlanmış incelemeler. */
export function collectionReviews(locale: Locale, c: Pick<ReviewCollection, 'rule'>): ReviewedPost[] {
  const r = c.rule;
  const rows = listReviews(locale, { category: getReviewCategory(r.category) ? r.category! : undefined, sort: r.sort === 'rating' ? 'rating' : 'date' })
    .filter((x) => (!r.min || (x.review.rating ?? 0) >= r.min) && (!r.year || x.post.publishedAt!.getFullYear() === r.year));
  return r.limit ? rows.slice(0, r.limit) : rows;
}

/** Panelin derleme listesi: varsayılan dildeki eşleşen inceleme sayısı ve adresiyle. */
export function reviewCollectionRows() {
  const locale = defaultLocale();
  return listReviewCollections().map((c) => ({ ...c, createdAt: undefined, count: collectionReviews(locale, c).length, path: collectionPath(locale, c) }));
}
export type ReviewCollectionRow = ReturnType<typeof reviewCollectionRows>[number];

export interface ReviewCollectionInput {
  title: string;
  slug?: string;
  intro?: string;
  rule?: unknown;
  i18n?: Record<Locale, Partial<Record<Fields, string>>>;
}

function cleanRule(raw: unknown): ReviewCollectionRule {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number) => {
    const n = Number(v);
    return v !== null && v !== '' && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
  };
  return {
    category: getReviewCategory(int(o.category, 1, 1e9)) ? int(o.category, 1, 1e9) : null,
    min: int(o.min, 1, 10),
    year: int(o.year, 1900, 2999),
    sort: o.sort === 'rating' ? 'rating' : 'date',
    limit: int(o.limit, 1, 100),
  };
}

export function saveReviewCollection(input: ReviewCollectionInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const existing = id ? getReviewCollection(id) : null;
  if (id && !existing) throw new ReviewError(pt('Collection not found. ##reviews'));
  const title = clean(input.title, 80);
  if (!title) throw new ReviewError(pt('Give the collection a name. ##reviews'));
  const slug = slugify(clean(input.slug, 60), 60) || existing?.slug || slugify(title, 60);
  const i18n = cleanI18n(input.i18n, { title: 80, slug: 60, intro: 300 }, existing?.i18n);
  for (const [code, entry] of Object.entries(i18n)) {
    const own_ = slugify(entry.slug ?? '', 60) || (existing ? own(existing, 'slug', code) : null) || slugify(entry.title ?? '', 60);
    if (own_) entry.slug = own_;
    else delete entry.slug;
  }
  const values = { title, slug, intro: clean(input.intro, 300) || null, i18n, rule: cleanRule(input.rule ?? existing?.rule) };
  for (const { code } of allLanguages()) {
    const s = collectionSlug(values, code);
    const where = displayName(code, panelLocale());
    if (!s) throw new ReviewError(pt('The {where} address cannot be empty.', { where }));
    const other = listReviewCollections().find((c) => c.id !== id && collectionSlug(c, code) === s);
    if (other) throw new ReviewError(pt('The address “{slug}” is used by the collection “{title}” ({locale}).', { slug: s, title: other.title, locale: code.toUpperCase() }));
    const cat = topReviewCategories().find((c) => reviewCategorySlug(c, code) === s);
    if (cat) throw new ReviewError(pt('The address “{slug}” is used by the category “{title}” ({locale}).', { slug: s, title: cat.title, locale: code.toUpperCase() }));
  }
  const before = existing ? Object.fromEntries(allLanguages().map(({ code }) => [code, collectionPath(code, existing)])) : null;
  const saved = existing
    ? (db.update(reviewCollections).set(values).where(eq(reviewCollections.id, existing.id)).run(), existing.id)
    : db.insert(reviewCollections).values({ ...values, position: Math.max(-1, ...listReviewCollections().map((c) => c.position)) + 1 }).returning({ id: reviewCollections.id }).get().id;
  for (const { code } of allLanguages()) {
    const to = collectionPath(code, { ...values });
    dropRedirectsFrom(to);
    if (before && before[code] !== to) addRedirect(before[code]!, to);
  }
  return saved;
}

/** Derleme silinir (incelemeler yerinde kalır); eski adresi İncelemeler sayfasına yönlenir. */
export function deleteReviewCollection(id: number) {
  const row = getReviewCollection(id);
  if (!row) return null;
  db.delete(reviewCollections).where(eq(reviewCollections.id, id)).run();
  for (const { code } of allLanguages()) {
    const from = collectionPath(code, row);
    dropRedirectsTo(from);
    addRedirect(from, path(code, 'reviews'));
  }
  return row;
}

export function reorderReviewCollections(ids: unknown) {
  const order = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const known = new Set(listReviewCollections().map((c) => c.id));
  db.transaction((tx) => {
    order.filter((x) => known.has(x)).forEach((cid, position) => tx.update(reviewCollections).set({ position }).where(eq(reviewCollections.id, cid)).run());
  });
}
