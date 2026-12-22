// /og/<sayfa adresi>.png → o sayfanın paylaşım kartı. Örn. /og/index.png, /og/yazilar/bir-yazi.png
import type { APIRoute } from 'astro';
import { encodeSegment, fallbacks, localSetting, ROUTE_KEYS, t, type Locale, type RouteKey } from '../../lib/i18n';
import { formatDate, readingMinutes } from '../../lib/format';
import { readingOptions } from '../../lib/server/site-settings';
import { getPage, getPostBySlug, getSettings, siteName } from '../../lib/server/content';
import { cachedOg, OG_COLORS, type OgCard } from '../../lib/server/og';
import { imageUrl } from '../../lib/server/images';
import { env } from '../../lib/server/env';
import { localeOf, resolveExtraOg, under } from '../../lib/server/og-pages';
import { reviewLook, reviewsOn, reviewView } from '../../lib/server/reviews';

const SECTION_COLOR: Record<RouteKey, string> = {
  home: OG_COLORS.write,
  posts: OG_COLORS.write,
  about: OG_COLORS.signal,
  contact: OG_COLORS.signal,
  links: OG_COLORS.signal,
  year: OG_COLORS.write,
  privacy: OG_COLORS.signal,
  search: OG_COLORS.signal,
  downloads: OG_COLORS.signal,
  subscribe: OG_COLORS.write,
  newsletter: OG_COLORS.write,
  reviews: OG_COLORS.watch,
};

/** Adres → (bölüm, dil, kalan parça). Dil, adresin ön ekinden çıkar (/en/…, /de/…). */
function match(pathname: string): { key: RouteKey; locale: Locale; rest: string } | null {
  for (const key of ['home', ...ROUTE_KEYS] as RouteKey[]) {
    const hit = under(pathname, key);
    if (hit) return { key, ...hit };
  }
  return null;
}

function resolve(pathname: string, admin = false): { key: string; card: OgCard; draft?: boolean } | null {
  const s = getSettings();
  const site = siteName();
  const extra = resolveExtraOg(pathname, site, admin);
  if (extra) return extra;

  const m = match(pathname);
  if (!m) return null;
  const d = t(m.locale);
  const color = SECTION_COLOR[m.key];
  const tagline = localSetting(s, 'tagline', m.locale) || d.siteTagline;

  if (m.rest) {
    if (m.key !== 'posts') return null;
    // Yönetici taslağın kartını da görebilir (düzenleyicideki önizleme); ziyaretçi yalnızca yayındakini.
    const post = getPostBySlug(m.locale, m.rest) ?? (admin ? getPostBySlug(m.locale, m.rest, true) : null);
    if (!post) return null;
    const draft = post.post.status !== 'published' || !post.post.publishedAt || post.post.publishedAt.getTime() > Date.now();
    const date = post.post.publishedAt ?? post.post.createdAt;
    // Kapağı olan yazıda kart kapağın üzerine çizilir: her ağda aynı oran (1200×630) ve başlık görünür.
    const cover = post.cover ? imageUrl(post.cover, 1600) : null;
    // İnceleme: kart bölüm adı yerine "İnceleme" der, puan yıldızlarla ve alt satırın başında yazıyla gösterilir.
    const review = reviewView(m.locale, post);
    const rated = review?.ratingText ? `${review.ratingText}${review.suffix} · ` : '';
    // Büyük puan rozeti (Modüller → İncelemeler → Paylaşım kartında büyük puan).
    const badge = review?.rating && review.ratingText && reviewLook().ogBadge !== false ? { text: review.ratingText, of: review.suffix.replace(/^ \/ /, '/'), color: review.color } : null;
    return {
      draft,
      key: `post:${m.locale}:${post.post.id}:${post.post.updatedAt.getTime()}:${post.post.coverImageId ?? ''}:${post.cover?.originalKey ?? ''}:${post.cover?.focusX ?? ''},${post.cover?.focusY ?? ''}:${review ? `${review.rating}${review.scale}${badge ? `b${badge.text}${badge.color ?? ''}` : ''}` : ''}`,
      card: {
        site,
        color: review ? SECTION_COLOR.reviews : color,
        kicker: review ? d.review.label : d.nav.posts,
        rating: badge ? null : review?.rating,
        badge,
        title: post.tr.title,
        subtitle: rated + formatDate(date, m.locale) + (readingOptions().readingTime ? ` · ${readingMinutes(post.tr.body)} ${d.minutes}` : ''),
        cover: cover ? (cover.startsWith('http') ? cover : env.siteUrl + cover) : null,
        coverFocus: post.cover && post.cover.focusX !== null && post.cover.focusY !== null && post.cover.width && post.cover.height ? { x: post.cover.focusX, y: post.cover.focusY, ratio: post.cover.width / post.cover.height } : null,
      },
    };
  }
  // İncelemeler sayfası yalnızca modül açıkken vardır.
  if (m.key === 'reviews' && !reviewsOn()) return null;
  if (m.key === 'home') {
    return { key: `home:${m.locale}:${site}:${tagline}`, card: { site, color, kicker: d.personalArchive, title: site, subtitle: tagline } };
  }
  if (m.key === 'about') {
    const page = fallbacks(m.locale).map((l) => getPage('about', l)).find(Boolean) ?? null;
    const title = page?.page.title || d.nav.about;
    // Portre kartın içine, oranı korunarak yerleşir: dikey görsel 1200×630 karta kırpılmadan çıkar.
    const img = page?.image ?? null;
    const url = img ? imageUrl(img, 960) : null;
    const art = url ? { url: url.startsWith('http') ? url : env.siteUrl + url, ratio: img!.width && img!.height ? img!.width / img!.height : 4 / 5 } : null;
    return { key: `about:${m.locale}:${title}:${tagline}:${page?.page.imageId ?? ''}`, card: { site, color, kicker: d.nav.about, title, subtitle: tagline, art } };
  }
  const intro =
    m.key === 'contact' ? d.contactIntro : m.key === 'links' ? tagline : d.sectionIntro[m.key as keyof typeof d.sectionIntro];
  return { key: `sec:${m.locale}:${m.key}:${site}`, card: { site, color, kicker: site, title: d.nav[m.key], subtitle: intro } };
}

export const GET: APIRoute = async ({ params, locals }) => {
  const raw = params.path ?? '';
  if (!raw.endsWith('.png')) return new Response(null, { status: 404 });
  const stripped = raw.slice(0, -4);
  // Parametre çözülmüş gelir; sitenin adresleri (bkz. i18n → path) yüzde kodlamalıdır.
  const pathname = stripped === 'index' ? '/' : `/${stripped.split('/').map(encodeSegment).join('/')}`;
  const hit = resolve(pathname, locals.admin);
  if (!hit) return new Response(null, { status: 404 });
  try {
    const png = await cachedOg(hit.key, hit.card, localeOf(pathname).locale);
    return new Response(png as BodyInit, {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': hit.draft ? 'private, no-store' : 'public, max-age=86400, stale-while-revalidate=604800' },
    });
  } catch (err) {
    console.error('[og] the share card could not be generated:', err);
    return new Response(null, { status: 500 });
  }
};
