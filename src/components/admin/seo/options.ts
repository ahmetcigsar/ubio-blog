// SEO sayfasının form seçenekleri: hem bölümler hem de kayıt işleyicisi kullanır.
import type { SeoConfig, TitleKind } from '../../../lib/server/seo-config';

export const TITLE_KINDS: { key: TitleKind; label: string; hint: string }[] = [
  { key: 'post', label: 'Yazılar', hint: '%title%: yazının arama başlığı, yoksa başlığı' },
  { key: 'record', label: 'Kayıtlar', hint: 'Film, kitap, albüm sayfaları: %category%, %creator%, %year% kullanılabilir' },
  { key: 'category', label: 'Kategori sayfaları', hint: 'İzlediklerim, Okuduklarım…' },
  { key: 'tag', label: 'Etiket sayfaları', hint: '%title%: #etiket' },
  { key: 'list', label: 'Listeler', hint: 'Elle sıralanan listeler' },
  { key: 'page', label: 'Diğer sayfalar', hint: 'Hakkımda, İletişim, Yazılar, Yıl özeti…' },
];
export const NOINDEX: { key: keyof SeoConfig['noindex']; label: string; hint: string }[] = [
  { key: 'thinRecords', label: 'Notu olmayan kayıtlar', hint: 'Yalnızca kapak, ad ve puandan oluşan sayfalar “ince içerik” sayılır. Önerilir.' },
  { key: 'sparseTags', label: 'Tek yazılı etiket sayfaları', hint: 'Bir yazıdan ibaret etiket sayfası yazının kopyası gibidir. Önerilir.' },
  { key: 'tags', label: 'Bütün etiket sayfaları', hint: 'Etiket sayfalarının hiçbiri dizine girmez.' },
  { key: 'paginated', label: 'Sayfalamanın 2. ve sonraki sayfaları', hint: 'Arşivlerin ilk sayfası dizinde kalır.' },
  { key: 'categories', label: 'Kategori sayfaları', hint: 'Kayıtların kendisi kurallara göre dizine girmeye devam eder.' },
  { key: 'lists', label: 'Listeler', hint: 'Listeler sayfası ve her liste.' },
  { key: 'years', label: 'Yıl özeti sayfaları', hint: '/ozet/2026 gibi sayfalar.' },
];
export const SITEMAP: { key: keyof SeoConfig['sitemap']; label: string }[] = [
  { key: 'posts', label: 'Yazılar ve yazı listesi' },
  { key: 'categories', label: 'Kategori sayfaları' },
  { key: 'records', label: 'Kayıtlar (dizine girenler)' },
  { key: 'lists', label: 'Listeler' },
  { key: 'tags', label: 'Etiket sayfaları' },
  { key: 'years', label: 'Yıl özetleri' },
  { key: 'pages', label: 'Sabit sayfalar (Hakkımda, İletişim, Bağlantılar, Gizlilik…)' },
];
export const VERIFY = [
  { key: 'google', label: 'Google Search Console', hint: 'google-site-verification' },
  { key: 'bing', label: 'Bing Webmaster Tools', hint: 'msvalidate.01' },
  { key: 'yandex', label: 'Yandex Webmaster', hint: 'yandex-verification' },
  { key: 'pinterest', label: 'Pinterest', hint: 'p:domain_verify' },
  { key: 'baidu', label: 'Baidu', hint: 'baidu-site-verification' },
] as const;
