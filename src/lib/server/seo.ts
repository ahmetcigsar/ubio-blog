// schema.org yapılandırılmış verisi: arama motorları kişiyi, siteyi ve yazıları tanısın.
import { path, other, t, type Locale } from '../i18n';
import { getPage, getSettings, listLinks } from './content';
import { imageUrl, type ImageRow } from './images';
import { env } from './env';

const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);

export function personLd(locale: Locale) {
  const s = getSettings();
  const avatar = (getPage('about', locale) ?? getPage('about', other(locale)))?.image ?? null;
  const sameAs = listLinks()
    .map((l) => l.url)
    .filter((u) => /^https?:\/\//.test(u));
  return {
    '@type': 'Person',
    '@id': `${env.siteUrl}/#kisi`,
    name: s.name || 'Ahmet',
    url: env.siteUrl + path(locale, 'home'),
    description: (locale === 'tr' ? s.taglineTr : s.taglineEn) || t(locale).siteTagline,
    ...(avatar ? { image: abs(imageUrl(avatar, 960)) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function homeLd(locale: Locale) {
  const s = getSettings();
  return {
    '@context': 'https://schema.org',
    '@graph': [
      personLd(locale),
      {
        '@type': 'WebSite',
        '@id': `${env.siteUrl}/#site`,
        name: s.name || 'Ahmet',
        url: env.siteUrl + path(locale, 'home'),
        inLanguage: locale,
        publisher: { '@id': `${env.siteUrl}/#kisi` },
      },
    ],
  };
}

export function profileLd(locale: Locale) {
  return { '@context': 'https://schema.org', '@type': 'ProfilePage', mainEntity: personLd(locale) };
}

export function postLd(
  locale: Locale,
  p: { title: string; slug: string; description: string; publishedAt: Date; updatedAt: Date; tags: string[]; cover: ImageRow | null },
) {
  const url = env.siteUrl + path(locale, 'posts', p.slug);
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: p.title,
    description: p.description,
    url,
    mainEntityOfPage: url,
    inLanguage: locale,
    datePublished: p.publishedAt.toISOString(),
    dateModified: (p.updatedAt > p.publishedAt ? p.updatedAt : p.publishedAt).toISOString(),
    ...(p.tags.length ? { keywords: p.tags.join(', ') } : {}),
    image: p.cover ? abs(imageUrl(p.cover, 1600)) : `${env.siteUrl}/og${path(locale, 'posts', p.slug)}.png`,
    author: personLd(locale),
  };
}
