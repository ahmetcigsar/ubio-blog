// Sayfanın çerçevesinin verisi: menü, alt bilgi, hesaplar, diller ve duyuru. Sitenin kendi çerçevesi (layouts/Frame.astro) ile
// kod temalarının Layout.astro'su aynı nesneyi okur; alan adları temalara verilmiş bir sözdür (bkz. docs/code-themes.md).
import { feedPath, languages, path, t, type Locale, type RouteKey } from '../i18n';
import { isExternal, type MenuIcon, type MenuLook } from '../menu';
import { describeLink, isSocial } from '../social';
import { activeYears, countPosts, getSettings, listLinks, siteIdentity } from './content';
import { hasPublicDownloads } from './downloads';
import { moduleHiddenPages } from './modules';
import { newsletterOn } from './newsletter';
import { pageByPath, pageLive, pagePath } from './pages';
import { listReviews } from './reviews';
import type { appearance } from './site-settings';

/** Menüdeki ya da alt bilgideki bir bağlantı. */
export interface FrameItem<K extends string = string> {
  key: K;
  href: string;
  label: string;
  /** Açık olan sayfa. */
  current: boolean;
  /** Yeni sekmede açılır. */
  external: boolean;
  /** Panelde seçilen renk (bölüm rengi ya da #rrggbb). */
  tone?: string;
  /** Panelde seçilen simge (bkz. components/MenuIcon.astro). */
  icon?: MenuIcon;
}
/** Yazılar ve İncelemeler: sayılarıyla birlikte. */
export interface FrameSection extends FrameItem<'posts' | 'reviews'> {
  count: number;
  /** Sayının adı: "yazı", "inceleme". */
  unit: string;
}
type Top = 'about' | 'contact';
type More = 'downloads' | 'links';

export type SiteFrame = ReturnType<typeof siteFrame>;

export interface FrameInput {
  current?: RouteKey;
  /** Açılan sayfanın adresi (sorgusuz). */
  selfPath: string;
  /** Dil seçici: sitenin diğer dilleri ve bu sayfanın o dildeki adresi. */
  others: { code: Locale; name: string; href: string }[];
  look: ReturnType<typeof appearance>;
  /** Sayfa abonelik formunu kendi içinde gösteriyor. */
  ownSubscribe?: boolean;
}

export function siteFrame(locale: Locale, { current, selfPath, others, look, ownSubscribe = false }: FrameInput) {
  const d = t(locale);
  const identity = siteIdentity(locale);
  const hasDownloads = hasPublicDownloads();
  // Site ayarlarında menüden çıkarılan sayfalar (adresleri çalışmaya devam eder).
  const hidden = new Set([...(getSettings().hidden ?? '').split(',').filter(Boolean), ...moduleHiddenPages()]);
  // Ögelere Site → Menü ve ana sayfa'da verilen adlar yalnızca menülerde kullanılır; sayfanın kendi adı değişmez.
  const lookOf = (key: string): MenuLook => look.menuLooks[key] ?? {};
  const item = <K extends keyof typeof d.nav & RouteKey>(key: K): FrameItem<K> => ({
    key, href: path(locale, key), label: look.menuNames[key]?.[locale] ?? d.nav[key], current: current === key, external: false, ...lookOf(key),
  });

  // Menü iki gruptan oluşur: bölümler (sayılarıyla) ve sayfalar. İncelemeler (Reviews modülü) bu dilde yayımlanmış inceleme
  // varsa Yazılar'ın yanında ikinci bölümdür. Her bölümün kendi rengi vardır.
  const reviewCount = hidden.has('reviews') ? 0 : listReviews(locale).length;
  const sections: FrameSection[] = [];
  if (!hidden.has('posts')) {
    const count = countPosts(locale);
    sections.push({ ...item('posts'), tone: lookOf('posts').tone ?? 'write', count, unit: d.postsUnitN({ n: count }) });
  }
  if (reviewCount) sections.push({ ...item('reviews'), tone: lookOf('reviews').tone ?? 'watch', count: reviewCount, unit: d.review.unit({ n: reviewCount }) });

  const pages = (['about', 'contact'] as const satisfies Top[]).filter((key) => !hidden.has(key)).map((key) => item(key));
  // Geniş ekranda yalnızca alt bilgide duran sayfalar; mobil menüde katlanır bir grupta.
  const more = (['downloads', 'links'] as const satisfies More[]).filter((key) => !hidden.has(key) && (key !== 'downloads' || hasDownloads)).map((key) => item(key));

  // Elle eklenen bağlantılar: ayrıca seçilmediyse dış adresler yeni sekmede açılır. Panelden eklenen sayfaya giden bağlantı
  // ziyaretçinin dilindeki adrese gider; sayfa yayında değilse bağlantı gizlenir.
  const links = look.menuLinks.filter((l) => !l.off).flatMap((l): FrameItem<'ek'>[] => {
    const page = isExternal(l.url) ? null : pageByPath(l.url);
    if (page && !pageLive(page)) return [];
    const href = page ? pagePath(page, locale) : l.url;
    return [{ key: 'ek', href, label: l.names?.[locale] ?? l.label, current: href === selfPath, external: l.newTab ?? isExternal(l.url), tone: l.tone, icon: l.icon }];
  });

  const footer: FrameItem[] = [
    ...(['about', 'contact', 'downloads', 'links', 'year', 'newsletter'] as const)
      // Yıl özeti: hiç içerik yokken sayfa 404 verir, bağlantısı da gösterilmez.
      .filter((key) => !hidden.has(key) && (key !== 'downloads' || hasDownloads) && (key !== 'year' || activeYears(locale).length > 0))
      .map((key) => item(key)),
    ...links,
  ];

  return {
    locale,
    /** Sayfanın dilindeki sözcükler (menü, düğme ve başlık metinleri). */
    d,
    site: { name: identity.name, tagline: identity.tagline || d.siteTagline, job: identity.job || null, description: identity.description || null, home: path(locale, 'home') },
    /** Bölümler: Yazılar ve varsa İncelemeler. */
    sections,
    /** Hakkımda ve İletişim. */
    pages,
    /** Panelden eklenen bağlantılar. */
    links,
    /** Üçü birlikte, menü sırasıyla. */
    menu: [...sections, ...pages, ...links] as FrameItem[],
    /** İndirilenler ve Bağlantılar. */
    more,
    /** Alt bilgideki sayfalar. */
    footer,
    /** Sitenin diğer dilleri; tek dilliyse boş. */
    languages: others,
    language: { code: locale, name: languages().find((l) => l.code === locale)?.name ?? locale },
    /** Alt bilgide gösterilen hesaplar. */
    socials: listLinks('footer').map((l) => describeLink(l, locale)).filter(isSocial),
    search: { href: path(locale, 'search'), label: d.searchLabel, current: current === 'search' },
    privacy: { href: path(locale, 'privacy'), label: d.nav.privacy },
    rss: { href: feedPath(locale), label: d.rss },
    /** Alt bilgi notu (Site → Menü ve ana sayfa). */
    note: look.footer || null,
    year: new Date().getFullYear(),
    announcement: look.announcement,
    /** Alt bilgide abonelik formu gösterilsin mi: e-bülten açık ve sayfa kendi formunu göstermiyor. */
    subscribe: newsletterOn() && current !== 'subscribe' && !ownSubscribe,
  };
}
