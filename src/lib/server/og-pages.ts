// Bölüm sayfaları dışındaki paylaşım kartları: medya kayıtları, yıl özeti, gizlilik.
import { routes, t, type Locale } from '../i18n';
import { getMediaBySlug, type Section } from './media';
import { yearSummary } from './content';
import { getListBySlug, listIntro, listTitle } from './lists';
import { imageUrl } from './images';
import { env } from './env';
import { OG_COLORS, type OgCard } from './og';

const SECTION_COLOR: Record<Section, string> = { watched: OG_COLORS.watch, read: OG_COLORS.read, listened: OG_COLORS.listen };

function under(pathname: string, key: keyof typeof routes): { locale: Locale; rest: string } | null {
  for (const locale of ['tr', 'en'] as Locale[]) {
    const base = routes[key][locale];
    if (pathname === base) return { locale, rest: '' };
    if (pathname.startsWith(`${base}/`)) return { locale, rest: pathname.slice(base.length + 1) };
  }
  return null;
}

export function resolveExtraOg(pathname: string, site: string): { key: string; card: OgCard } | null {
  for (const section of ['watched', 'read', 'listened'] as Section[]) {
    const m = under(pathname, section);
    if (!m?.rest) continue;
    const row = getMediaBySlug(section, m.rest);
    if (!row) return null;
    const { item, image } = row;
    const d = t(m.locale);
    const url = image ? imageUrl(image, 960) : null;
    return {
      key: `media:${m.locale}:${item.id}:${item.title}:${item.titleEn}:${item.imageId}:${item.rating}`,
      card: {
        site,
        color: SECTION_COLOR[section],
        kicker: d.nav[section],
        title: (m.locale === 'en' && item.titleEn) || item.title,
        subtitle: [item.creator, item.year, item.rating ? `${(item.rating / 2).toLocaleString(m.locale === 'tr' ? 'tr-TR' : 'en-GB')} / 5` : null]
          .filter(Boolean)
          .join(' · '),
        art: url
          ? {
              url: url.startsWith('http') ? url : env.siteUrl + url,
              ratio: image!.width && image!.height ? image!.width / image!.height : item.kind === 'music' ? 1 : 2 / 3,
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
    const parts = (['posts', 'watched', 'read', 'listened'] as const)
      .filter((k) => s[k].length)
      .map((k) => `${s[k].length} ${d.yearUnits[k]}`);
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
