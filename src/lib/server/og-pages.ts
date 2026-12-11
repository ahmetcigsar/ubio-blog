// Sabit sayfalar dışındaki paylaşım kartları: kategoriler ve kayıtları, yıl özeti, listeler, gizlilik.
import { routes, t, type Locale } from '../i18n';
import { getMediaBySlug } from './media';
import { categoryBySlug, categoryIntro, categoryTitle } from './categories';
import { yearSummary } from './content';
import { getListBySlug, listIntro, listTitle } from './lists';
import { imageUrl } from './images';
import { env } from './env';
import { OG_COLORS, type OgCard } from './og';

function under(pathname: string, key: keyof typeof routes): { locale: Locale; rest: string } | null {
  for (const locale of ['tr', 'en'] as Locale[]) {
    const base = routes[key][locale];
    if (pathname === base) return { locale, rest: '' };
    if (pathname.startsWith(`${base}/`)) return { locale, rest: pathname.slice(base.length + 1) };
  }
  return null;
}

/** Adres bir kategoriye (ya da kaydına) aitse: kategori, dil ve kaydın adresi. */
function underCategory(pathname: string) {
  const m = /^(\/en)?\/([^/]+)(?:\/([^/]+))?$/.exec(pathname);
  if (!m) return null;
  const locale: Locale = m[1] ? 'en' : 'tr';
  const category = categoryBySlug(locale, m[2]!);
  return category ? { locale, category, rest: m[3] ?? '' } : null;
}

export function resolveExtraOg(pathname: string, site: string): { key: string; card: OgCard } | null {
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
    return {
      key: `media:${c.locale}:${item.id}:${item.title}:${item.titleEn}:${item.imageId}:${item.rating}:${c.category.tone}`,
      card: {
        site,
        color: OG_COLORS[c.category.tone],
        kicker: categoryTitle(c.category, c.locale),
        title: (c.locale === 'en' && item.titleEn) || item.title,
        subtitle: [item.creator, item.year, item.rating ? `${(item.rating / 2).toLocaleString(c.locale === 'tr' ? 'tr-TR' : 'en-GB')} / 5` : null]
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
      s.posts.length ? `${s.posts.length} ${s.posts.length === 1 ? d.postOne : d.postsUnit}` : null,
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
        subtitle: listIntro(hit.list, l.locale) || `${hit.entries.length} ${d.listItems}`,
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
