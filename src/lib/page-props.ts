// Ziyaretçi sayfalarının kabuğuna (layouts/Base.astro) verilen bilgiler: başlık, açıklama, dil karşılıkları, paylaşım kartı.
import type { Locale, RouteKey } from './i18n';
import type { TitleKind } from './server/seo-config';

export interface PageProps {
  title?: string;
  description?: string;
  /** Paylaşım kartının başlığı ve açıklaması (og:, twitter:); verilmezse sayfa başlığı ve açıklaması. */
  ogTitle?: string;
  ogDescription?: string;
  image?: string;
  current?: RouteKey;
  /** Sayfanın başka bir dildeki adresi (hreflang); o dilde karşılığı yoksa null. Verilmezse sayfanın türünden
   *  (current) çıkarılır; `null` verilirse hreflang yazılmaz. Dil seçici karşılığı olmayan dilde o dilin
   *  `langPath` adresine, o da yoksa ana sayfasına gider. */
  altPath?: ((locale: Locale) => string | null) | null;
  /** Dil seçicinin gideceği adres; hreflang yazılmadan yalnızca seçiciyi yönlendirir. */
  langPath?: (locale: Locale) => string;
  /** Asıl adres bu sayfa değilse (kopya içerik, sayfalama) canonical buraya yazılır. Sorgu içerebilir. */
  canonicalPath?: string;
  /** Open Graph türü; verilmezse yazılar "article", diğerleri "website". */
  ogType?: string;
  /** Paylaşım kartı başka bir sayfanınkiyle aynıysa o sayfanın adresi (örn. etiket sayfaları için /yazilar). */
  ogPath?: string;
  article?: { publishedAt: Date; modifiedAt?: Date; tags?: string[] };
  noindex?: boolean;
  /** Sayfa paylaşıldığında büyük görselli kart gösterilsin mi. Dizine girmeyen bir sayfa da paylaşılabilir
   *  (örn. notsuz kayıt); verilmezse dizine girme kuralını izler. */
  shareable?: boolean;
  /** Paylaşım kartının sürümü (içerik değişince değişen bir değer). Sosyal ağlar görseli adrese göre
   *  önbelleğe aldığından adres değişmezse eski kart uzun süre görünür. */
  ogVersion?: string | number;
  /** Paylaşım görselinin açıklaması; verilmezse sayfa başlığı. */
  imageAlt?: string;
  /** `image` verildiyse piksel boyutu (og:image:width/height): paylaşan ağ kartı görseli indirmeden yerleştirir. */
  imageSize?: { width: number; height: number } | null;
  /** Sayfanın yapay zekâ asistanları için Markdown sürümü (SEO → Yapay zekâ): <link rel="alternate" type="text/markdown">. */
  markdownPath?: string;
  /** Arama motorları için yapılandırılmış veri (schema.org). */
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
  /** Sayfa abonelik formunu kendi içinde gösteriyorsa alt bilgideki ikinci form çizilmez. */
  ownSubscribe?: boolean;
  /** Başlık şablonunun türü (SEO → Başlıklar); verilmezse yazılar "post", diğerleri "page". */
  seoKind?: TitleKind;
  /** Şablondaki ek değişkenler. */
  seoVars?: Record<string, string | number | null | undefined>;
}
