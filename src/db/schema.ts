import { sqliteTable, text, integer, real, blob, uniqueIndex, index, primaryKey, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { ItemSeo } from '../lib/item-seo';
import { sql } from 'drizzle-orm';

const now = sql`(unixepoch())`;
const ts = (name: string) => integer(name, { mode: 'timestamp' });

/** BCP 47 dil kodu (tr, en, de, pt-BR…). Dillerin listesi `languages` tablosundadır. */
export type Locale = string;
/** Varsayılan dil (Türkçe) dışındaki dillerin metinleri: { en: { title: '…' }, de: { … } }.
 *  Varsayılan dilin metni tablonun kendi sütunlarındadır; bir dilde boş olan alan sırayla İngilizceye ve Türkçeye düşer. */
export type I18n<F extends string> = Record<Locale, Partial<Record<F, string>>>;
export type ImageVariant = { w: number; h: number; format: 'avif' | 'webp' | 'jpeg'; key: string };

/** Medya kütüphanesindeki dosyanın türü. Görsel dışındakiler (video, ses, PDF, SVG) boyutlandırılmaz: özgün dosya sunulur. */
export type FileKind = 'image' | 'svg' | 'video' | 'audio' | 'pdf';

/** Depoda saklanan görseller ve dosyalar. `variants` önceden üretilmiş AVIF/WebP boyutlarıdır. */
export const images = sqliteTable(
  'images',
  {
    id: text('id').primaryKey(),
    originalKey: text('original_key').notNull(),
    width: integer('width'),
    height: integer('height'),
    variants: text('variants', { mode: 'json' }).$type<ImageVariant[]>().notNull().default([]),
    /** Alt metin (görsel dışı dosyada başlık). Dile özel metin `alts` içindedir; o dilde yoksa bu kullanılır. */
    alt: text('alt'),
    alts: text('alts', { mode: 'json' }).$type<Record<Locale, string>>().notNull().default({}),
    kind: text('kind').$type<FileKind>().notNull().default('image'),
    /** Yüklenen dosyanın adı (arama ve gösterim için; adreste kullanılmaz). */
    name: text('name'),
    /** Özgün dosyanın ve bütün dosyaların (özgün + boyutlar) bayt cinsinden büyüklüğü. */
    bytes: integer('bytes'),
    totalBytes: integer('total_bytes'),
    /** Saklanan özgün dosyanın SHA-256 özeti: aynı dosya ikinci kez yüklenmez. Boşsa görsel henüz taranmamıştır
     *  (bkz. images.ts → backfillTick). */
    hash: text('hash'),
    /** Baskın renk (#rrggbb): görsel yüklenirken yerinde bu renk görünür. */
    color: text('color'),
    /** Odak noktası (yüzde): kırpılan kapaklarda ve paylaşım kartında bu nokta görünür kalır. Boşsa orta. */
    focusX: integer('focus_x'),
    focusY: integer('focus_y'),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    /** Yedek deposuna kopyalanan özgün dosyanın anahtarı; `originalKey`den farklıysa yedek eskidir. */
    backupKey: text('backup_key'),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('images_hash_idx').on(t.hash)],
);

/** Silinen görseller (Medya → Çöp kutusu): satır JSON olarak saklanır, dosyaları depoda `trash/` önekinde bekler.
 *  45 gün içinde aynı kimlik ve adreslerle geri alınabilir; süre dolunca kalıcı silinir. */
export const imageTrash = sqliteTable('image_trash', {
  id: text('id').primaryKey(),
  data: text('data').notNull(),
  deletedAt: ts('deleted_at').notNull().default(now),
});

/** Yazıların kategorileri (Teknoloji, Seyahat…): her yazının en çok bir kategorisi olur. Kayıtların bölümleri
 *  (İzlediklerim, Oyunlar…) ayrı bir şeydir: `categories` tablosundadır ve panelde "Bölümler" adını taşır.
 *  Sitedeki adres /yazilar/kategori/<adres> · /en/posts/category/<adres>. */
export const postCategories = sqliteTable(
  'post_categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    intro: text('intro'),
    /** Diğer dillerdeki başlık, adres ve giriş. */
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'title' | 'slug' | 'intro'>>().notNull().default({}),
    /** Kategori sayfasına özel arama başlığı, açıklama ve noindex (SEO modülü). */
    seo: text('seo', { mode: 'json' }).$type<ItemSeo>().notNull().default({}),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('post_category_slug_idx').on(t.slug)],
);

export const posts = sqliteTable('posts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  status: text('status', { enum: ['draft', 'published'] }).notNull().default('draft'),
  /** Yazının kategorisi; boşsa kategorisiz. Kategori silinince yazı kategorisiz kalır. */
  categoryId: integer('category_id').references((): AnySQLiteColumn => postCategories.id, { onDelete: 'set null' }),
  coverImageId: text('cover_image_id').references(() => images.id, { onDelete: 'set null' }),
  commentsOpen: integer('comments_open', { mode: 'boolean' }).notNull().default(true),
  /** Öne çıkarılan yazı: yazı listesinin ve ana sayfanın başında durur. */
  featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
  publishedAt: ts('published_at'),
  /** Abonelere e-postayla duyurulduğu an (bir kez gönderilir). */
  notifiedAt: ts('notified_at'),
  /** Duyurunun gönderildiği abone sayısı; duyuru atlandıysa 0, eski kayıtlarda boş. */
  notifiedCount: integer('notified_count'),
  /** Yayımlanınca abonelere duyurulsun mu (yazı başına kapatılabilir). */
  announce: integer('announce', { mode: 'boolean' }).notNull().default(true),
  /** Taslağı oturum açmadan okutan gizli bağlantının belirteci; boşsa bağlantı kapalıdır. */
  previewToken: text('preview_token'),
  /** SEO: yazı arama motorlarının dizinine girmesin (sayfa açılır, site haritasında yer almaz). */
  seoNoindex: integer('seo_noindex', { mode: 'boolean' }).notNull().default(false),
  /** Paylaşım kartına kapaktan farklı bir görsel (bütün dillerde aynı); boşsa kapak ya da üretilen kart. */
  socialImageId: text('social_image_id').references((): AnySQLiteColumn => images.id, { onDelete: 'set null' }),
  createdAt: ts('created_at').notNull().default(now),
  updatedAt: ts('updated_at').notNull().default(now),
  /** Metnin (başlık ya da gövde) son değiştiği an: sitedeki "Güncellendi" tarihi, dateModified ve site haritası.
   *  Yorumu açmak ya da öne çıkarmak gibi ayar değişiklikleri bunu değiştirmez. Boşsa updatedAt kullanılır. */
  contentUpdatedAt: ts('content_updated_at'),
  /** Çöp kutusu: silinen yazı 30 gün burada bekler (taslağa döner, sitede görünmez), sonra kalıcı silinir. */
  deletedAt: ts('deleted_at'),
  /** Yazının ilk kez yayında göründüğü an: yayın olayları (webhook, sosyal ağ, webmention) yalnızca bir kez tetiklenir. */
  liveAt: ts('live_at'),
  /** Yayımlanınca Bluesky ve Mastodon'da paylaşılsın. */
  syndicate: integer('syndicate', { mode: 'boolean' }).notNull().default(false),
  /** Paylaşılan gönderilerin adresleri. */
  syndicated: text('syndicated', { mode: 'json' }).$type<{ bluesky?: string; mastodon?: string }>(),
});

/** Her yazı bir ya da iki dilde bulunabilir; çeviri zorunlu değildir. */
export const postTranslations = sqliteTable(
  'post_translations',
  {
    postId: integer('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
    locale: text('locale').$type<Locale>().notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    excerpt: text('excerpt'),
    /** Arama sonucu ve paylaşım kartı için başlık ve açıklama; boşsa başlık ve özet kullanılır. */
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    /** SEO analizinin ölçtüğü odak anahtar kelime(ler), virgülle; sitede gösterilmez. */
    focusKeyword: text('focus_keyword'),
    /** SEO: asıl adres başka bir sayfaysa (yazı başka yerde de yayımlandıysa) o adres; boşsa yazının kendisi. */
    canonicalUrl: text('canonical_url'),
    /** Paylaşım kartının başlığı ve açıklaması (og:title, og:description); boşsa arama alanları kullanılır. */
    socialTitle: text('social_title'),
    socialDescription: text('social_description'),
    /** Yapay zekâ (GEO): yazının sorusuna iki üç cümlelik doğrudan yanıt. Markdown sürümünün, llms-full.txt'nin ve
     *  şemanın (abstract) başına girer; SEO → Yapay zekâ'dan açılırsa sitede de yazının başında görünür. */
    summary: text('summary'),
    body: text('body').notNull().default(''),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    /** Seri: aynı adı taşıyan yazılar (aynı dilde) yayın sırasıyla birbirine bağlanır; boşsa seri yok. */
    series: text('series'),
    /** E-bülten: yazının duyuru e-postasının başına eklenen kısa kişisel not; boşsa not yok. */
    newsletterNote: text('newsletter_note'),
    /** Bu dildeki başlığın ya da metnin son değiştiği an. Varsayılan dildeki metin bir çeviriden sonra değiştiyse
     *  o çeviri "eski" sayılır (gözden geçirilince "Güncel say" ile yenilenir). */
    contentUpdatedAt: ts('content_updated_at'),
    /** Yazı listesinin SEO puanı ve en önemli eksiği. `key` puanı etkileyen her şeyin özetidir (metin, odak kelime
     *  havuzu, başlık şablonu, panel dili); değişince liste puanı yeniden hesaplayıp buraya yazar. Bellekte tutulsaydı
     *  Cloudflare'de site her uykudan uyandığında bütün yazılar yeniden analiz edilirdi. */
    seoCache: text('seo_cache', { mode: 'json' }).$type<{ key: string; score: number; tip: string | null }>(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.locale] }), uniqueIndex('post_slug_idx').on(t.locale, t.slug)],
);

export const comments = sqliteTable(
  'comments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** Yorumun yeri: bir yazı ya da bir liste; ikisinden yalnızca biri doludur. */
    postId: integer('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    listId: integer('list_id').references((): AnySQLiteColumn => lists.id, { onDelete: 'cascade' }),
    /** Yanıt ise yanıtlanan yorum (tek düzey). */
    parentId: integer('parent_id').references((): AnySQLiteColumn => comments.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email'),
    body: text('body').notNull(),
    locale: text('locale').$type<Locale>().notNull().default('tr'),
    status: text('status', { enum: ['pending', 'approved', 'spam'] }).notNull().default('pending'),
    isAuthor: integer('is_author', { mode: 'boolean' }).notNull().default(false),
    /** Yorumcu, yorumu yayımlanınca e-postayla haber almak istedi (gönderilince sıfırlanır). */
    notify: integer('notify', { mode: 'boolean' }).notNull().default(false),
    ipHash: text('ip_hash'),
    /** Webmention: bahseden sayfanın adresi (yorum yerine başka bir sitedeki yazı). */
    source: text('source'),
    /** Spam sayılma nedeni: blocked | word | links | manual (bkz. lib/server/spam). */
    spamReason: text('spam_reason'),
    /** Yönetici gelen kutusunda gördü mü. Beklemeden yayımlanan (güvenilen yorumcu) yorum görülene kadar açık sayılır. */
    seen: integer('seen', { mode: 'boolean' }).notNull().default(true),
    /** Yönetici metni düzenlediyse o an. */
    editedAt: ts('edited_at'),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('comment_email_idx').on(t.email), index('comment_post_idx').on(t.postId, t.status), index('comment_list_idx').on(t.listId, t.status), index('comment_source_idx').on(t.source)],
);

/** Kategorinin renk tonu (bölüm renkleri). */
export type Tone = 'watch' | 'read' | 'listen' | 'write' | 'signal';
/** Kategorideki kayıtların otomatik doldurulduğu kaynak; `music` Spotify ve YouTube'u birlikte kapsar. */
export type CategorySource = 'tmdb' | 'openlibrary' | 'music' | 'igdb';

/** Panelden yönetilen bölümler: "İzlediklerim", "Oyunlar", "Yer imleri"…
 *  Bir kategori başlık ve adresten ibarettir; review modülü açıksa kayıtları puan, durum ve "kim" bilgisi taşır. */
export const categories = sqliteTable(
  'categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    intro: text('intro'),
    /** Menüde gösterilmez; adresi çalışmaya devam eder. */
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    /** Review modülü: puan, durum, tarih, kaç kez, favori ve "kim" alanı. */
    review: integer('review', { mode: 'boolean' }).notNull().default(true),
    /** "Kim" alanının adı (Yönetmen, Yazar, Sanatçı…); boşsa alan gösterilmez. */
    creatorLabel: text('creator_label'),
    source: text('source').$type<CategorySource>(),
    tone: text('tone').$type<Tone>().notNull().default('signal'),
    /** Kapaklar kare mi (albüm) yoksa dikey mi (afiş, kitap). */
    square: integer('square', { mode: 'boolean' }).notNull().default(false),
    /** Diğer dillerdeki başlık, adres, giriş ve "kim" alanının adı. */
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'title' | 'slug' | 'intro' | 'creatorLabel'>>().notNull().default({}),
    /** Kategori sayfasına özel arama başlığı, açıklama ve noindex (SEO modülü). */
    seo: text('seo', { mode: 'json' }).$type<ItemSeo>().notNull().default({}),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('category_slug_idx').on(t.slug)],
);

/** Kaydın biçimi. Arayüzde bir kavram değildir: yalnızca yapısal veri (schema.org) ve "Dizi" etiketi için tutulur.
 *  Kaynaktan gelen kayıtlarda kendiliğinden dolar; elle girilenlerde `other` olur. */
export type MediaKind = 'film' | 'series' | 'book' | 'music' | 'game' | 'other';
/** Kayda eklenen serbest bilgi satırı: "Platform: Netflix", "Konuk: …". */
export type MediaExtra = { label: string; /** Diğer dillerdeki adı: { en: 'Platform' } */ labels?: Record<Locale, string>; value: string };
export type MediaSource = 'tmdb' | 'openlibrary' | 'spotify' | 'youtube' | 'igdb' | 'manual';
/** done: bitti (arşivde görünür) · current: şu sıralar · planned: listemde. */
export type MediaStatus = 'done' | 'current' | 'planned';

/** Kategorilerin kayıtları (izlediklerim, okuduklarım, dinlediklerim ve sonradan açılanlar). */
export const mediaItems = sqliteTable(
  'media_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** Kaydın kategorisi. Sütun eski kayıtlar yüzünden boş geçilebilir tanımlıdır; uygulama her kayıtta doldurur. */
    categoryId: integer('category_id').references(() => categories.id),
    kind: text('kind').$type<MediaKind>().notNull(),
    source: text('source').$type<MediaSource>().notNull().default('manual'),
    sourceId: text('source_id'),
    /** Özgün başlık; varsayılan dilde gösterilir. Diğer dillerdeki başlık `i18n` içindedir. */
    title: text('title').notNull(),
    status: text('status').$type<MediaStatus>().notNull().default('done'),
    /** Kaç kez izlendi / okundu / dinlendi. */
    times: integer('times').notNull().default(1),
    /** Önceki bitirmelerin tarihleri (YYYY-AA-GG, eskiden yeniye); sonuncusu `consumedAt`tadır. */
    plays: text('plays', { mode: 'json' }).$type<string[]>(),
    /** Kaynaktan gelen ek bilgiler (TMDB): türler, süre (dk) ve kısa özet. */
    genres: text('genres', { mode: 'json' }).$type<Record<Locale, string[]>>(),
    runtime: integer('runtime'),
    overview: text('overview'),
    /** Detay sayfasının adresi (örn. /izlediklerim/yedinci-muhur-1957). */
    slug: text('slug'),
    creator: text('creator'),
    year: integer('year'),
    imageId: text('image_id').references(() => images.id, { onDelete: 'set null' }),
    externalUrl: text('external_url'),
    /** 1–10 (yarım yıldız adımlarıyla 5 üzerinden gösterilir). */
    rating: integer('rating'),
    favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
    note: text('note'),
    extras: text('extras', { mode: 'json' }).$type<MediaExtra[]>(),
    /** Diğer dillerdeki başlık, özet ve not. */
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'title' | 'overview' | 'note'>>().notNull().default({}),
    /** Sayfaya özel arama başlığı, açıklama ve noindex (SEO modülü). */
    seo: text('seo', { mode: 'json' }).$type<ItemSeo>().notNull().default({}),
    consumedAt: ts('consumed_at').notNull().default(now),
    /** Başlama tarihi (isteğe bağlı); bitince `consumedAt` bitiş tarihidir. */
    startedAt: ts('started_at'),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at'),
  },
  (t) => [index('media_kind_idx').on(t.kind, t.consumedAt), index('media_category_idx').on(t.categoryId, t.consumedAt), uniqueIndex('media_slug_idx').on(t.slug)],
);

/** Silinen kayıtlar (Kayıtlar → Silinenler): kaydın satırı ve bulunduğu listeler JSON olarak saklanır, 30 gün
 *  içinde aynı kimlikle geri alınabilir; süre dolunca kalıcı silinir ve kullanılmayan kapak görseli temizlenir. */
export const mediaTrash = sqliteTable('media_trash', {
  id: integer('id').primaryKey(),
  title: text('title').notNull(),
  categoryId: integer('category_id'),
  imageId: text('image_id'),
  data: text('data').notNull(),
  deletedAt: ts('deleted_at').notNull().default(now),
});

/** Hakkımda gibi sabit sayfaların dile göre içeriği. */
export const pages = sqliteTable(
  'pages',
  {
    key: text('key').notNull(),
    locale: text('locale').$type<Locale>().notNull(),
    title: text('title').notNull().default(''),
    body: text('body').notNull().default(''),
    imageId: text('image_id').references(() => images.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.key, t.locale] })],
);

/** Bağlantılar tablosundaki satırın türü.
 *  - auto: adresten anlaşılır (bilinen platform hesap, gerisi düğme); social ve button: elle seçilmiş.
 *  - heading: Bağlantılar sayfasında ara başlık; embed: tıklayınca yüklenen oynatıcı (YouTube, Vimeo, Spotify).
 *  - latest, sections, contact, newsletter, rss: Bağlantılar sayfasının hazır blokları (adresleri boştur). */
export const LINK_KINDS = ['auto', 'social', 'button', 'heading', 'embed', 'latest', 'sections', 'contact', 'newsletter', 'rss'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
/** Bir bağlantının gösterilebildiği yerler: ana sayfa, menü ve alt bilgi, İletişim, Hakkında, Bağlantılar sayfası. */
export const LINK_PLACES = ['home', 'footer', 'contact', 'about', 'links'] as const;
export type LinkPlace = (typeof LINK_PLACES)[number];
/** Tıklamanın geldiği yer: yukarıdaki yerler, kısa adres ya da bilinmiyor. */
export const CLICK_SOURCES = [...LINK_PLACES, 'short', 'other'] as const;
export type ClickSource = (typeof CLICK_SOURCES)[number];

export const links = sqliteTable('links', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  /** Diğer dillerdeki ad, açıklama ve (o dilde başka bir sayfaya gidiyorsa) adres. */
  i18n: text('i18n', { mode: 'json' }).$type<I18n<'label' | 'note' | 'url'>>().notNull().default({}),
  url: text('url').notNull(),
  kind: text('kind', { enum: LINK_KINDS }).notNull().default('auto'),
  /** Simgesi alınan platform (bkz. lib/social): adresten tanınmayan hesaplar için (kendi alan adındaki Mastodon…). */
  icon: text('icon'),
  /** Düğmenin altındaki kısa açıklama. */
  note: text('note'),
  /** Düğmenin küçük görseli; yoksa simge çizilir. */
  imageId: text('image_id').references(() => images.id, { onDelete: 'set null' }),
  /** Öne çıkarılan düğme vurgu rengiyle çizilir. */
  featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
  /** Gösterilmediği yerler; boşsa her yerde görünür. */
  hideOn: text('hide_on', { mode: 'json' }).$type<LinkPlace[]>().notNull().default([]),
  /** Kısa adres: /<slug> bu bağlantıya yönlendirir ve tıklamayı sunucuda sayar. */
  slug: text('slug'),
  /** "Yeni" rozetinin göründüğü son gün (2026-12-10); boşsa rozet yok. */
  badgeUntil: text('badge_until'),
  position: integer('position').notNull().default(0),
  /** Sosyal medya hesabının takipçi sayısı; elle girilir, boşsa gösterilmez. */
  followers: integer('followers'),
  /** Takipçi sayısının en son güncellendiği an (elle ya da otomatik). */
  followersUpdatedAt: ts('followers_updated_at'),
  /** Sitedeki tıklanma sayısı (toplam). */
  clicks: integer('clicks').notNull().default(0),
  /** Gizli bağlantı sitede gösterilmez; tıklama sayıları ve sırası korunur. */
  hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
  /** Sitede göründüğü ilk ve son gün (2026-12-10, ikisi de dahil) ya da saatiyle an (2026-12-10T18:30); boşsa sınır yok. */
  startsOn: text('starts_on'),
  endsOn: text('ends_on'),
}, (t) => [uniqueIndex('link_slug_idx').on(t.slug)]);

/** Bağlantı tıklamalarının günlük dökümü. */
export const linkClicks = sqliteTable(
  'link_clicks',
  {
    linkId: integer('link_id').notNull().references(() => links.id, { onDelete: 'cascade' }),
    /** İstanbul saatine göre gün: 2026-12-10 */
    day: text('day').notNull(),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.linkId, t.day] })],
);

/** Tıklamaların geldiği yere göre günlük dökümü (toplamı link_clicks'tedir). */
export const linkClickSources = sqliteTable(
  'link_click_sources',
  {
    linkId: integer('link_id').notNull().references(() => links.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    source: text('source', { enum: CLICK_SOURCES }).notNull(),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.linkId, t.day, t.source] })],
);

/** Takipçi sayısının geçmişi: sayının yenilendiği ya da elle değiştirildiği günlerdeki değer. */
export const followerHistory = sqliteTable(
  'follower_history',
  {
    linkId: integer('link_id').notNull().references(() => links.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    n: integer('n').notNull(),
  },
  (t) => [primaryKey({ columns: [t.linkId, t.day] })],
);

/** Sayfa görüntülemeleri: yalnızca adres ve gün bazında sayı tutulur; ziyaretçiye ait hiçbir şey saklanmaz. */
export const pageViews = sqliteTable(
  'page_views',
  {
    path: text('path').notNull(),
    day: text('day').notNull(),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.path, t.day] }), index('views_day_idx').on(t.day)],
);

/** Ziyaretçi gönderen siteler: yalnızca alan adı ve gün başına sayı. */
export const referrers = sqliteTable(
  'referrers',
  { host: text('host').notNull(), day: text('day').notNull(), n: integer('n').notNull().default(0) },
  (t) => [primaryKey({ columns: [t.host, t.day] }), index('referrers_day_idx').on(t.day)],
);

/** Sitede aranan sözcükler: gün başına sayı ve son aramada çıkan sonuç sayısı. Kimin aradığı saklanmaz. */
export const searchTerms = sqliteTable(
  'search_terms',
  { term: text('term').notNull(), day: text('day').notNull(), n: integer('n').notNull().default(0), results: integer('results').notNull().default(0) },
  (t) => [primaryKey({ columns: [t.term, t.day] }), index('search_terms_day_idx').on(t.day)],
);

/** Dışarıya gidecek bildirimler: webhook, Bluesky ve Mastodon gönderisi, webmention. Başarısız olan artan aralıklarla
 *  yeniden denenir; bitenler 30 gün sonra silinir (bkz. lib/server/outbox). */
export const outbox = sqliteTable(
  'outbox',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: ['webhook', 'bluesky', 'mastodon', 'webmention', 'push'] }).notNull(),
    payload: text('payload', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['pending', 'done', 'failed'] }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    dueAt: ts('due_at').notNull().default(now),
    error: text('error'),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('outbox_due_idx').on(t.status, t.dueAt)],
);

/** Yapay zekâ trafiği (SEO → Yapay zekâ): `bot`: siteyi okuyan yapay zekâ ve arama botları (sunucuda, tarayıcı
 *  bilgisinden), `ref`: bir asistandan (ChatGPT, Perplexity…) gelen ziyaretçiler (tarayıcıdaki sayaçtan). Yalnızca
 *  kaynağın adı, adres ve gün başına sayı saklanır; IP ya da ziyaretçi bilgisi yazılmaz. */
export const aiTraffic = sqliteTable(
  'ai_traffic',
  {
    kind: text('kind', { enum: ['bot', 'ref'] }).notNull(),
    /** Bot ya da asistanın kısa adı: gptbot, oai-searchbot, chatgpt… (bkz. lib/server/ai-traffic). */
    name: text('name').notNull(),
    path: text('path').notNull(),
    day: text('day').notNull(),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.kind, t.name, t.path, t.day] }), index('ai_traffic_day_idx').on(t.day)],
);

/** Gerçek ziyaretçilerden Core Web Vitals (LCP, INP, CLS): gün, ölçü ve cihaz başına değer aralığı sayıları
 *  (histogram). Adres, ziyaretçi ya da tarayıcı bilgisi saklanmaz; 75. yüzdelik bu sayılardan hesaplanır. */
export const webVitals = sqliteTable(
  'web_vitals',
  {
    day: text('day').notNull(),
    metric: text('metric', { enum: ['lcp', 'inp', 'cls'] }).notNull(),
    /** m: dar ekran (telefon), d: geniş ekran. */
    device: text('device', { enum: ['m', 'd'] }).notNull(),
    bucket: integer('bucket').notNull(),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.metric, t.device, t.bucket] })],
);

/** Yönlendirmeler: adresi değişen yazı ve kayıtların eski adresleri (kendiliğinden) ve SEO sayfasından elle eklenenler.
 *  `code`: 301 kalıcı, 302 geçici, 410 kaldırıldı (hedefsiz). */
export const redirects = sqliteTable('redirects', {
  fromPath: text('from_path').primaryKey(),
  toPath: text('to_path').notNull(),
  code: integer('code').notNull().default(301),
  /** SEO sayfasından elle eklendi; kendiliğinden oluşanlar (adres değişikliği) false. */
  manual: integer('manual', { mode: 'boolean' }).notNull().default(false),
  hits: integer('hits').notNull().default(0),
  lastHitAt: ts('last_hit_at'),
  createdAt: ts('created_at').notNull().default(now),
});

/** 404 izleyici: bulunamayan adresler, kaç kez istendikleri ve son geldikleri yer. */
export const notFoundLog = sqliteTable(
  'not_found_log',
  {
    path: text('path').primaryKey(),
    hits: integer('hits').notNull().default(1),
    referrer: text('referrer'),
    firstSeenAt: ts('first_seen_at').notNull().default(now),
    lastSeenAt: ts('last_seen_at').notNull().default(now),
  },
  (t) => [index('not_found_seen_idx').on(t.lastSeenAt)],
);

/** SEO puanının günlük geçmişi (SEO → Genel bakış'taki grafik). Gün başına bir satır. */
export const seoScores = sqliteTable('seo_scores', {
  /** İstanbul saatine göre gün: 2026-12-12 */
  day: text('day').primaryKey(),
  score: integer('score').notNull(),
  /** Yazıların ortalama SEO puanı; yayında yazı yoksa boş. */
  postAverage: integer('post_average'),
  urls: integer('urls').notNull().default(0),
  notFound: integer('not_found').notNull().default(0),
});

/** Yazıların arama başlığı ve açıklaması değişiklikleri: Search Console verisiyle önce/sonra karşılaştırılır. */
export const seoChanges = sqliteTable(
  'seo_changes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    postId: integer('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    locale: text('locale').$type<Locale>().notNull(),
    /** Sayfanın adresi (değişiklik anında). */
    path: text('path').notNull(),
    /** seoTitle | seoDescription */
    field: text('field').notNull(),
    before: text('before'),
    after: text('after'),
    changedAt: ts('changed_at').notNull().default(now),
  },
  (t) => [index('seo_changes_path_idx').on(t.path, t.changedAt)],
);

/** Google'ın URL denetimi (Search Console URL Inspection): sayfa dizinde mi, en son ne zaman tarandı. */
export const indexStatus = sqliteTable('index_status', {
  /** Sitedeki adres (/yazilar/x). */
  path: text('path').primaryKey(),
  /** PASS (dizinde), NEUTRAL (dizinde değil, hata da yok), FAIL (sorun var). */
  verdict: text('verdict'),
  /** Google'ın açıklaması: "Submitted and indexed", "Crawled - currently not indexed"… */
  coverage: text('coverage'),
  lastCrawlAt: ts('last_crawl_at'),
  googleCanonical: text('google_canonical'),
  userCanonical: text('user_canonical'),
  error: text('error'),
  checkedAt: ts('checked_at').notNull().default(now),
});

/** Google Search Console'dan günlük çekilen arama verisi: hangi sayfa hangi sorguda kaç kez göründü ve tıklandı. */
export const searchQueries = sqliteTable(
  'search_queries',
  {
    day: text('day').notNull(),
    /** Sitedeki adres (/yazilar/x); alan adı olmadan. */
    page: text('page').notNull(),
    query: text('query').notNull(),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    /** Ortalama sıra (1 en üst). */
    position: real('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.page, t.query] }), index('search_queries_page_idx').on(t.page, t.day)],
);

/** Yazı sürümleri: her yayımlamada ve belirli aralıklarla bir kopya saklanır. */
export const postRevisions = sqliteTable(
  'post_revisions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    postId: integer('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
    locale: text('locale').$type<Locale>().notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** Metnin yanındaki alanlar (özet, etiketler, arama başlığı ve açıklaması…); eski sürümlerde boş. */
    meta: text('meta', { mode: 'json' }).$type<RevisionMeta>(),
    /** Bu metin yayımlanma anındaki hâliydi. */
    published: integer('published', { mode: 'boolean' }).notNull().default(false),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('revision_post_idx').on(t.postId, t.locale, t.createdAt)],
);
export type RevisionMeta = { excerpt?: string | null; tags?: string[]; series?: string | null; seoTitle?: string | null; seoDescription?: string | null; focusKeyword?: string | null; summary?: string | null };

/** Yayındaki yazının henüz yayına alınmamış değişiklikleri (WordPress'in otomatik kaydı gibi): yazı başına tek kayıt,
 *  düzenleyicinin bütün durumu JSON olarak. Başka cihazdan açınca geri yüklenebilir; "Güncelle" ile silinir. */
export const postAutosaves = sqliteTable('post_autosaves', {
  postId: integer('post_id').primaryKey().references(() => posts.id, { onDelete: 'cascade' }),
  data: text('data').notNull(),
  updatedAt: ts('updated_at').notNull().default(now),
});

/** Akıllı listenin kuralı: boş alan süzmez. `year`: bitirme yılı; `sort`: date | rating | title | year. */
export type ListRule = { categoryIds?: number[]; status?: MediaStatus; minRating?: number; favorite?: boolean; year?: number; sort: 'date' | 'rating' | 'title' | 'year'; limit: number };

/** Silinen listeler: liste, kayıtları, tepkileri ve yorumları birlikte saklanır; 30 gün içinde aynı kimlikle geri alınır. */
export const listTrash = sqliteTable('list_trash', {
  id: integer('id').primaryKey(),
  title: text('title').notNull(),
  data: text('data').notNull(),
  deletedAt: ts('deleted_at').notNull().default(now),
});

/** Elle sıralanan listeler ("En sevdiğim 10 film" gibi). */
export const lists = sqliteTable(
  'lists',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    intro: text('intro'),
    /** Diğer dillerdeki başlık ve giriş; başlığı olmayan dilde liste yalnızca varsayılan dildeki adresiyle görünür. */
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'title' | 'intro' | 'prompt'>>().notNull().default({}),
    /** Ziyaretçiler listeye yorum yazabilir mi; yorumlardan önce açılmış listelerde kapalıdır. */
    commentsOpen: integer('comments_open', { mode: 'boolean' }).notNull().default(false),
    /** Yorumların başlığındaki soru ("Senin listende ne olurdu?"); boşsa "Yorumlar". */
    prompt: text('prompt'),
    /** Sayfaya özel arama başlığı, açıklama ve noindex (SEO modülü). */
    seo: text('seo', { mode: 'json' }).$type<ItemSeo>().notNull().default({}),
    /** Sıra numaraları gösterilsin mi (sıralı liste). */
    ranked: integer('ranked', { mode: 'boolean' }).notNull().default(true),
    published: integer('published', { mode: 'boolean' }).notNull().default(false),
    /** Listeler sayfasındaki sıra (panelde sürükleyerek); küçük olan önce. */
    position: integer('position').notNull().default(0),
    /** Akıllı liste: kayıtlar bu kurala göre kendiliğinden gelir (bkz. lib/server/lists). Boşsa elle sıralanan liste. */
    rule: text('rule', { mode: 'json' }).$type<ListRule>(),
    /** Kartta ve paylaşım görselinde öne çıkan kayıtlar (en çok 4); boşsa ilk kayıtlar. */
    covers: text('covers', { mode: 'json' }).$type<number[]>(),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('list_slug_idx').on(t.slug)],
);

export const listItems = sqliteTable(
  'list_items',
  {
    listId: integer('list_id').notNull().references(() => lists.id, { onDelete: 'cascade' }),
    mediaId: integer('media_id').notNull().references(() => mediaItems.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    /** Listeye özel not ("neden listede"); kaydın kendi notundan ayrıdır. */
    note: text('note'),
    /** Bu kayıttan önce gösterilen ara başlık ("Mansiyonlar" gibi). */
    heading: text('heading'),
    /** Diğer dillerdeki not ve ara başlık. */
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'note' | 'heading'>>().notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.listId, t.mediaId] })],
);

/** "Ben de sevdim": listedeki bir kayda ziyaretçilerin tepkisi. Yalnızca sayı; kimin işaretlediği saklanmaz.
 *  `list_items`'tan ayrıdır: o satırlar liste her kaydedildiğinde yeniden yazılır. */
export const likes = sqliteTable(
  'likes',
  {
    listId: integer('list_id').notNull().references(() => lists.id, { onDelete: 'cascade' }),
    mediaId: integer('media_id').notNull().references(() => mediaItems.id, { onDelete: 'cascade' }),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.listId, t.mediaId] })],
);

/** Yeni yazı bildirimi aboneleri (çift onaylı). */
export const subscribers = sqliteTable(
  'subscribers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: text('email').notNull(),
    locale: text('locale').$type<Locale>().notNull().default('tr'),
    /** Onay ve abonelikten çıkma bağlantılarındaki belirteç. */
    token: text('token').notNull(),
    confirmedAt: ts('confirmed_at'),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('subscriber_email_idx').on(t.email), uniqueIndex('subscriber_token_idx').on(t.token)],
);

/** E-bülten gönderimleri. `post`: tek yazının duyurusu; `digest`: haftalık özet (yazılar gönderilene kadar
 *  taslakta birikir); `letter`: panelden elle yazılan bülten. Gönderimin durumu: taslak → gönderiliyor → gönderildi. */
export const newsletterIssues = sqliteTable(
  'newsletter_issues',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: ['post', 'digest', 'letter'] }).notNull(),
    status: text('status', { enum: ['draft', 'sending', 'sent'] }).notNull().default('draft'),
    /** Bültenin konusu (letter); yazı ve özette yalnızca listede gösterilecek ad. */
    subject: text('subject').notNull().default(''),
    /** Bültenin Markdown metni (letter). */
    body: text('body').notNull().default(''),
    /** Bültenin yazıldığı dil: e-postanın alt bilgisi bu dilde olur (letter). */
    locale: text('locale').$type<Locale>().notNull().default('tr'),
    /** Alıcılar: "all" ya da yalnızca bir dildeki aboneler (letter). */
    audience: text('audience').notNull().default('all'),
    /** Duyurulan yazılar (post: bir, digest: birkaç). */
    postIds: text('post_ids', { mode: 'json' }).$type<number[]>().notNull().default([]),
    /** Gönderim başladığında onaylı abone sayısı ve sonuçlar. */
    recipients: integer('recipients').notNull().default(0),
    sentCount: integer('sent_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    /** Zamanlanmış bülten: taslak bu anda kendiliğinden gönderilir (beş dakikalık turda). */
    sendAt: ts('send_at'),
  },
  (t) => [index('newsletter_issue_status_idx').on(t.status)],
);

/** Gönderimin abone başına teslim kaydı: sunucu gönderimin ortasında yeniden başlarsa kaldığı yerden sürer,
 *  başarısız olanlar birkaç kez yeniden denenir. Abone silinince kaydı da silinir (sayılar gönderimde kalır). */
export const newsletterDeliveries = sqliteTable(
  'newsletter_deliveries',
  {
    issueId: integer('issue_id').notNull().references(() => newsletterIssues.id, { onDelete: 'cascade' }),
    subscriberId: integer('subscriber_id').notNull().references(() => subscribers.id, { onDelete: 'cascade' }),
    /** `sending`: bir süreç bu teslimi sahiplendi ve göndermekte. Yarıda kalan sahiplenme yeniden denenmez
     *  (e-posta gitmiş olabilir; iki kez gitmesindense gitmemesi tercih edilir). */
    status: text('status', { enum: ['pending', 'sending', 'sent', 'failed'] }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    sentAt: ts('sent_at'),
    claimedAt: ts('claimed_at'),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.subscriberId] }), index('newsletter_delivery_status_idx').on(t.issueId, t.status)],
);

/** E-postadaki bağlantılar ve tıklanma sayıları. Kimin tıkladığı tutulmaz; yalnızca toplam sayılır. */
export const newsletterLinks = sqliteTable(
  'newsletter_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    issueId: integer('issue_id').notNull().references(() => newsletterIssues.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    clicks: integer('clicks').notNull().default(0),
  },
  (t) => [uniqueIndex('newsletter_link_idx').on(t.issueId, t.url)],
);

/** Sitenin dilleri. Türkçe varsayılandır ve adreslerde ön ek taşımaz; diğerleri /<kod>/ altında yayımlanır.
 *  `messages`: arayüz iletilerinin bu dildeki çevirileri (ICU MessageFormat, "nav.posts" gibi düz anahtarlarla).
 *  Türkçe ve İngilizcenin iletileri src/locales altındaki dosyalardadır; buradaki kayıtlar onları geçersiz kılar. */
export const languages = sqliteTable('languages', {
  code: text('code').primaryKey(),
  /** Dilin kendi dilindeki adı: Deutsch, Français. */
  name: text('name').notNull(),
  dir: text('dir', { enum: ['ltr', 'rtl'] }).notNull().default('ltr'),
  /** Kapalı dil sitede görünmez, adresleri 404 verir; içerikleri silinmez. */
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  position: integer('position').notNull().default(0),
  messages: text('messages', { mode: 'json' }).$type<Record<string, string>>().notNull().default({}),
  createdAt: ts('created_at').notNull().default(now),
});

/** Site → Görünüm → Yazı tiplerinde seçilen Google Fonts ailelerinin dosyaları (woff2). Seçilince bir kez indirilir,
 *  /yazi-tipi/<id>.woff2 adresinden sunulur; veritabanı yedeğine kendiliğinden girer. Yalnızca latin ve latin-ext. */
export const fontFiles = sqliteTable(
  'font_files',
  {
    id: text('id').primaryKey(),
    /** Katalogdaki aile kimliği (lib/fonts.ts). */
    family: text('family').notNull(),
    subset: text('subset').notNull(),
    /** CSS font-weight değeri: değişken ailede "100 900", sabit ailede "700". */
    weight: text('weight').notNull(),
    unicodeRange: text('unicode_range').notNull(),
    data: blob('data', { mode: 'buffer' }).notNull(),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('font_files_family_idx').on(t.family)],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull().default(''),
});

export const messages = sqliteTable('messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  body: text('body').notNull(),
  read: integer('read', { mode: 'boolean' }).notNull().default(false),
  /** Panelden e-postayla yanıtlandığı an. */
  repliedAt: ts('replied_at'),
  /** Yanıt gerekmiyor: "Yanıtlanmamış" süzgecinden düşer. */
  closed: integer('closed', { mode: 'boolean' }).notNull().default(false),
  spam: integer('spam', { mode: 'boolean' }).notNull().default(false),
  spamReason: text('spam_reason'),
  /** Gönderenin IP özeti (yorumlardaki gibi): aynı kaynaktan gelenleri bulmak ve engellemek için. */
  ipHash: text('ip_hash'),
  createdAt: ts('created_at').notNull().default(now),
}, (t) => [index('message_email_idx').on(t.email)]);

/** Mesajlara panelden e-postayla verilen yanıtlar: yazışma, mesajın altında sırayla görünür. */
export const messageReplies = sqliteTable(
  'message_replies',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    messageId: integer('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('message_reply_idx').on(t.messageId)],
);

// --- Kimlik doğrulama (tek kullanıcı) ---

export const passkeys = sqliteTable('passkeys', {
  id: text('id').primaryKey(), // credential id (base64url)
  publicKey: text('public_key').notNull(), // base64url
  counter: integer('counter').notNull().default(0),
  transports: text('transports', { mode: 'json' }).$type<string[]>().notNull().default([]),
  name: text('name').notNull().default('Passkey'),
  createdAt: ts('created_at').notNull().default(now),
  lastUsedAt: ts('last_used_at'),
});

export const otpCodes = sqliteTable('otp_codes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().default(now),
});

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userAgent: text('user_agent'),
  expiresAt: ts('expires_at').notNull(),
  createdAt: ts('created_at').notNull().default(now),
  /** Son istek (en çok beş dakikada bir yazılır); uzun süre kullanılmayan oturum kapanır. */
  lastSeenAt: ts('last_seen_at'),
  /** Kimliğin son doğrulandığı an (giriş ya da yeniden doğrulama); önemli işlemler bunun taze olmasını ister. */
  verifiedAt: ts('verified_at'),
  /** Girişin yapıldığı ülke (Cloudflare'in CF-IPCountry başlığı, iki harf); bilinmiyorsa boş. */
  country: text('country'),
});

/** Kurtarma kodları: passkey'ler ve e-posta kullanılamazsa tek kullanımlık giriş. Kodların yalnızca özeti saklanır. */
export const recoveryCodes = sqliteTable('recovery_codes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  codeHash: text('code_hash').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().default(now),
});

/** Hareket kaydı: giriş, çıkış, silme, yayımlama gibi önemli olaylar (Güvenlik sayfasında görünür). */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    action: text('action').notNull(),
    detail: text('detail'),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    /** Giriş olaylarında ülke (iki harf). */
    country: text('country'),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('audit_created_idx').on(t.createdAt)],
);

/** Yüklenen stil temaları (Site → Görünüm → Temalar; bkz. lib/server/themes). Etkin tema `activeTheme` ayarındadır. */
export const themes = sqliteTable('themes', {
  /** theme.json'daki kimlik; aynı kimlikle yüklenen paket eskisinin yerine geçer. */
  id: text('id').primaryKey(),
  /** Denetlenmiş theme.json (JSON). */
  manifest: text('manifest').notNull(),
  /** Siteye giden CSS: theme.json'daki değerlerden üretilen değişkenler ve ardından theme.css. */
  css: text('css').notNull(),
  /** İçeriğin özeti: dosya adreslerinde sürüm olarak durur, tema güncellenince değişir. */
  hash: text('hash').notNull(),
  createdAt: ts('created_at').notNull().default(now),
  updatedAt: ts('updated_at').notNull().default(now),
});

/** Temaların görselleri ve yazı tipleri. Veritabanında durur: yedeğe kendiliğinden girer, iki hedefte de aynı çalışır. */
export const themeFiles = sqliteTable(
  'theme_files',
  {
    theme: text('theme').notNull(),
    /** Paketteki yol: images/zemin.webp, fonts/ad.woff2, preview.webp */
    name: text('name').notNull(),
    type: text('type').notNull(),
    data: blob('data', { mode: 'buffer' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.theme, t.name] })],
);

// --- İndirmeler (Downloads modülü) ---

/** Dosyanın ya da koleksiyonun erişim durumu: herkese açık (listelenir), gizli bağlantı (yalnızca tahmin edilemeyen
 *  adresi bilen), şifreli, kapalı (yalnızca panelde). */
export type DownloadVisibility = 'public' | 'unlisted' | 'password' | 'closed';

/** Birkaç dosyayı tek bağlantıyla paylaşan koleksiyon. */
export const downloadCollections = sqliteTable(
  'download_collections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    slug: text('slug').notNull(),
    /** Gizli bağlantının adresi. */
    token: text('token').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'title' | 'description'>>().notNull().default({}),
    visibility: text('visibility').$type<DownloadVisibility>().notNull().default('closed'),
    /** tuz:özet (scrypt); yalnızca şifreli durumda kullanılır. */
    passwordHash: text('password_hash'),
    position: integer('position').notNull().default(0),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('download_collection_slug_idx').on(t.slug), uniqueIndex('download_collection_token_idx').on(t.token)],
);

/** Paylaşılan dosya. Dosyanın kendisi sürümlerdedir (bkz. downloadVersions); `versionId` indirilen güncel sürümdür. */
export const downloads = sqliteTable(
  'downloads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    slug: text('slug').notNull(),
    token: text('token').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    i18n: text('i18n', { mode: 'json' }).$type<I18n<'title' | 'description'>>().notNull().default({}),
    visibility: text('visibility').$type<DownloadVisibility>().notNull().default('closed'),
    passwordHash: text('password_hash'),
    collectionId: integer('collection_id').references(() => downloadCollections.id, { onDelete: 'set null' }),
    /** Bu andan sonra dosya indirilemez; boşsa süresizdir. */
    expiresAt: ts('expires_at'),
    /** En fazla indirme sayısı; boşsa sınırsızdır. */
    maxDownloads: integer('max_downloads'),
    downloadCount: integer('download_count').notNull().default(0),
    /** Güncel sürüm (download_versions.id); dosya yüklenene kadar boş. */
    versionId: integer('version_id'),
    position: integer('position').notNull().default(0),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('download_slug_idx').on(t.slug), uniqueIndex('download_token_idx').on(t.token), index('download_collection_idx').on(t.collectionId)],
);

/** Dosyanın yüklenen her sürümü. Depodaki anahtar tahmin edilemez ve hiçbir sayfada geçmez. */
export const downloadVersions = sqliteTable(
  'download_versions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    downloadId: integer('download_id').notNull().references(() => downloads.id, { onDelete: 'cascade' }),
    fileKey: text('file_key').notNull(),
    fileName: text('file_name').notNull(),
    size: integer('size').notNull(),
    contentType: text('content_type').notNull(),
    sha256: text('sha256').notNull(),
    /** ZIP için: koleksiyon arşivi dosyalar yeniden okunmadan, akışla yazılır. */
    crc32: integer('crc32').notNull(),
    /** Sürüm adı ("1.2"); boş olabilir. */
    label: text('label'),
    /** Sürüm notu. */
    note: text('note'),
    /** Eski sürüm ziyaretçiye gösterilmez (güncel sürüm her zaman görünür). */
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('download_version_idx').on(t.downloadId)],
);

/** Dosya başına günlük indirme sayısı. */
export const downloadDays = sqliteTable(
  'download_days',
  {
    downloadId: integer('download_id').notNull().references(() => downloads.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.downloadId, t.day] })],
);
