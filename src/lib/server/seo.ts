// schema.org yapılandırılmış verisi: arama motorları kişiyi, siteyi, yazıları ve sayfa hiyerarşisini tanısın.
import { path, t, type Locale } from '../i18n';
import { getAvatar, listLinks, siteIdentity } from './content';
import { describeLink, isSocial } from '../social';
import { imageUrl, type ImageRow } from './images';
import { env } from './env';
import { seoConfig } from './seo-config';
import { reviewKind, schemaRating } from '../reviews';
import type { ReviewView } from './reviews';
import type { PageKind } from '../../db/schema';
import type { FaqItem } from '../faq';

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

/** İnceleme (Reviews modülü): Review düğümü. Arama motorları puanı buradan okur; incelenen şeyin türü inceleme kategorisinden,
 *  "kim" alanı türün karşılığı olan özellikten (yönetmen, yazar, marka…) gelir. Puanı olmayan inceleme için düğüm yazılmaz:
 *  zengin sonuç puan ister, puansız düğüm Search Console'da eksik alan uyarısı olur. */
/** Türe özel bilgilerin (bkz. lib/reviews → REVIEW_FACTS) schema.org karşılıkları; karşılığı olmayan bilgi yazılmaz. */
function itemFacts(kind: ReviewView['kind'], f: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const org = (name: string) => ({ '@type': 'Organization', name });
  if (f.year) {
    const key = kind === 'Movie' ? 'dateCreated' : kind === 'TVSeries' ? 'startDate' : kind === 'Product' ? 'releaseDate' : ['Book', 'MusicAlbum', 'VideoGame'].includes(kind) ? 'datePublished' : null;
    if (key) out[key] = f.year;
  }
  if (f.runtime) out.duration = `PT${f.runtime}M`;
  if (f.seasons) out.numberOfSeasons = Number(f.seasons);
  if (f.pages) out.numberOfPages = Number(f.pages);
  if (f.publisher) out.publisher = org(f.publisher);
  if (f.isbn) out.isbn = f.isbn;
  if (f.tracks) out.numTracks = Number(f.tracks);
  if (f.label) out.recordLabel = org(f.label);
  if (f.platform && kind === 'VideoGame') out.gamePlatform = f.platform;
  if (f.platform && kind === 'SoftwareApplication') out.operatingSystem = f.platform;
  if (f.model) out.model = f.model;
  if (f.version) out.softwareVersion = f.version;
  if (f.price && f.currency && ['Product', 'SoftwareApplication', 'VideoGame', 'Course'].includes(kind)) out.offers = { '@type': 'Offer', price: f.price, priceCurrency: f.currency };
  if (f.cuisine) out.servesCuisine = f.cuisine;
  if (f.priceRange) out.priceRange = f.priceRange;
  if (f.hours && kind === 'LocalBusiness') out.openingHours = f.hours;
  if (f.date) out.startDate = f.date;
  if (f.venue) out.location = { '@type': 'Place', name: f.venue };
  if (f.length) out.timeRequired = `PT${f.length}H`;
  if (f.level) out.educationalLevel = f.level;
  return out;
}

function reviewNode(locale: Locale, url: string, image: string, dates: { datePublished: string; dateModified: string }, r: ReviewView) {
  if (!r.rating) return null;
  const kind = reviewKind(r.kind);
  const notes = (items: string[]) => ({ '@type': 'ItemList', itemListElement: items.map((name, i) => ({ '@type': 'ListItem', position: i + 1, name })) });
  return {
    '@type': 'Review',
    '@id': `${url}#inceleme`,
    url,
    inLanguage: locale,
    itemReviewed: {
      '@type': r.kind,
      name: r.item,
      image,
      ...(r.creator && kind.prop ? { [kind.prop[0]]: kind.prop[1] ? { '@type': kind.prop[1], name: r.creator } : r.creator } : {}),
      ...(r.url ? { sameAs: r.url } : {}),
      ...itemFacts(r.kind, r.factData),
    },
    reviewRating: { '@type': 'Rating', ...schemaRating(r.rating, r.scale, r.whole) },
    ...(r.verdict ? { reviewBody: r.verdict } : {}),
    ...(r.pros.length ? { positiveNotes: notes(r.pros) } : {}),
    ...(r.cons.length ? { negativeNotes: notes(r.cons) } : {}),
    ...dates,
    author: { '@id': PERSON_ID },
    publisher: { '@id': PERSON_ID },
    isPartOf: { '@id': `${url}#yazi` },
  };
}

/** `review`: yazı bir incelemeyse gösterilen hâli. `section`: kırıntı yolunun ilk adımı Yazılar değilse (incelemeler
 *  yazıların arasında gösterilmiyorsa İncelemeler); o zaman ardından inceleme kategorileri gelir. */
export function postLd(
  locale: Locale,
  p: { title: string; slug: string; description: string; summary?: string | null; publishedAt: Date; updatedAt: Date; tags: string[]; cover: ImageRow | null; words: number; comments: number; image?: string; category?: { name: string; path: string } | null; review?: ReviewView | null; section?: { name: string; path: string } },
) {
  const url = env.siteUrl + path(locale, 'posts', p.slug);
  const image = p.image ? abs(p.image) : p.cover ? abs(imageUrl(p.cover, 1600)) : `${env.siteUrl}/og${path(locale, 'posts', p.slug)}.png`;
  const dates = { datePublished: p.publishedAt.toISOString(), dateModified: (p.updatedAt > p.publishedAt ? p.updatedAt : p.publishedAt).toISOString() };
  const review = p.review ? reviewNode(locale, url, image, dates, p.review) : null;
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
      ...dates,
      wordCount: p.words,
      commentCount: p.comments,
      ...(p.category ? { articleSection: p.category.name } : {}),
      ...(p.tags.length ? { keywords: p.tags.join(', ') } : {}),
      image,
      author: personLd(locale),
      publisher: { '@id': PERSON_ID },
      isPartOf: { '@id': SITE_ID },
    },
    ...(review ? [review] : []),
    breadcrumbLd(locale, [
      ...(p.section ? [p.section, ...(p.review?.categories ?? [])] : [{ name: t(locale).nav.posts, path: path(locale, 'posts') }, ...(p.category ? [p.category] : [])]),
      { name: p.title, path: path(locale, 'posts', p.slug) },
    ]),
  );
}

/** Panelden eklenen sayfa: türüne göre düz sayfa, kişi tanıtımı, sık sorulan sorular ya da liste. */
export function sitePageLd(
  locale: Locale,
  p: { kind: PageKind; title: string; path: string; description?: string; publishedAt: Date | null; updatedAt: Date; cover: ImageRow | null; trail: { name: string; path: string }[]; faq: FaqItem[]; items: { name: string; path: string }[] },
) {
  const url = env.siteUrl + p.path;
  // Sorusu olmayan bir sayfa FAQPage diye bildirilmez: arama motorları boş soru listesini hata sayar.
  const type = p.kind === 'profile' ? 'ProfilePage' : p.kind === 'collection' ? 'CollectionPage' : p.kind === 'faq' && p.faq.length ? 'FAQPage' : 'WebPage';
  const published = p.publishedAt && p.publishedAt < p.updatedAt ? p.publishedAt : p.updatedAt;
  const main =
    type === 'ProfilePage'
      ? personLd(locale)
      : type === 'FAQPage'
        ? p.faq.map((x) => ({ '@type': 'Question', name: x.question, acceptedAnswer: { '@type': 'Answer', text: x.answer } }))
        : type === 'CollectionPage' && p.items.length
          ? { '@type': 'ItemList', numberOfItems: p.items.length, itemListElement: p.items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, url: env.siteUrl + x.path })) }
          : null;
  return graphLd(
    {
      '@type': type,
      '@id': `${url}#sayfa`,
      name: p.title,
      ...(p.description ? { description: p.description } : {}),
      url,
      inLanguage: locale,
      datePublished: published.toISOString(),
      dateModified: p.updatedAt.toISOString(),
      ...(p.cover ? { primaryImageOfPage: { '@type': 'ImageObject', url: abs(imageUrl(p.cover, 1600)) } } : {}),
      isPartOf: { '@id': SITE_ID },
      ...(type === 'ProfilePage' ? {} : { author: personLd(locale) }),
      ...(main ? { mainEntity: main } : {}),
    },
    breadcrumbLd(locale, [...p.trail, { name: p.title, path: p.path }]),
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
