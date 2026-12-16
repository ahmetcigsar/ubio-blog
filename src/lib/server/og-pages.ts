// Sabit sayfalar dışındaki paylaşım kartları: kategoriler ve kayıtları, yıl özeti, listeler, gizlilik.
import { defaultLocale, intlTag, isLocale, path, postCategoryBase, t, type Locale, type RouteKey } from '../i18n';
import { postCategoryBySlug, postCategoryIntro, postCategoryTitle } from './post-categories';
import { mediaTitle } from '../format';
import { getMediaBySlug } from './media';
import { categoryBySlug, categoryIntro, categoryTitle } from './categories';
import { yearSummary } from './content';
import { getListBySlug, listIntro, listTitle } from './lists';
import { imageUrl } from './images';
import { env } from './env';
import { OG_COLORS, type OgCard } from './og';
import { customPage } from './pages';
import { plainExcerpt } from './markdown';
import { reviewShows } from './modules';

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

/** Adres bir kategoriye (ya da kaydına) aitse: kategori, dil ve kaydın adresi. */
function underCategory(pathname: string) {
  const { locale, local } = localeOf(pathname);
  const m = /^\/([^/]+)(?:\/([^/]+))?$/.exec(local);
  if (!m) return null;
  const category = categoryBySlug(locale, decodeURIComponent(m[1]!));
  return category ? { locale, category, rest: decodeURIComponent(m[2] ?? '') } : null;
}

export function resolveExtraOg(pathname: string, site: string): { key: string; card: OgCard } | null {
  // Serbest sayfa (Panel → Sayfalar): kök düzeyinde, kategori değilse.
  const single = localeOf(pathname);
  const slug = decodeURIComponent(/^\/([^/]+)$/.exec(single.local)?.[1] ?? '');
  if (slug && !categoryBySlug(single.locale, slug)) {
    const page = customPage(slug, single.locale);
    if (page) return { key: `page:${single.locale}:${slug}:${page.updatedAt.getTime()}:${site}`, card: { site, color: OG_COLORS.signal, kicker: site, title: page.title, subtitle: plainExcerpt(page.body, 120) || null } };
  }
  // Yazı kategorisi: /yazilar/kategori/teknoloji
  const pc = postCategoryOf(pathname);
  if (pc) {
    const title = postCategoryTitle(pc.category, pc.locale);
    const intro = postCategoryIntro(pc.category, pc.locale);
    return { key: `pcat:${pc.locale}:${pc.category.id}:${title}:${intro}:${site}`, card: { site, color: OG_COLORS.write, kicker: t(pc.locale).nav.posts, title, subtitle: intro } };
  }
  const c = underCategory(pathname);
  if (c && !c.rest) {
    const title = categoryTitle(c.category, c.locale);
    const intro = categoryIntro(c.category, c.locale) || null;
    return { key: `cat:${c.locale}:${c.category.id}:${title}:${intro}:${c.category.tone}:${site}`, card: { site, color: OG_COLORS[c.category.tone], kicker: site, title, subtitle: intro } };
  }
  if (c) {
    const row = getMediaBySlug(c.category.id, c.rest);
    if (!row) return null;
    const { item, image } = row;
    const url = image ? imageUrl(image, 960) : null;
    const title = mediaTitle(item, c.locale);
    return {
      key: `media:${c.locale}:${item.id}:${title}:${item.imageId}:${reviewShows().ratings ? item.rating : ''}:${c.category.tone}`,
      card: {
        site,
        color: OG_COLORS[c.category.tone],
        kicker: categoryTitle(c.category, c.locale),
        title,
        subtitle: [item.creator, item.year, item.rating && reviewShows().ratings ? `${(item.rating / 2).toLocaleString(intlTag(c.locale))} / 5` : null]
          .filter(Boolean)
          .join(' · '),
        art: url
          ? {
              url: url.startsWith('http') ? url : env.siteUrl + url,
              ratio: image!.width && image!.height ? image!.width / image!.height : c.category.square ? 1 : 2 / 3,
            }
          : null,
      },
    };
  }

  const y = under(pathname, 'year');
  if (y) {
    const year = Number(y.rest);
    if (!/^\d{4}$/.test(y.rest)) return null;
    const d = t(y.locale);
    const s = yearSummary(year, y.locale);
    const parts = [
      s.posts.length ? `${s.posts.length} ${d.postsUnitN({ n: s.posts.length })}` : null,
      ...s.groups.filter((g) => g.rows.length).map((g) => `${categoryTitle(g.category, y.locale)} ${g.rows.length}`),
    ].filter((x): x is string => Boolean(x));
    if (!parts.length) return null;
    return {
      key: `year:${y.locale}:${year}:${parts.join()}`,
      card: { site, color: OG_COLORS.write, kicker: d.yearInReview, title: String(year), subtitle: parts.join(' · ') },
    };
  }

  const l = under(pathname, 'lists');
  if (l?.rest) {
    const hit = getListBySlug(l.rest);
    if (!hit) return null;
    const d = t(l.locale);
    const title = listTitle(hit.list, l.locale);
    const first = hit.entries.find((e) => e.image);
    const url = first?.image ? imageUrl(first.image, 960) : null;
    return {
      key: `list:${l.locale}:${hit.list.id}:${hit.list.updatedAt.getTime()}`,
      card: {
        site,
        color: OG_COLORS.watch,
        kicker: d.nav.lists,
        title,
        subtitle: listIntro(hit.list, l.locale) || `${hit.entries.length} ${d.entriesUnit({ n: hit.entries.length })}`,
        art: url ? { url: url.startsWith('http') ? url : env.siteUrl + url, ratio: first!.image!.width && first!.image!.height ? first!.image!.width / first!.image!.height : 2 / 3 } : null,
      },
    };
  }

  const p = under(pathname, 'privacy');
  if (p && !p.rest) {
    const d = t(p.locale);
    return { key: `privacy:${p.locale}:${site}`, card: { site, color: OG_COLORS.signal, kicker: site, title: d.nav.privacy, subtitle: null } };
  }
  return null;
}
