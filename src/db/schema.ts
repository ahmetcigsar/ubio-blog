import { sqliteTable, text, integer, uniqueIndex, index, primaryKey, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

const now = sql`(unixepoch())`;
const ts = (name: string) => integer(name, { mode: 'timestamp' });

export type Locale = 'tr' | 'en';
export type ImageVariant = { w: number; h: number; format: 'avif' | 'webp' | 'jpeg'; key: string };

/** R2'de saklanan görseller. `variants` önceden üretilmiş AVIF/WebP boyutlarıdır. */
export const images = sqliteTable('images', {
  id: text('id').primaryKey(),
  originalKey: text('original_key').notNull(),
  width: integer('width'),
  height: integer('height'),
  variants: text('variants', { mode: 'json' }).$type<ImageVariant[]>().notNull().default([]),
  alt: text('alt'),
  createdAt: ts('created_at').notNull().default(now),
});

export const posts = sqliteTable('posts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  status: text('status', { enum: ['draft', 'published'] }).notNull().default('draft'),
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
  createdAt: ts('created_at').notNull().default(now),
  updatedAt: ts('updated_at').notNull().default(now),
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
    body: text('body').notNull().default(''),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.postId, t.locale] }), uniqueIndex('post_slug_idx').on(t.locale, t.slug)],
);

export const comments = sqliteTable(
  'comments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    postId: integer('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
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
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('comment_post_idx').on(t.postId, t.status)],
);

/** Kategorinin renk tonu (bölüm renkleri). */
export type Tone = 'watch' | 'read' | 'listen' | 'write' | 'signal';
/** Kategorideki kayıtların otomatik doldurulduğu kaynak; `music` Spotify ve YouTube'u birlikte kapsar. */
export type CategorySource = 'tmdb' | 'openlibrary' | 'music';

/** Panelden yönetilen bölümler: "İzlediklerim", "Oyunlar", "Yer imleri"…
 *  Bir kategori başlık ve adresten ibarettir; review modülü açıksa kayıtları puan, durum ve "kim" bilgisi taşır. */
export const categories = sqliteTable(
  'categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    position: integer('position').notNull().default(0),
    titleTr: text('title_tr').notNull(),
    titleEn: text('title_en'),
    slugTr: text('slug_tr').notNull(),
    slugEn: text('slug_en').notNull(),
    introTr: text('intro_tr'),
    introEn: text('intro_en'),
    /** Menüde gösterilmez; adresi çalışmaya devam eder. */
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    /** Review modülü: puan, durum, tarih, kaç kez, favori ve "kim" alanı. */
    review: integer('review', { mode: 'boolean' }).notNull().default(true),
    /** "Kim" alanının adı (Yönetmen, Yazar, Sanatçı…); boşsa alan gösterilmez. */
    creatorLabelTr: text('creator_label_tr'),
    creatorLabelEn: text('creator_label_en'),
    source: text('source').$type<CategorySource>(),
    tone: text('tone').$type<Tone>().notNull().default('signal'),
    /** Kapaklar kare mi (albüm) yoksa dikey mi (afiş, kitap). */
    square: integer('square', { mode: 'boolean' }).notNull().default(false),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('category_slug_tr_idx').on(t.slugTr), uniqueIndex('category_slug_en_idx').on(t.slugEn)],
);

/** Kaydın biçimi. Arayüzde bir kavram değildir: yalnızca yapısal veri (schema.org) ve "Dizi" etiketi için tutulur.
 *  Kaynaktan gelen kayıtlarda kendiliğinden dolar; elle girilenlerde `other` olur. */
export type MediaKind = 'film' | 'series' | 'book' | 'music' | 'other';
/** Kayda eklenen serbest bilgi satırı: "Platform: Netflix", "Konuk: …". */
export type MediaExtra = { label: string; labelEn?: string; value: string };
export type MediaSource = 'tmdb' | 'openlibrary' | 'spotify' | 'youtube' | 'manual';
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
    title: text('title').notNull(),
    /** İngilizce sayfalarda gösterilecek başlık; boşsa `title` kullanılır. */
    titleEn: text('title_en'),
    status: text('status').$type<MediaStatus>().notNull().default('done'),
    /** Kaç kez izlendi / okundu / dinlendi. */
    times: integer('times').notNull().default(1),
    /** Kaynaktan gelen ek bilgiler (TMDB): türler, süre (dk) ve kısa özet. */
    genres: text('genres', { mode: 'json' }).$type<{ tr: string[]; en: string[] }>(),
    runtime: integer('runtime'),
    overviewTr: text('overview_tr'),
    overviewEn: text('overview_en'),
    /** Detay sayfasının adresi (örn. /izlediklerim/yedinci-muhur-1957). */
    slug: text('slug'),
    creator: text('creator'),
    year: integer('year'),
    imageId: text('image_id').references(() => images.id, { onDelete: 'set null' }),
    externalUrl: text('external_url'),
    /** 1–10 (yarım yıldız adımlarıyla 5 üzerinden gösterilir). */
    rating: integer('rating'),
    favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
    noteTr: text('note_tr'),
    noteEn: text('note_en'),
    extras: text('extras', { mode: 'json' }).$type<MediaExtra[]>(),
    consumedAt: ts('consumed_at').notNull().default(now),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at'),
  },
  (t) => [index('media_kind_idx').on(t.kind, t.consumedAt), index('media_category_idx').on(t.categoryId, t.consumedAt), uniqueIndex('media_slug_idx').on(t.slug)],
);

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

export const links = sqliteTable('links', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  labelTr: text('label_tr').notNull(),
  labelEn: text('label_en'),
  url: text('url').notNull(),
  position: integer('position').notNull().default(0),
  /** Sosyal medya hesabının takipçi sayısı; elle girilir, boşsa gösterilmez. */
  followers: integer('followers'),
  /** Takipçi sayısının en son güncellendiği an (elle ya da otomatik). */
  followersUpdatedAt: ts('followers_updated_at'),
  /** Sitedeki tıklanma sayısı (toplam). */
  clicks: integer('clicks').notNull().default(0),
  /** Gizli bağlantı sitede gösterilmez; tıklama sayıları ve sırası korunur. */
  hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
});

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

/** Adresi değişen yazı ve kayıtların eski adresleri (301 ile yenisine gider). */
export const redirects = sqliteTable('redirects', {
  fromPath: text('from_path').primaryKey(),
  toPath: text('to_path').notNull(),
  createdAt: ts('created_at').notNull().default(now),
});

/** Yazı sürümleri: her yayımlamada ve belirli aralıklarla bir kopya saklanır. */
export const postRevisions = sqliteTable(
  'post_revisions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    postId: integer('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
    locale: text('locale').$type<Locale>().notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('revision_post_idx').on(t.postId, t.locale, t.createdAt)],
);

/** Elle sıralanan listeler ("En sevdiğim 10 film" gibi). */
export const lists = sqliteTable(
  'lists',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    slug: text('slug').notNull(),
    titleTr: text('title_tr').notNull(),
    titleEn: text('title_en'),
    introTr: text('intro_tr'),
    introEn: text('intro_en'),
    /** Sıra numaraları gösterilsin mi (sıralı liste). */
    ranked: integer('ranked', { mode: 'boolean' }).notNull().default(true),
    published: integer('published', { mode: 'boolean' }).notNull().default(false),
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
  createdAt: ts('created_at').notNull().default(now),
});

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
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('audit_created_idx').on(t.createdAt)],
);
