// Panelin sayfa listesi: sitenin kendi sayfaları (Hakkımda, İletişim, Gizlilik) ve panelden eklenenler; durumu, dilleri, SEO
// puanı, görüntülenmesi ve menüde olup olmadığı.
import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import { adm } from '../admin-path';
import { adminLanguages, defaultLocale, locales, path, type Locale } from '../i18n';
import { panelLocale, pt } from '../pt';
import { analyzeSeo } from '../seo-analysis';
import { countWords } from '../words';
import { focusKeywordPool } from './admin';
import { getPage, getSettings, siteIdentity } from './content';
import { env } from './env';
import { imageUrl } from './images';
import { plainExcerpt } from './markdown';
import { moduleHiddenPages } from './modules';
import { pagesInMenu, stalePageLocales } from './page-admin';
import { storedPageSeo } from './page-seo';
import { activePages, allPages, pageLocales, pageParent, pagePath, pagePaths, pageState, pageTitle, type PageState } from './pages';
import { topTip } from './post-list';
import { fold, snippet } from './search';
import { pageTitleOptions } from './seo-config';
import { commentRules } from './site-settings';
import { viewsByPath } from './traffic';

export type FixedKey = 'about' | 'contact' | 'privacy';
export interface PageListRow {
  /** Panelden eklenen sayfanın kimliği; sitenin kendi sayfalarında eksi sayı. */
  id: number;
  /** Sitenin kendi sayfası: adresi sabittir, silinemez. */
  fixed: FixedKey | null;
  title: string;
  state: PageState | 'trash';
  /** Panelde düzenleme adresi ve sitedeki adres. */
  edit: string;
  path: string;
  publishedAt: string | null;
  updatedAt: string | null;
  deletedAt: string | null;
  /** Durum yerine gösterilecek not (sitenin kendi sayfaları). */
  note: string | null;
  words: number;
  views: number;
  viewsPrev: number;
  cover: string | null;
  /** Metni olan, eksik ve eskimiş diller. */
  written: Locale[];
  missing: Locale[];
  stale: Locale[];
  seo: Record<Locale, { score: number; keyword: boolean; tip: string | null }>;
  inMenu: boolean;
  noindex: boolean;
  password: boolean;
  parentId: number | null;
  parentTitle: string | null;
  children: number;
  search: string;
}

const { sitePageTranslations: trs, images } = schema;

export function pageListRows(): PageListRow[] {
  const enabled = locales();
  const views = viewsByPath(30);
  const viewsPrev = viewsByPath(30, 30);
  const sum = (map: Map<string, number>, paths: string[]) => [...new Set(paths)].reduce((n, p) => n + (map.get(p) ?? 0), 0);
  const all = allPages();
  const inMenu = pagesInMenu(all.filter((p) => !p.deletedAt));
  const covers = new Map(
    all.some((p) => p.coverImageId) ? db.select().from(images).where(inArray(images.id, all.flatMap((p) => (p.coverImageId ? [p.coverImageId] : [])).slice(0, 500))).all().map((i) => [i.id, i]) : [],
  );
  const texts = Map.groupBy(db.select().from(trs).all(), (r) => r.pageId);
  const host = new URL(env.siteUrl).hostname;
  const names = Object.fromEntries(adminLanguages().map((l) => [l.code, siteIdentity(l.code).name]));
  const pool = focusKeywordPool();
  const titleOpts = pageTitleOptions();
  // SEO puanı, onu etkileyen her şeyin özeti değişmedikçe kayıtlı değerden gelir (bkz. post-list).
  const stamp = createHash('sha1').update(JSON.stringify([pool, titleOpts, names, host, panelLocale(), 'sayfa'])).digest('base64');

  const custom = all.map((p): PageListRow => {
    const cover = p.coverImageId ? covers.get(p.coverImageId) : undefined;
    const rows = texts.get(p.id) ?? [];
    const seo: PageListRow['seo'] = {};
    for (const { seoCache, ...x } of rows) {
      const at = pagePath(p, x.locale);
      const kw = (x.focusKeyword ?? '').split(',')[0]?.trim().toLocaleLowerCase(x.locale) ?? '';
      const key = createHash('sha1').update(JSON.stringify([stamp, x, at, cover?.id, cover?.alt])).digest('base64');
      let cached = seoCache?.key === key ? seoCache : null;
      if (!cached) {
        const report = analyzeSeo({
          ...titleOpts, page: true, locale: x.locale, siteName: names[x.locale] ?? '', host, keyword: x.focusKeyword ?? '', title: x.title, seoTitle: x.seoTitle ?? '', seoDescription: x.seoDescription ?? '',
          excerpt: x.excerpt ?? '', slug: x.slug, path: at, body: x.body, tags: [], cover: cover ? { alt: cover.alt ?? '' } : null,
          usedElsewhere: kw ? pool.filter((k) => k.postId !== -p.id && k.locale === x.locale && k.keyword.toLocaleLowerCase(x.locale) === kw).map((k) => k.title) : [],
        });
        cached = { key, score: report.score, tip: topTip(report) };
        db.update(trs).set({ seoCache: cached }).where(and(eq(trs.pageId, p.id), eq(trs.locale, x.locale))).run();
      }
      seo[x.locale] = { score: cached.score, keyword: Boolean(kw), tip: cached.tip };
    }
    const parent = pageParent(p);
    const paths = Object.values(pagePaths(p));
    const written = p.texts.map((x) => x.locale);
    return {
      id: p.id, fixed: null, title: p.texts.some((x) => x.title) ? pageTitle(p) : pt('Untitled'), state: p.deletedAt ? 'trash' : pageState(p),
      edit: adm(`/pages/${p.id}`), path: pagePath(p, pageLocales(p).includes(defaultLocale()) ? defaultLocale() : (pageLocales(p)[0] ?? defaultLocale())),
      publishedAt: p.publishedAt?.toISOString() ?? null, updatedAt: p.updatedAt.toISOString(), deletedAt: p.deletedAt?.toISOString() ?? null, note: null,
      words: countWords((rows.find((r) => r.locale === written[0]) ?? rows[0])?.body ?? ''), views: sum(views, paths), viewsPrev: sum(viewsPrev, paths), cover: cover ? imageUrl(cover, 240) : null,
      written, missing: enabled.filter((l) => !written.includes(l)), stale: stalePageLocales(p), seo,
      inMenu: inMenu.has(p.id), noindex: p.seoNoindex, password: Boolean(p.passwordHash), parentId: parent?.id ?? null, parentTitle: parent ? pageTitle(parent) : null,
      children: activePages().filter((c) => c.parentId === p.id).length, search: fold(p.texts.map((x) => `${x.title} ${x.slug} ${x.excerpt ?? ''}`).join(' ')),
    };
  });

  const hidden = new Set([...(getSettings().hidden ?? '').split(',').filter(Boolean), ...moduleHiddenPages()]);
  const stored = storedPageSeo();
  const fixed = (['about', 'contact', 'privacy'] as const).map((key, i): PageListRow => {
    const label = { about: pt('About'), contact: pt('Contact'), privacy: pt('Privacy') }[key];
    const pagesOf = key === 'contact' ? [] : enabled.flatMap((l) => (getPage(key, l) ? [{ locale: l, page: getPage(key, l)! }] : []));
    const paths = enabled.map((l) => path(l, key));
    const note = key === 'about' ? (pagesOf.length ? null : pt('No text yet')) : key === 'privacy' ? (pagesOf.length ? pt('Your own text') : pt('Automatic draft')) : commentRules().contactForm ? pt('Form is on') : pt('Form is off');
    return {
      id: -1 - i, fixed: key, title: label, state: 'published', edit: adm(`/pages/${key}`), path: path(defaultLocale(), key), publishedAt: null, updatedAt: null, deletedAt: null, note,
      words: 0, views: sum(views, paths), viewsPrev: sum(viewsPrev, paths), cover: null, written: pagesOf.map((x) => x.locale), missing: key === 'about' && pagesOf.length ? enabled.filter((l) => !pagesOf.some((x) => x.locale === l)) : [], stale: [], seo: {},
      // Gizlilik sayfasının yeri menü değil alt bilgidir.
      inMenu: key !== 'privacy' && !hidden.has(key), noindex: Boolean(stored[key]?.noindex), password: false, parentId: null, parentTitle: null, children: 0, search: fold(`${label} ${paths.join(' ')}`),
    };
  });
  return [...fixed, ...custom];
}

/** Metinde arama (başlık ve adres listede anında aranır): eşleşen sayfalar ve metinden kısa alıntı. */
export function searchPageBodies(raw: string): { id: number; snippet: string }[] {
  const terms = fold(raw.trim()).split(/\s+/).filter((t) => t.length >= 2).slice(0, 6);
  if (!terms.length) return [];
  const hits = new Map<number, string>();
  for (const r of db.select({ id: trs.pageId, body: trs.body }).from(trs).all()) {
    if (hits.has(r.id) || !terms.every((t) => fold(r.body).includes(t))) continue;
    hits.set(r.id, snippet(plainExcerpt(r.body, 1_000_000), terms, 140));
  }
  return [...hits].map(([id, s]) => ({ id, snippet: s }));
}
