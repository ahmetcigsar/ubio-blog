// Sitenin sayfa dosyaları ve dilden bağımsız adresleri. Veritabanına dokunmaz.
//
// Sayfa dosyaları İngilizce adlıdır (src/pages/posts, lists, now…) ve bu adlar iç adrestir. Ziyaretçinin gördüğü adres
// dilin kendi sözcüklerinden oluşur (/yazilar, /en/posts, /de/beitraege); ara katman onu dosyaya çevirir
// (bkz. i18n → resolveLocalePath). Hangi dilin varsayılan olduğu dosyaları etkilemez.

/** Adres sözcüğü anahtarı → sayfa dosyasının adı. */
export const FILE_WORDS = {
  posts: 'posts', about: 'about', contact: 'contact', links: 'links', year: 'year', privacy: 'privacy', search: 'search', now: 'now',
  stats: 'stats', lists: 'lists', downloads: 'downloads', subscribe: 'subscribe', newsletter: 'newsletter', tag: 'tag', tags: 'tags', seriesIndex: 'series', category: 'category', log: 'log',
} as const;

/** Kategoriler, kayıtları ve serbest sayfalar: adresleri kullanıcı seçtiği için ayrı bir iç klasördedir; dosya adlarıyla çakışmaz. */
export const CATEGORY_DIR = '/category';

/** Dili olmayan adresler: panel, API, görseller, yazı tipleri, sağlık denetimi. Kategori, sayfa ya da dil kodu bunlardan biri olamaz. */
export const SYSTEM_SEGMENTS = new Set([
  'admin', 'yonetim', 'api', 'og', 'media', 'dev-media', 'yazi-tipi', 'theme-files', 'saglik', 'sitemap', 'robots', 'manifest', 'favicon', '404', '500', '.well-known',
]);

/** Adresin ilk parçası sitenin dilden bağımsız bir adresine mi ait (derlenmiş dosyalar ve geliştirme sunucusunun yolları dahil). */
export const isSystemSegment = (head: string) => SYSTEM_SEGMENTS.has(head) || head.startsWith('_') || head.startsWith('@');

/** İç adresin n. parçası (0'dan başlar, çözülmüş hâliyle). Uç noktalar (rss.xml.ts, [slug].md.ts) parametrelerini buradan okur:
 *  Astro, ara katmanda yeniden yazılan istekte uç noktaya yeni dosyanın değil eski adresin `params` değerini verir. */
export function internalSegment(internal: string | undefined, n: number) {
  const raw = internal?.split('/')[n + 1] ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
