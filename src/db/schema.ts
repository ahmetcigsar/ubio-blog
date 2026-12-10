import { sqliteTable, text, integer, uniqueIndex, index, primaryKey } from 'drizzle-orm/sqlite-core';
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
  publishedAt: ts('published_at'),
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

export type MediaKind = 'film' | 'series' | 'book' | 'music';
export type MediaSource = 'tmdb' | 'openlibrary' | 'spotify' | 'youtube' | 'manual';

/** İzlediklerim / okuduklarım / dinlediklerim kayıtları. */
export const mediaItems = sqliteTable(
  'media_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').$type<MediaKind>().notNull(),
    source: text('source').$type<MediaSource>().notNull().default('manual'),
    sourceId: text('source_id'),
    title: text('title').notNull(),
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
    consumedAt: ts('consumed_at').notNull().default(now),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('media_kind_idx').on(t.kind, t.consumedAt), uniqueIndex('media_slug_idx').on(t.slug)],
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
});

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
