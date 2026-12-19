import { setTimeZoneSource, timeZone } from '../time';
import { and, count, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import type { LinkPlace, Locale, MediaStatus } from '../../db/schema';
import { slugify, toInputDate } from '../format';
import { defaultLocale, FALLBACK_LOCALE, localSetting, locales, pageParam } from '../i18n';
import { reviewCategories } from './categories';
import { moduleOn } from './modules';
import { safeEqual } from './security';
import { siteHost } from './env';

const { posts, postTranslations, images, comments, mediaItems, pages, links, settings } = schema;

const visible = () => and(eq(posts.status, 'published'), lte(posts.publishedAt, new Date()));

/** Bir dilde yayımlanmış yazılar (o dilde çevirisi olanlar). */
// Yazı listesi bir sayfada birkaç kez istenir (ana sayfa: yazılar, yıllar, yıl özeti); gövdeleriyle birlikte
// tek okunsun. Veri değişince ya da en geç bir dakikada (zamanı gelen zamanlanmış yazı görünsün) tazelenir.
const postsCache = new Map<string, { stamp: string; at: number; value: PostRows }>();
type PostRows = ReturnType<typeof readPosts>;
const readPosts = (locale: Locale) =>
  db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(posts)
    .innerJoin(postTranslations, and(eq(postTranslations.postId, posts.id), eq(postTranslations.locale, locale)))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(visible())
    .orderBy(desc(posts.publishedAt))
    .all();

/** `category`: yalnızca bu yazı kategorisindekiler (kategorinin kimliği). */
export function listPosts(locale: Locale, opts: { limit?: number; tag?: string; category?: number; featuredFirst?: boolean } = {}) {
  if (!opts.limit || opts.tag || opts.category || opts.featuredFirst) {
    // Önbellekteki dizi paylaşılır: çağıranlar yerinde sıralayamasın diye kopyası verilir.
    let rows = [...memo(postsCache, locale, () => readPosts(locale), 60_000)];
    // Etiketler adres biçimiyle karşılaştırılır: "Bilim Kurgu" → bilim-kurgu
    if (opts.tag) rows = rows.filter((r) => r.tr.tags.some((g) => slugify(g) === opts.tag));
    if (opts.category) rows = rows.filter((r) => r.post.categoryId === opts.category);
    if (opts.featuredFirst) rows = [...rows.filter((r) => r.post.featured), ...rows.filter((r) => !r.post.featured)];
    return opts.limit ? rows.slice(0, opts.limit) : rows;
  }
  // Yalnızca sınır varsa sınır veritabanında uygulanır: bütün yazılar gövdeleriyle okunmaz.
  return db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(posts)
    .innerJoin(postTranslations, and(eq(postTranslations.postId, posts.id), eq(postTranslations.locale, locale)))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(visible())
    .orderBy(desc(posts.publishedAt))
    .limit(opts.limit)
    .all();
}
export type PostRow = ReturnType<typeof listPosts>[number];

/** Bir dildeki etiketler, yazı sayısına göre. */
export function listTags(locale: Locale) {
  const tags = new Map<string, { slug: string; label: string; count: number }>();
  for (const r of listPosts(locale)) {
    for (const g of r.tr.tags) {
      const slug = slugify(g);
      if (!slug) continue;
      const t = tags.get(slug) ?? { slug, label: g, count: 0 };
      t.count++;
      tags.set(slug, t);
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, locale));
}

/** Sayfalama: geçersiz ya da aralık dışı sayfa en yakın geçerli sayfaya çekilir. */
export function paginate<T>(rows: T[], page: number, per: number) {
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const current = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((current - 1) * per, current * per), page: current, pages, total: rows.length };
}
export function pageOf(url: URL, locale: Locale) {
  const n = Number(url.searchParams.get(pageParam(locale)));
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** Yazı şu an herkese açık mı (yayımlanmış ve yayın saati gelmiş). */
/** Metnin son değiştiği an (ayar değişiklikleri sayılmaz); eski kayıtlarda son kayıt. */
export const contentDate = (post: { contentUpdatedAt: Date | null; updatedAt: Date }) => post.contentUpdatedAt ?? post.updatedAt;

export const isLive = (post: { status: string; publishedAt: Date | null }) => post.status === 'published' && Boolean(post.publishedAt) && post.publishedAt!.getTime() <= Date.now();

/** `includeDrafts`: yönetici oturumu. `previewToken`: taslağı oturumsuz okutan gizli bağlantının belirteci;
 *  yazının kayıtlı belirteciyle eşleşmezse taslak görünmez. */
export function getPostBySlug(locale: Locale, slug: string, includeDrafts = false, previewToken?: string | null) {
  const row = db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(and(eq(postTranslations.locale, locale), eq(postTranslations.slug, slug), includeDrafts || previewToken ? undefined : visible()))
    .get();
  if (!row) return null;
  if (!includeDrafts && !isLive(row.post) && !(previewToken && row.post.previewToken && safeEqual(row.post.previewToken, previewToken))) return null;
  // Yazının diğer (açık) dillerdeki adresleri: hreflang ve dil seçici için.
  const open = new Set(locales());
  const alts: Record<Locale, string> = Object.fromEntries(
    db
      .select({ locale: postTranslations.locale, slug: postTranslations.slug })
      .from(postTranslations)
      .where(eq(postTranslations.postId, row.post.id))
      .all()
      .filter((t) => t.locale !== locale && open.has(t.locale))
      .map((t) => [t.locale, t.slug]),
  );
  return { ...row, alts };
}

/** Yorumun yeri: bir yazı ya da bir liste. */
export type CommentTarget = { postId: number } | { listId: number };
export const commentsAt = (at: CommentTarget) => ('postId' in at ? eq(comments.postId, at.postId) : eq(comments.listId, at.listId));
/** Yorumlar modülü kapalıyken boş. */
export const approvedComments = (at: CommentTarget) =>
  !moduleOn('comments') ? [] : db
    .select()
    .from(comments)
    .where(and(commentsAt(at), eq(comments.status, 'approved')))
    .orderBy(comments.createdAt)
    .all();

/** Yeni yazı ve listeler yoruma açık mı başlar (Modüller → Yorumlar). */
export const commentsDefault = () => getSettings().commentsDefault !== 'off';

/** Yazı yoruma açık mı: yazının kendi ayarı ve Site ayarlarındaki "N gün sonra kapat" kuralı birlikte. */
export function commentsOpenFor(post: { commentsOpen: boolean; publishedAt: Date | null }) {
  if (!post.commentsOpen || !moduleOn('comments')) return false;
  const days = Number(getSettings().commentsCloseDays);
  if (!days || !post.publishedAt) return true;
  return Date.now() - post.publishedAt.getTime() < days * 86_400_000;
}

export type CommentRow = ReturnType<typeof approvedComments>[number];
/** Yorumları asıl yorum + yanıtları biçiminde gruplar. Asıl yorumu görünmeyen yanıt en üste çıkar. */
export function commentThreads(rows: CommentRow[]) {
  const top = rows.filter((c) => !c.parentId || !rows.some((p) => p.id === c.parentId));
  return top.map((c) => ({ comment: c, replies: rows.filter((r) => r.parentId === c.id) }));
}

/** Aynı seriden yazılar (aynı dilde, yayın sırasıyla); seri yoksa ya da tek yazıysa boş. */
export function seriesPosts(locale: Locale, name: string | null | undefined) {
  const key = name?.trim().toLocaleLowerCase(locale);
  if (!key) return [];
  const rows = listPosts(locale)
    .filter((r) => r.tr.series?.trim().toLocaleLowerCase(locale) === key)
    .sort((a, b) => a.post.publishedAt!.getTime() - b.post.publishedAt!.getTime());
  return rows.length > 1 ? rows : [];
}

/** Dildeki bütün seriler (en az iki yazılı), en son yazısı yeni olan önce; yazılar yayın sırasıyla. */
export function listSeries(locale: Locale) {
  const groups = new Map<string, { name: string; rows: ReturnType<typeof listPosts> }>();
  for (const r of listPosts(locale)) {
    const name = r.tr.series?.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase(locale);
    const g = groups.get(key) ?? groups.set(key, { name, rows: [] }).get(key)!;
    g.rows.push(r);
  }
  return [...groups.values()]
    .filter((g) => g.rows.length > 1)
    .map((g) => ({ name: g.name, slug: slugify(g.name), rows: g.rows.sort((a, b) => a.post.publishedAt!.getTime() - b.post.publishedAt!.getTime()) }))
    .sort((a, b) => b.rows.at(-1)!.post.publishedAt!.getTime() - a.rows.at(-1)!.post.publishedAt!.getTime());
}

/** Ortak etiket sayısına göre ilgili yazılar (aynı dilde). */
export function relatedPosts(locale: Locale, postId: number, tags: string[], limit = 3) {
  if (!tags.length) return [];
  const mine = new Set(tags.map((g) => slugify(g)));
  return listPosts(locale)
    .filter((r) => r.post.id !== postId)
    .map((r) => ({ r, n: r.tr.tags.filter((g) => mine.has(slugify(g))).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || b.r.post.publishedAt!.getTime() - a.r.post.publishedAt!.getTime())
    .slice(0, limit)
    .map((x) => x.r);
}

/** Sorgunun kapsamı: tek kategori, birkaç kategori ya da bütün kayıtlar. */
export type MediaScope = number | number[] | 'all';
const inScope = (scope: MediaScope) =>
  scope === 'all' ? undefined : typeof scope === 'number' ? eq(mediaItems.categoryId, scope) : scope.length ? inArray(mediaItems.categoryId, scope) : sql`0`;

export function listMedia(scope: MediaScope, opts: { limit?: number; favorites?: boolean; status?: MediaStatus | 'any' } = {}) {
  const q = db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(inScope(scope), opts.status === 'any' ? undefined : eq(mediaItems.status, opts.status ?? 'done'), opts.favorites ? eq(mediaItems.favorite, true) : undefined))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id));
  return opts.limit ? q.limit(opts.limit).all() : q.all();
}
/** Bir dilde yayımlanmış yazı sayısı (menüdeki sayaçlar için). */
export const countPosts = (locale: Locale) =>
  db
    .select({ n: count() })
    .from(posts)
    .innerJoin(postTranslations, and(eq(postTranslations.postId, posts.id), eq(postTranslations.locale, locale)))
    .where(visible())
    .get()?.n ?? 0;

export type MediaRow = ReturnType<typeof listMedia>[number];

export const countMedia = (scope: MediaScope) =>
  db.select({ n: count() }).from(mediaItems).where(and(inScope(scope), eq(mediaItems.status, 'done'))).get()?.n ?? 0;

/** Sitenin saat dilimine göre yıl. */
export const yearOf = (d: Date) => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: timeZone() }).format(d));

/** Yazı ya da kayıt bulunan yıllar, yeniden eskiye. */
export function activeYears(locale: Locale) {
  const years = new Set<number>();
  for (const r of db.select({ at: mediaItems.consumedAt }).from(mediaItems).where(eq(mediaItems.status, 'done')).all()) years.add(yearOf(r.at));
  for (const r of listPosts(locale)) years.add(yearOf(r.post.publishedAt!));
  return [...years].sort((a, b) => b - a);
}

/** Bir yılın özeti: o yıl yayımlanan yazılar ve review kategorilerinde o yıl biten kayıtlar. */
export function yearSummary(year: number, locale: Locale) {
  const inYear = <T,>(rows: T[], at: (r: T) => Date) => rows.filter((r) => yearOf(at(r)) === year);
  return {
    year,
    posts: inYear(listPosts(locale), (r) => r.post.publishedAt!),
    groups: reviewCategories().map((category) => ({ category, rows: inYear(listMedia(category.id), (r) => r.item.consumedAt) })),
  };
}
export type YearSummary = ReturnType<typeof yearSummary>;

/** Yıllara göre kayıt sayısı (sayfa başındaki özet için). */
export const mediaYearCounts = (scope: MediaScope) =>
  db
    .select({ year: sql<string>`strftime('%Y', ${mediaItems.consumedAt}, 'unixepoch')`, count: sql<number>`count(*)` })
    .from(mediaItems)
    .where(and(inScope(scope), eq(mediaItems.status, 'done')))
    .groupBy(sql`1`)
    .orderBy(sql`1 desc`)
    .all();

export function getPage(key: string, locale: Locale) {
  return db
    .select({ page: pages, image: images })
    .from(pages)
    .leftJoin(images, eq(images.id, pages.imageId))
    .where(and(eq(pages.key, key), eq(pages.locale, locale)))
    .get();
}

/** Profil görseli: Site ayarlarında seçilmişse o, yoksa Hakkımda sayfasının portresi. */
export function getAvatar() {
  const id = getSettings().avatar;
  const own = id ? db.select().from(images).where(eq(images.id, id)).get() : null;
  if (own) return own;
  for (const l of [defaultLocale(), FALLBACK_LOCALE, ...locales()]) {
    const image = getPage('about', l)?.image;
    if (image) return image;
  }
  return null;
}

/** Sitenin kimliği: ad, tanıtım cümlesi, meslek ve arama motorları için varsayılan açıklama. */
/** Sitenin (sahibinin) adı. Henüz girilmemişse sitenin alan adı: yeni kurulum başkasının adıyla açılmaz. */
export const siteName = () => getSettings().name?.trim() || siteHost;

export function siteIdentity(locale: Locale) {
  const s = getSettings();
  // Ayarlar dile göre anahtarlarla tutulur: tagline (Türkçe), tagline.en, tagline.de…
  const pick = (key: string) => localSetting(s, key, locale);
  const name = siteName();
  const tagline = pick('tagline');
  return {
    name,
    tagline,
    job: pick('job'),
    /** Ana sayfanın <title> metni; boşsa "Ad — tanıtım cümlesi". */
    homeTitle: pick('homeTitle'),
    /** Ana sayfanın ve açıklaması olmayan sayfaların meta açıklaması. */
    description: pick('meta') || tagline,
  };
}

export type LinkRecord = typeof links.$inferSelect;
/** Satır bir bağlantı mı (hesap ya da düğme); değilse başlık, oynatıcı ya da Bağlantılar sayfasının bir bloğudur. */
export const isLinkRow = (l: { kind: string }) => l.kind === 'auto' || l.kind === 'social' || l.kind === 'button';
/** Gizli olmayan ve şu anda gösterilecek satırlar (ilk ve son gün dahildir), sayfadaki sırayla. */
const shownRows = () => {
  const now = toInputDate(new Date(), true);
  return db.select().from(links).where(eq(links.hidden, false)).orderBy(links.position, links.id).all().filter((l) => linkWindow(l, now) === 'open');
};
/** Sitedeki bağlantılar (hesaplar ve düğmeler). `place` verilirse o yerde gösterilmeyenler çıkar. */
export const listLinks = (place?: LinkPlace) => shownRows().filter((l) => isLinkRow(l) && (!place || !l.hideOn.includes(place)));
/** Bağlantılar sayfasının satırları sırayla: bağlantılar, ara başlıklar, oynatıcılar ve hazır bloklar. */
export const listLinkPage = () => shownRows().filter((l) => !isLinkRow(l) || !l.hideOn.includes('links'));
/** Satırın `now` anındaki durumu: gösteriliyor, zamanı gelmedi ya da süresi doldu. Sınırlar gün (2026-12-10: ilk gün
 *  baştan, son gün sonuna dek) ya da saatli andır (2026-12-10T18:30); `now` yalnızca gün ise günler karşılaştırılır. */
export const linkWindow = (l: { startsOn: string | null; endsOn: string | null }, now: string): 'open' | 'soon' | 'over' => {
  const start = l.startsOn ? (l.startsOn.length === 10 ? `${l.startsOn}T00:00` : l.startsOn).slice(0, now.length) : null;
  const end = l.endsOn ? (l.endsOn.length === 10 ? `${l.endsOn}T23:59` : l.endsOn).slice(0, now.length) : null;
  return start && start > now ? 'soon' : end && end < now ? 'over' : 'open';
};
/** Kısa adres (/git): şu anda sitede görünen bir satırın `slug` alanıdır. Tek parçalı, küçük harfli adreslerde aranır;
 *  o adreste gerçek bir sayfa varsa sayfa öndedir (bkz. middleware: yalnızca bulunamayan adreste bakılır). */
export function shortLink(pathname: string, locale: Locale): { id: number; url: string } | null {
  const slug = /^\/([a-z0-9][a-z0-9-]{0,39})$/.exec(pathname)?.[1];
  if (!slug) return null;
  const row = db.select().from(links).where(eq(links.slug, slug)).get();
  if (!row || row.hidden || linkWindow(row, toInputDate(new Date(), true)) !== 'open') return null;
  const url = row.i18n[locale]?.url?.trim() || row.url;
  return url ? { id: row.id, url } : null;
}
/** Yeni satırın sırası: sona eklenir. Son satır İletişim bloğuysa onun yerine geçer ve İletişim bir sıra aşağı
 *  iner: sayfanın kapanış satırı en altta kalır. */
export function nextLinkPosition(): number {
  const last = db.select().from(links).orderBy(desc(links.position), desc(links.id)).limit(1).get();
  if (!last) return 1;
  if (last.kind !== 'contact') return last.position + 1;
  db.update(links).set({ position: last.position + 1 }).where(eq(links.id, last.id)).run();
  return last.position;
}
/** Panel için: gizlenenler dahil bütün satırlar. */
export const listAllLinks = () => db.select().from(links).orderBy(links.position, links.id).all();

// Sitenin saat dilimi ayarlardan okunur (bkz. lib/time): gün ve saat hesaplarının hepsi bunu kullanır.
setTimeZoneSource(() => getSettings().timeZone);

// Ayarlar her sayfada onlarca yerden okunur; tablo değişmedikçe bir kez okunur. Kopya döner (çağıran değiştirebilir).
const settingsCache = new Map<string, { stamp: string; at: number; value: Record<string, string | undefined> }>();
export function getSettings() {
  return { ...memo(settingsCache, 'all', () => Object.fromEntries(db.select().from(settings).all().map((s) => [s.key, s.value])) as Record<string, string | undefined>) };
}

export function setSetting(key: string, value: string) {
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}
