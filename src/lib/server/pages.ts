// Panelden eklenen sayfalar (Panel → Sayfalar): özgeçmiş, kullandıklarım, projeler gibi başlık ve Markdown metninden oluşan
// sayfalar. Bu dosya okur: sayfanın adresleri, ziyaretçiye gösterilecek dil ve kimin görebileceği. Yazan taraf
// `page-admin.ts`'tedir.
//
// Adres her dilde ayrıdır (/ozgecmis, /en/resume) ve üst sayfası varsa onunkiyle başlar (/projeler/ubio). Bir dilde metin
// yoksa yedek dildeki metin o dilin ön ekiyle gösterilir (/en/ozgecmis) ve asıl adres olarak yedek dil bildirilir.
import type { AstroCookies } from 'astro';
import { and, eq } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import { allLanguages, defaultLocale, encodeSegment, fallbacks, isLocale, locales, normalizePath, path, type Locale } from '../i18n';
import { panelTag } from '../pt';
import { checkPassword } from './downloads';
import { env } from './env';
import type { ImageRow } from './images';
import { hmac, safeEqual } from './security';

const { sitePages, sitePageTranslations: trs, images } = schema;

export type PageRow = typeof sitePages.$inferSelect;
/** Metin dışındaki her şey: sayfaların tamamı bellekte bu biçimde durur, metin gerektiğinde okunur. */
export type PageText = Omit<typeof trs.$inferSelect, 'body' | 'seoCache'>;
export interface SitePage extends PageRow { texts: PageText[] }

const cache = new Map<string, { stamp: string; at: number; value: SitePage[] }>();
const byLanguage = () => new Map(allLanguages().map((l, i) => [l.code, i]));

/** Bütün sayfalar (taslaklar ve çöp kutusu dahil). Veritabanı değişene kadar bellekten gelir. */
export function allPages(): SitePage[] {
  return memo(cache, 'all', () => {
    const order = byLanguage();
    const texts = new Map<number, PageText[]>();
    const rows = db
      .select({ pageId: trs.pageId, locale: trs.locale, title: trs.title, slug: trs.slug, excerpt: trs.excerpt, seoTitle: trs.seoTitle, seoDescription: trs.seoDescription, focusKeyword: trs.focusKeyword, contentUpdatedAt: trs.contentUpdatedAt })
      .from(trs)
      .all();
    for (const r of rows) texts.set(r.pageId, [...(texts.get(r.pageId) ?? []), r]);
    return db.select().from(sitePages).all().map((p) => ({ ...p, texts: (texts.get(p.id) ?? []).sort((a, b) => (order.get(a.locale) ?? 99) - (order.get(b.locale) ?? 99)) }));
  });
}
/** Çöp kutusunda olmayan sayfalar. */
export const activePages = () => allPages().filter((p) => !p.deletedAt);
export const pageById = (id: number | null | undefined) => (id ? (allPages().find((p) => p.id === id) ?? null) : null);

/** Sayfa sitede açılıyor mu: yayında, saati gelmiş ve çöp kutusunda değil. */
export const pageLive = (p: PageRow, now = Date.now()) => p.status === 'published' && !p.deletedAt && Boolean(p.publishedAt) && p.publishedAt!.getTime() <= now;
export type PageState = 'draft' | 'scheduled' | 'published';
export const pageState = (p: PageRow): PageState => (p.status !== 'published' ? 'draft' : pageLive({ ...p, deletedAt: null }) ? 'published' : 'scheduled');
/** Aramalarda, listelerde, site haritasında ve llms.txt'de görünebilir mi. */
export const pageListed = (p: PageRow) => pageLive(p) && !p.passwordHash;
export const pageIndexable = (p: PageRow) => pageListed(p) && !p.seoNoindex;
export const livePages = () => activePages().filter((p) => pageLive(p));

/** Sayfanın bir dilde gösterilecek metni: o dildeki, yoksa yedek dillerdeki. Kapalı dillerin metni gösterilmez. */
export function pageText(p: SitePage, locale: Locale): PageText | null {
  const open = p.texts.filter((x) => isLocale(x.locale));
  return fallbacks(locale).map((l) => open.find((x) => x.locale === l)).find(Boolean) ?? open[0] ?? null;
}
/** Metni olan açık diller. */
export const pageLocales = (p: SitePage) => p.texts.map((x) => x.locale).filter((l) => isLocale(l));
/** Paneldeki ad: varsayılan dildeki, yoksa ilk dildeki başlık. */
export const pageTitle = (p: SitePage) => (p.texts.find((x) => x.locale === defaultLocale() && x.title) ?? p.texts.find((x) => x.title))?.title ?? p.texts[0]?.slug ?? `#${p.id}`;
export const pageSlug = (p: SitePage, locale: Locale) => pageText(p, locale)?.slug ?? p.texts[0]?.slug ?? String(p.id);
export const pageParent = (p: SitePage) => {
  const parent = pageById(p.parentId);
  return parent && !parent.deletedAt && parent.id !== p.id ? parent : null;
};

/** Sayfanın sitedeki adresi (dile göre ön ekli). */
export function pagePath(p: SitePage, locale: Locale): string {
  const parent = pageParent(p);
  const segs = [...(parent ? [pageSlug(parent, locale)] : []), pageSlug(p, locale)];
  return `${path(locale, 'home').replace(/\/$/, '')}/${segs.map(encodeSegment).join('/')}`;
}
/** Bütün açık dillerdeki adresler. */
export const pagePaths = (p: SitePage): Record<Locale, string> => Object.fromEntries(locales().map((l) => [l, pagePath(p, l)]));

export const pageChildren = (id: number, pages = activePages()) => pages.filter((p) => p.parentId === id);
export const sortByTitle = (pages: SitePage[], locale?: Locale) =>
  [...pages].sort((a, b) => (locale ? (pageText(a, locale)?.title ?? '') : pageTitle(a)).localeCompare(locale ? (pageText(b, locale)?.title ?? '') : pageTitle(b), locale ?? panelTag()));

/** Adresteki sayfa: `segs` dil ön eki olmadan, çözülmüş parçalar. `exact` değilse adres sayfanın başka bir dildeki (ya da
 *  çevirisi eklenmeden önceki) adresidir; ziyaretçi o dildeki asıl adrese yönlendirilir. */
export function findPage(locale: Locale, segs: string[], pages = activePages()): { page: SitePage; exact: boolean } | null {
  if (!segs.length || segs.length > 2) return null;
  const matches = (p: SitePage, slugOf: (x: SitePage) => string[]) => {
    const parent = pageParent(p);
    if (Boolean(parent) !== (segs.length === 2)) return false;
    return slugOf(p).includes(segs.at(-1)!) && (!parent || slugOf(parent).includes(segs[0]!));
  };
  const own = pages.find((p) => matches(p, (x) => [pageSlug(x, locale)]));
  if (own) return { page: own, exact: true };
  const other = pages.find((p) => pageLive(p) && matches(p, (x) => x.texts.filter((y) => isLocale(y.locale)).map((y) => y.slug)));
  return other ? { page: other, exact: false } : null;
}

/** Tam adresi (dil ön ekiyle) bu olan sayfa; taslaklar ve çöp kutusundakiler dahil (menü bağlantıları için). */
export function pageByPath(at: string): SitePage | null {
  const clean = normalizePath(at.split(/[?#]/)[0]!);
  const hits = allPages().filter((p) => Object.values(pagePaths(p)).includes(clean));
  return hits.find((p) => pageLive(p)) ?? hits[0] ?? null;
}

/** Kök düzeyindeki bir adres sözcüğü herhangi bir dilde bir sayfanın adresi mi (kısa adresler ve panelin adresi çakışmasın). */
export const pageUsesAddress = (slug: string) => activePages().some((p) => !p.parentId && p.texts.some((x) => x.slug === slug));
/** Bir dildeki kök adres (varsayılan dil değişince eski adresleri tanımak için). */
export const pageAt = (locale: Locale, slug: string) => activePages().some((p) => pageLive(p) && !pageParent(p) && pageSlug(p, locale) === slug);

const bodyOf = (id: number, locale: Locale) => db.select({ body: trs.body }).from(trs).where(and(eq(trs.pageId, id), eq(trs.locale, locale))).get()?.body ?? '';
export interface PageView { page: SitePage; text: PageText; body: string; cover: ImageRow | null; translated: Locale[]; live: boolean }
/** Ziyaretçiye gösterilecek sayfa; hiçbir açık dilde metni yoksa null. */
export function pageView(p: SitePage, locale: Locale): PageView | null {
  const text = pageText(p, locale);
  if (!text) return null;
  const cover = p.coverImageId ? (db.select().from(images).where(eq(images.id, p.coverImageId)).get() ?? null) : null;
  return { page: p, text, body: bodyOf(p.id, text.locale), cover, translated: pageLocales(p), live: pageLive(p) };
}
export const pageBody = bodyOf;

/** Taslağı ya da zamanlanmış sayfayı kim görebilir: yönetici ve gizli önizleme bağlantısını açan. */
export const canPreviewPage = (p: PageRow, admin: boolean, token: string | null) => admin || Boolean(p.previewToken && token && safeEqual(p.previewToken, token));

// --- Parolalı sayfa ---
const PASS_HOURS = 24;
/** Çerezin değeri parolanın özetine bağlıdır: parola değişince verilmiş izinler geçersiz olur. */
const passCookie = (p: PageRow) => ({ name: `sayfa_${p.id}`, value: hmac(`sayfa:${p.id}:${p.passwordHash}`).slice(0, 40) });
export function pageUnlocked(p: PageRow, cookies: AstroCookies, admin = false) {
  if (!p.passwordHash || admin) return true;
  const c = passCookie(p);
  return safeEqual(cookies.get(c.name)?.value ?? '', c.value);
}
export function unlockPage(p: PageRow, password: string, cookies: AstroCookies) {
  if (!checkPassword(password.slice(0, 200), p.passwordHash)) return false;
  const c = passCookie(p);
  cookies.set(c.name, c.value, { path: '/', httpOnly: true, sameSite: 'lax', secure: !env.dev, maxAge: PASS_HOURS * 3600 });
  return true;
}
