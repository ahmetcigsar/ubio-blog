// Örnek içerik: yeni kurulan site boş görünmesin diye sihirbazda istenirse eklenen yazılar, kategoriler ve kapaklar.
// Eklenenlerin kimlikleri tek bir ayarda durur; "Örnek içeriği sil" yalnızca onları siler. Sahibinin değiştirdiği yazı
// artık onundur ve kalır. Metinler dil başına bir dosyadadır (src/sample/text), görseller src/sample/images içinde.
import { readBundled } from '@platform/files';
import { eq, inArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { allLanguages, defaultLocale, FALLBACK_LOCALE, type Locale } from '../i18n';
import { deletePost } from './admin';
import { getSettings, setSetting } from './content';
import { createImage, deleteImage, imageUsage, SAMPLE_KEY as KEY } from './images';
import { deletePostCategory, getPostCategory, listPostCategories, postCategoryPath, postCountsByCategory, savePostCategory } from './post-categories';
import { storageConfig } from './providers';
import { dropRedirectsFrom } from './redirects';

const { posts, postTranslations } = schema;
const DAY = 86_400_000;

/** Yazılar, yeniden eskiye. Görselin adı src/sample/images içindeki dosyadır. */
const POSTS = [
  { key: 'welcome', category: 'guide', image: 'mountains', days: 1, featured: true },
  { key: 'dunes', category: 'travel', image: 'dunes', days: 4 },
  { key: 'coffee', category: 'kitchen', image: 'coffee', days: 8 },
  { key: 'stairs', category: 'design', image: 'stairs', days: 13 },
  { key: 'editor', category: 'guide', image: 'blocks', days: 19 },
  { key: 'sea', category: 'travel', image: 'sea', days: 26 },
  { key: 'citrus', category: 'kitchen', image: 'citrus', days: 34 },
  { key: 'window', category: 'design', image: 'window', days: 43 },
] as const;
const CATEGORIES = ['travel', 'kitchen', 'design', 'guide'] as const;
export const SAMPLE_COUNT = { posts: POSTS.length, categories: CATEGORIES.length };

export interface SampleText {
  categories: Record<(typeof CATEGORIES)[number], { title: string; intro: string }>;
  /** `alt`: kapağın alt metni. */
  posts: Record<(typeof POSTS)[number]['key'], { title: string; excerpt: string; tags: string[]; alt: string; body: string }>;
}

const texts = import.meta.glob<SampleText>('/src/sample/text/*.ts', { import: 'default' });
const pictures = import.meta.glob<string>('/src/sample/images/*.webp', { eager: true, query: '?url', import: 'default' });
const fileOf = (locale: Locale) => texts[`/src/sample/text/${locale}.ts`];
export const sampleText = (locale: Locale): Promise<SampleText> => (fileOf(locale) ?? fileOf(FALLBACK_LOCALE)!)();

interface Saved {
  locale: Locale;
  /** Eklendiği an (ms): bundan sonra kaydedilen yazı sahibinindir. */
  at: number;
  posts: number[];
  categories: { id: number; title: string }[];
  images: string[];
}
function saved(): Saved | null {
  try {
    return JSON.parse(getSettings()[KEY] || 'null') as Saved | null;
  } catch {
    return null;
  }
}

/** Eklenen yazılardan duranlar. `own`: sahibi değiştirmiş (metin, kapak, kategori…), artık onundur. Çöpe atmak değişiklik
 *  sayılmaz; değiştirilip çöpe atılan yazı ise geri alınabilsin diye yine sahibinindir. */
function samplePosts(s: Saved) {
  return db.select({ id: posts.id, text: posts.contentUpdatedAt, saved: posts.updatedAt, deleted: posts.deletedAt }).from(posts).where(inArray(posts.id, s.posts)).all()
    .map((r) => ({ id: r.id, trashed: Boolean(r.deleted), own: (r.text?.getTime() ?? 0) > s.at || (!r.deleted && r.saved.getTime() > s.at) }));
}

/** Sitede duran, değiştirilmemiş örnek yazıların dili ve sayısı; yoksa null. */
export function sampleContent() {
  const s = saved();
  const left = s ? samplePosts(s).filter((p) => !p.own && !p.trashed).length : 0;
  return s && left ? { locale: s.locale, posts: left } : null;
}

/** Örnek içerik yalnızca kendi yazısı olmayan siteye önerilir. */
export function canAddSamples() {
  const own = new Set(saved()?.posts ?? []);
  return db.select({ id: posts.id }).from(posts).all().every((p) => own.has(p.id));
}

/** Örnek içeriği sitenin varsayılan dilinde ekler; o dilde zaten varsa dokunmaz, başka dildeyse yenisiyle değiştirir.
 *  Görseller önce saklanır: depo yazılamıyorsa sitede yarım kalmış içerik olmaz. */
export async function addSampleContent() {
  const locale = defaultLocale();
  const now = sampleContent();
  if (now?.locale === locale) return;
  if (now) await removeSampleContent();
  if (!storageConfig().ready) throw new Error('the file storage is not ready');
  const text = await sampleText(locale);

  const known = new Set(db.select({ id: schema.images.id }).from(schema.images).all().map((r) => r.id));
  const covers = new Map<string, string>();
  try {
    await inTurns(POSTS, 3, async ({ key, image }) => {
      const store = async () => createImage(await readBundled(pictures[`/src/sample/images/${image}.webp`]!), 'image/webp', text.posts[key].alt, { name: `${image}.webp` });
      // Depo ya da görsel hizmeti arada bir yanıt vermeyebilir: her görsel bir kez daha denenir.
      covers.set(key, await store().catch(store));
    });
  } catch (err) {
    for (const id of covers.values()) if (!known.has(id)) await deleteImage(id).catch(() => undefined);
    throw err;
  }

  const at = Date.now();
  const out: Saved = { locale, at, posts: [], categories: [], images: [...covers.values()].filter((id) => !known.has(id)) };
  const categoryIds = new Map<string, number>();
  for (const key of CATEGORIES) {
    const { title, intro } = text.categories[key];
    const slug = slugify(title);
    const found = listPostCategories().find((c) => c.slug === slug);
    const id = found?.id ?? savePostCategory({ title, slug, intro }, null);
    categoryIds.set(key, id);
    if (!found) out.categories.push({ id, title });
  }
  db.transaction(() => {
    for (const p of POSTS) {
      const t = text.posts[p.key];
      const date = new Date(at - p.days * DAY);
      const { id } = db.insert(posts).values({
        status: 'published', publishedAt: date, createdAt: date, updatedAt: date, contentUpdatedAt: date,
        featured: 'featured' in p, categoryId: categoryIds.get(p.category)!, coverImageId: covers.get(p.key)!,
        // Yeni yayımlanmış sayılmaz: aboneye duyuru, webhook, paylaşım ve webmention gitmez.
        announce: false, liveAt: new Date(at),
      }).returning({ id: posts.id }).get();
      db.insert(postTranslations).values({ postId: id, locale, slug: slugify(t.title), title: t.title, excerpt: t.excerpt, tags: t.tags, body: t.body.trim(), contentUpdatedAt: date }).run();
      out.posts.push(id);
    }
    setSetting(KEY, JSON.stringify(out));
  });
}

/** Örnek yazıları, boş kalan örnek kategorileri ve artık kullanılmayan örnek görselleri siler. Değiştirilen yazı,
 *  kategorisi ve görseliyle birlikte kalır. Görseller medya kütüphanesinin çöp kutusuna gider. */
export async function removeSampleContent() {
  const s = saved();
  if (!s) return { removed: 0, kept: 0 };
  const rows = samplePosts(s);
  const gone = rows.filter((p) => !p.own);
  // Günlüğe yazı yazı değil, tek satır düşer (bkz. api/admin/sample-content); arama motorlarına hiç bildirilmemişlerdi.
  for (const { id } of gone) await deletePost(id, true);
  const counts = postCountsByCategory();
  for (const c of s.categories) {
    const row = getPostCategory(c.id);
    // Adı değiştirilen ya da içinde yazı olan kategori sahibinindir.
    if (!row || row.title !== c.title || counts.get(c.id)) continue;
    deletePostCategory(c.id);
    // Örnek kategorinin adresini kimse bilmez: yönlendirme listesinde iz bırakmasın.
    for (const { code } of allLanguages()) dropRedirectsFrom(postCategoryPath(code, row));
  }
  const used = imageUsage();
  for (const id of s.images) if (!used.get(id)?.length) await deleteImage(id);
  db.delete(schema.settings).where(eq(schema.settings.key, KEY)).run();
  return { removed: gone.length, kept: rows.length - gone.length };
}

/** İşi aynı anda en çok `n` öğe için yapar: görsellerin boyutları üretilirken bellek ve işlemci taşmasın. Biri hata
 *  verirse yenisi başlamaz ve başlamış olanlar beklenir: çağıran, geride iş kalmadan temizlik yapabilir. */
async function inTurns<T>(items: readonly T[], n: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  const failed: unknown[] = [];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let item = queue.shift(); item && !failed.length; item = queue.shift()) await run(item).catch((err) => failed.push(err));
  }));
  if (failed.length) throw failed[0];
}
