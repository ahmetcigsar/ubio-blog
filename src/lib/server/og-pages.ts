// Sabit sayfalar dışındaki paylaşım kartları: panelden eklenen sayfalar, yazı kategorileri, yıl özeti, gizlilik.
import { defaultLocale, isLocale, path, postCategoryBase, t, type Locale, type RouteKey } from '../i18n';
import { postCategoryBySlug, postCategoryIntro, postCategoryTitle } from './post-categories';
import { collectionBySlug, collectionIntro, collectionTitle, reviewCategoryBySlugs, reviewCategoryIntro, reviewCategoryTitle, reviewsOn } from './reviews';
import { yearSummary } from './content';
import { OG_COLORS, type OgCard } from './og';
import { findPage, pageLive, pageParent, pageText, pageView } from './pages';
import { plainExcerpt } from './markdown';
import { imageUrl } from './images';
import { env } from './env';

/** Adresin dili ve dil ön eki çıkarılmış hâli: /en/posts/x → { locale: 'en', local: '/posts/x' }. */
export function localeOf(pathname: string): { locale: Locale; local: string } {
  const first = pathname.split('/')[1];
  if (first && first !== defaultLocale() && isLocale(first)) return { locale: first, local: pathname.slice(first.length + 1) || '/' };
  return { locale: defaultLocale(), local: pathname };
}

/** Adres, dilin bir sayfasının (ya da altının) adresi mi: kalan parçayla birlikte. */
export function under(pathname: string, key: RouteKey): { locale: Locale; rest: string } | null {
  const { locale } = localeOf(pathname);
  const base = path(locale, key);
  if (pathname === base) return { locale, rest: '' };
  if (key !== 'home' && pathname.startsWith(`${base}/`)) return { locale, rest: decodeURIComponent(pathname.slice(base.length + 1)) };
  return null;
}

/** Adres bir yazı kategorisinin sayfasıysa: kategori ve dil. */
function postCategoryOf(pathname: string) {
  const { locale } = localeOf(pathname);
  const base = postCategoryBase(locale);
  if (!pathname.startsWith(`${base}/`)) return null;
  const slug = pathname.slice(base.length + 1);
  if (!slug || slug.includes('/')) return null;
  const category = postCategoryBySlug(locale, decodeURIComponent(slug));
  return category ? { locale, category } : null;
}

export function resolveExtraOg(pathname: string, site: string, admin = false): { key: string; card: OgCard; draft?: boolean } | null {
  // Panelden eklenen sayfa. Yönetici taslağın kartını da görebilir; parolalı sayfanın metni karta yazılmaz.
  const at = localeOf(pathname);
  const hit = findPage(at.locale, at.local.split('/').filter(Boolean).map((x) => decodeURIComponent(x)));
  const view = hit?.exact && (admin || pageLive(hit.page)) ? pageView(hit.page, at.locale) : null;
  if (view) {
    const { page, text, cover, live } = view;
    const open = !page.passwordHash;
    const parent = pageParent(page);
    const url = cover && open ? imageUrl(cover, 1600) : null;
    return {
      draft: !live,
      key: `page:${at.locale}:${page.id}:${page.updatedAt.getTime()}:${cover?.originalKey ?? ''}:${cover?.focusX ?? ''},${cover?.focusY ?? ''}:${site}`,
      card: {
        site, color: OG_COLORS.signal, kicker: (parent && pageText(parent, at.locale)?.title) || site, title: text.title || text.slug,
        subtitle: open ? text.excerpt || plainExcerpt(view.body, 120) || null : null,
        cover: url ? (url.startsWith('http') ? url : env.siteUrl + url) : null,
        coverFocus: cover && cover.focusX !== null && cover.focusY !== null && cover.width && cover.height ? { x: cover.focusX, y: cover.focusY, ratio: cover.width / cover.height } : null,
      },
    };
  }
  // Yazı kategorisi: /yazilar/kategori/teknoloji
  const pc = postCategoryOf(pathname);
  if (pc) {
    const title = postCategoryTitle(pc.category, pc.locale);
    const intro = postCategoryIntro(pc.category, pc.locale);
    return { key: `pcat:${pc.locale}:${pc.category.id}:${title}:${intro}:${site}`, card: { site, color: OG_COLORS.write, kicker: t(pc.locale).nav.posts, title, subtitle: intro } };
  }
  // İnceleme kategorisi ya da derleme: /incelemeler/film · /incelemeler/film/bilim-kurgu
  const rc = under(pathname, 'reviews');
  if (rc?.rest) {
    const category = reviewsOn() ? reviewCategoryBySlugs(rc.locale, rc.rest.split('/')) : null;
    // Derleme: /incelemeler/2026-nin-en-iyileri
    const collection = reviewsOn() && !category && !rc.rest.includes('/') ? collectionBySlug(rc.locale, rc.rest) : null;
    if (collection) {
      const title = collectionTitle(collection, rc.locale);
      const intro = collectionIntro(collection, rc.locale);
      return { key: `rcol:${rc.locale}:${collection.id}:${title}:${intro}:${site}`, card: { site, color: OG_COLORS.watch, kicker: t(rc.locale).nav.reviews, title, subtitle: intro } };
    }
    if (!category) return null;
    const title = reviewCategoryTitle(category, rc.locale);
    const intro = reviewCategoryIntro(category, rc.locale);
    return { key: `rcat:${rc.locale}:${category.id}:${title}:${intro}:${site}`, card: { site, color: OG_COLORS.watch, kicker: t(rc.locale).nav.reviews, title, subtitle: intro } };
  }
  const y = under(pathname, 'year');
  if (y) {
    const year = Number(y.rest);
    if (!/^\d{4}$/.test(y.rest)) return null;
    const d = t(y.locale);
    const s = yearSummary(year, y.locale);
    const parts = s.posts.length ? [`${s.posts.length} ${d.postsUnitN({ n: s.posts.length })}`] : [];
    if (!parts.length) return null;
    return {
      key: `year:${y.locale}:${year}:${parts.join()}`,
      card: { site, color: OG_COLORS.write, kicker: d.yearInReview, title: String(year), subtitle: parts.join(' · ') },
    };
  }

  const p = under(pathname, 'privacy');
  if (p && !p.rest) {
    const d = t(p.locale);
    return { key: `privacy:${p.locale}:${site}`, card: { site, color: OG_COLORS.signal, kicker: site, title: d.nav.privacy, subtitle: null } };
  }
  return null;
}
