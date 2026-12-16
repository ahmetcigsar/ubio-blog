// schema.org yapılandırılmış verisi: arama motorları kişiyi, siteyi, yazıları ve sayfa hiyerarşisini tanısın.
import { path, t, type Locale } from '../i18n';
import { getAvatar, listLinks, siteIdentity } from './content';
import { describeLink, isSocial } from '../social';
import { imageUrl, type ImageRow } from './images';
import { env } from './env';
import { seoConfig } from './seo-config';

const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);
export const PERSON_ID = `${env.siteUrl}/#kisi`;
const SITE_ID = `${env.siteUrl}/#site`;

const split = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

export function personLd(locale: Locale) {
  const id = siteIdentity(locale);
  const avatar = getAvatar();
  // sameAs "bu kişi aynı zamanda şu profildir" demektir: yalnızca tanınan sosyal hesaplar, keyfi düğmeler değil.
  const sameAs = listLinks()
    .filter((l) => isSocial(describeLink(l, locale, t(locale).emailLabel)))
    .map((l) => l.url)
    .filter((u) => /^https?:\/\//.test(u));
  // SEO → Şema: site bir kişiyi ya da bir kuruluşu temsil eder (Bilgi Grafiği).
  const { schema } = seoConfig();
  const org = schema.entity === 'Organization';
  const image = avatar ? abs(imageUrl(avatar, 960)) : null;
  return {
    '@type': schema.entity,
    '@id': PERSON_ID,
    name: schema.name || id.name,
    url: env.siteUrl + path(locale, 'home'),
    description: id.tagline || t(locale).siteTagline,
    ...(id.job && !org ? { jobTitle: id.job } : {}),
    // SEO → Şema: uzmanlık konuları, çalışılan yer ve okullar (kişide); kuruluşta yalnızca konular.
    ...(schema.knowsAbout ? { knowsAbout: split(schema.knowsAbout) } : {}),
    ...(!org && schema.worksFor ? { worksFor: { '@type': 'Organization', name: schema.worksFor, ...(schema.worksForUrl ? { url: schema.worksForUrl } : {}) } } : {}),
    ...(!org && schema.alumniOf ? { alumniOf: split(schema.alumniOf).map((name) => ({ '@type': 'EducationalOrganization', name })) } : {}),
    ...(image ? (org ? { logo: image } : { image }) : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function homeLd(locale: Locale) {
  const id = siteIdentity(locale);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      personLd(locale),
      {
        '@type': 'WebSite',
        '@id': SITE_ID,
        name: id.name,
        url: env.siteUrl + path(locale, 'home'),
        inLanguage: locale,
        publisher: { '@id': PERSON_ID },
      },
    ],
  };
}

/** Hakkımda sayfası: kişiyi anlatan profil sayfası ve sitedeki yeri. */
export function profileLd(locale: Locale, trail: { name: string; path: string }[] = []) {
  const page = { '@type': 'ProfilePage', mainEntity: personLd(locale) };
  return trail.length ? graphLd(page, breadcrumbLd(locale, trail)) : { '@context': 'https://schema.org', ...page };
}

/** Yalnızca sayfanın sitedeki yeri (İletişim, Bağlantılar, Yıl özeti gibi sayfalar). */
export const trailLd = (locale: Locale, trail: { name: string; path: string }[]) => graphLd(breadcrumbLd(locale, trail));

/** Sayfanın sitedeki yeri: Ana sayfa › Yazılar › Başlık. Son öğe sayfanın kendisidir. */
export function breadcrumbLd(locale: Locale, trail: { name: string; path: string }[]) {
  const items = [{ name: siteIdentity(locale).name, path: path(locale, 'home') }, ...trail];
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, item: env.siteUrl + x.path })),
  };
}

/** Birden çok düğümü tek bir JSON-LD belgesinde toplar. */
export const graphLd = (...nodes: Record<string, unknown>[]) => ({ '@context': 'https://schema.org', '@graph': nodes });

export function postLd(
  locale: Locale,
  p: { title: string; slug: string; description: string; summary?: string | null; publishedAt: Date; updatedAt: Date; tags: string[]; cover: ImageRow | null; words: number; comments: number; image?: string; mentions?: { type: string; name: string; path: string; sameAs?: string | null }[]; category?: { name: string; path: string } | null },
) {
  const url = env.siteUrl + path(locale, 'posts', p.slug);
  return graphLd(
    {
      '@type': seoConfig().schema.article,
      '@id': `${url}#yazi`,
      headline: p.title,
      description: p.description,
      // Kısa yanıt (GEO): yazının sorusuna doğrudan yanıt; asistanlar ve arama motorları özeti buradan alabilir.
      ...(p.summary ? { abstract: p.summary } : {}),
      url,
      mainEntityOfPage: url,
      inLanguage: locale,
      datePublished: p.publishedAt.toISOString(),
      dateModified: (p.updatedAt > p.publishedAt ? p.updatedAt : p.publishedAt).toISOString(),
      wordCount: p.words,
      commentCount: p.comments,
      ...(p.category ? { articleSection: p.category.name } : {}),
      ...(p.tags.length ? { keywords: p.tags.join(', ') } : {}),
      image: p.image ? abs(p.image) : p.cover ? abs(imageUrl(p.cover, 1600)) : `${env.siteUrl}/og${path(locale, 'posts', p.slug)}.png`,
      // Yazının bağlantı verdiği kayıtlar (film, kitap, albüm): arama motoru yazıyı o eserlerle ilişkilendirir.
      ...(p.mentions?.length
        ? { mentions: p.mentions.map((m) => ({ '@type': m.type, name: m.name, url: env.siteUrl + m.path, ...(m.sameAs ? { sameAs: m.sameAs } : {}) })) }
        : {}),
      author: personLd(locale),
      publisher: { '@id': PERSON_ID },
      isPartOf: { '@id': SITE_ID },
    },
    breadcrumbLd(locale, [
      { name: t(locale).nav.posts, path: path(locale, 'posts') },
      ...(p.category ? [p.category] : []),
      { name: p.title, path: path(locale, 'posts', p.slug) },
    ]),
  );
}

/** Yazı listesi (blog ana sayfası ve etiket sayfaları). */
export function blogLd(locale: Locale, o: { name: string; path: string; trail: { name: string; path: string }[]; posts: { title: string; slug: string; publishedAt: Date }[] }) {
  return graphLd(
    {
      '@type': 'Blog',
      name: o.name,
      url: env.siteUrl + o.path,
      inLanguage: locale,
      author: { '@id': PERSON_ID },
      blogPost: o.posts.map((p) => ({
        '@type': 'BlogPosting',
        headline: p.title,
        url: env.siteUrl + path(locale, 'posts', p.slug),
        datePublished: p.publishedAt.toISOString(),
      })),
    },
    breadcrumbLd(locale, o.trail),
  );
}

/** Kayıt listeleri ve elle sıralanan listeler. */
export function collectionLd(locale: Locale, o: { name: string; path: string; trail: { name: string; path: string }[]; items: { name: string; path: string }[] }) {
  return graphLd(
    {
      '@type': 'CollectionPage',
      name: o.name,
      url: env.siteUrl + o.path,
      inLanguage: locale,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: o.items.length,
        itemListElement: o.items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, url: env.siteUrl + x.path })),
      },
    },
    breadcrumbLd(locale, o.trail),
  );
}
