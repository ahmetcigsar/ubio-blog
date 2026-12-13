// Görsel hattı: özgün dosya R2'ye yüklenir, Cloudflare Images dönüştürmesinden
// geçirilerek AVIF ve WebP boyutları üretilir ve bunlar da R2'ye kaydedilir.
// Ziyaretçiye her zaman önceden üretilmiş dosyalar sunulur.
import { UserError } from './http';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, like, lt, notInArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { ImageVariant } from '../../db/schema';
import { putObject, deleteObjects, transformUrl, publicUrl, canTransform } from './storage';

const WIDTHS = [480, 960, 1600, 2400];
const FORMATS = ['avif', 'webp'] as const;
const MAX_BYTES = 25 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};

/** Dışarıdan görsel indirirken yalnızca bu kaynaklara izin verilir. Open Library kapakları
 *  archive.org'a yönlendirdiği için o alan adları da (yalnızca yönlendirme hedefi olarak) kabul edilir. */
const REMOTE_HOSTS = ['image.tmdb.org', 'covers.openlibrary.org', 'i.scdn.co', 'i.ytimg.com', 'books.google.com'];
const REDIRECT_HOSTS = /^(archive\.org|ia\d+\.us\.archive\.org)$/;

export class ImageError extends UserError {}

export async function createImage(data: Uint8Array, contentType: string, alt?: string) {
  const ext = TYPES[contentType.split(';')[0]!.trim().toLowerCase()];
  if (!ext) throw new ImageError('Desteklenmeyen görsel türü. JPEG, PNG, WebP, AVIF ya da GIF yükleyin.');
  if (data.byteLength > MAX_BYTES) throw new ImageError('Görsel 25 MB sınırını aşıyor.');

  const id = randomBytes(9).toString('base64url');
  const originalKey = `originals/${id}.${ext}`;
  await putObject(originalKey, data, contentType);

  let width: number | null = null;
  let height: number | null = null;
  const variants: ImageVariant[] = [];

  if (canTransform) {
    try {
      const info = await fetch(transformUrl(originalKey, 'format=json'));
      if (info.ok) {
        const json = (await info.json()) as { original?: { width?: number; height?: number } };
        width = json.original?.width ?? null;
        height = json.original?.height ?? null;
      }
      const targets = width ? WIDTHS.filter((w) => w < width!).concat(Math.min(width, 2400)) : [960];
      const unique = [...new Set(targets)].sort((a, b) => a - b);
      await Promise.all(
        unique.flatMap((w) =>
          FORMATS.map(async (format) => {
            const res = await fetch(transformUrl(originalKey, `format=${format},width=${w},fit=scale-down,quality=78`));
            // AVIF çok büyük görsellerde başka biçime düşebilir; beklenen biçim değilse kaydetme.
            if (!res.ok || !res.headers.get('content-type')?.includes(format)) return;
            const key = `img/${id}/${w}.${format}`;
            await putObject(key, new Uint8Array(await res.arrayBuffer()), `image/${format}`);
            const h = width && height ? Math.round((w * height) / width) : 0;
            variants.push({ w, h, format, key });
          }),
        ),
      );
    } catch (err) {
      console.error('[görsel] dönüştürme başarısız, özgün dosya kullanılacak:', err);
    }
  }

  variants.sort((a, b) => a.w - b.w);
  await db.insert(schema.images).values({ id, originalKey, width, height, variants, alt: alt ?? null });
  return id;
}

export async function createImageFromFile(file: File, alt?: string) {
  return createImage(new Uint8Array(await file.arrayBuffer()), file.type, alt);
}

export async function createImageFromUrl(url: string, alt?: string) {
  let u = new URL(url);
  if (u.protocol !== 'https:' || !REMOTE_HOSTS.includes(u.hostname)) {
    throw new ImageError('Bu adresten görsel alınamaz.');
  }
  // Yönlendirmeler elle izlenir: her adımda hedefin izinli bir alan adı olduğu denetlenir.
  let res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  for (let hop = 0; res.status >= 300 && res.status < 400 && hop < 4; hop++) {
    const next = new URL(res.headers.get('location') ?? '', u);
    if (next.protocol !== 'https:' || !(REMOTE_HOSTS.includes(next.hostname) || REDIRECT_HOSTS.test(next.hostname))) {
      throw new ImageError('Görsel izin verilmeyen bir adrese yönlendirdi.');
    }
    u = next;
    res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  }
  if (!res.ok) throw new ImageError('Görsel indirilemedi.');
  return createImage(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') ?? '', alt);
}

export async function deleteImage(id: string | null | undefined) {
  if (!id) return;
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) return;
  await deleteObjects([row.originalKey, ...row.variants.map((v) => v.key)]);
  await db.delete(schema.images).where(eq(schema.images.id, id));
}

export type ImageRow = typeof schema.images.$inferSelect;

/** Şablonlarda kullanılacak kaynak listesi. */
export function imageSources(img: ImageRow) {
  const set = (format: string) =>
    img.variants
      .filter((v) => v.format === format)
      .map((v) => `${publicUrl(v.key)} ${v.w}w`)
      .join(', ');
  const webp = img.variants.filter((v) => v.format === 'webp');
  const fallback = webp.length ? publicUrl(webp[Math.min(webp.length - 1, 2)]!.key) : publicUrl(img.originalKey);
  return { avif: set('avif'), webp: set('webp'), fallback, width: img.width, height: img.height, alt: img.alt ?? '' };
}

/** Görsel adresinden kimliği çıkarır (R2'deki boyutlar ya da özgün dosya). Kimlikler 12 karakterdir. */
export const IMAGE_ID_IN_URL = /\/(?:img\/([A-Za-z0-9_-]{12})\/\d+\.\w+|originals\/([A-Za-z0-9_-]{12})\.\w+)/g;

export function imageIdsIn(text: string) {
  return [...text.matchAll(IMAGE_ID_IN_URL)].map((m) => (m[1] ?? m[2])!);
}

/** Bir yazı, kayıt, sayfa, profil ya da eski sürüm tarafından kullanılan görsellerin kimlikleri. */
function usedImageIds() {
  const used = new Set<string>();
  for (const r of db.select({ id: schema.posts.coverImageId, social: schema.posts.socialImageId }).from(schema.posts).all()) {
    if (r.id) used.add(r.id);
    if (r.social) used.add(r.social);
  }
  for (const r of db.select({ id: schema.mediaItems.imageId }).from(schema.mediaItems).all()) if (r.id) used.add(r.id);
  // Çöp kutusundaki kayıtların kapakları: kayıt geri alınınca kapağı da dönsün.
  for (const r of db.select({ id: schema.mediaTrash.imageId }).from(schema.mediaTrash).all()) if (r.id) used.add(r.id);
  for (const r of db.select({ id: schema.pages.imageId, body: schema.pages.body }).from(schema.pages).all()) {
    if (r.id) used.add(r.id);
    imageIdsIn(r.body).forEach((id) => used.add(id));
  }
  // Site ayarlarındaki profil görseli
  const avatar = db.select().from(schema.settings).where(eq(schema.settings.key, 'avatar')).get()?.value;
  if (avatar) used.add(avatar);
  for (const r of db.select({ body: schema.postTranslations.body }).from(schema.postTranslations).all()) {
    imageIdsIn(r.body).forEach((id) => used.add(id));
  }
  // Geri yüklenebilen eski sürümlerdeki görseller de korunur (yoksa sürüm geri yüklenince kırık çıkar).
  for (const r of db.select({ body: schema.postRevisions.body }).from(schema.postRevisions).all()) {
    imageIdsIn(r.body).forEach((id) => used.add(id));
  }
  // Gönderilmiş ya da taslaktaki bültenler: gönderilen e-postadaki görsel silinirse e-posta kırık görünür.
  for (const r of db.select({ body: schema.newsletterIssues.body }).from(schema.newsletterIssues).all()) {
    imageIdsIn(r.body).forEach((id) => used.add(id));
  }
  // Kayıt notları ve kategori ya da liste tanıtımları (diğer dillerdekiler dahil).
  for (const r of db.select({ note: schema.mediaItems.note, i18n: schema.mediaItems.i18n }).from(schema.mediaItems).all()) {
    imageIdsIn(`${r.note ?? ''} ${JSON.stringify(r.i18n)}`).forEach((id) => used.add(id));
  }
  for (const r of db.select({ intro: schema.lists.intro, i18n: schema.lists.i18n }).from(schema.lists).all()) {
    imageIdsIn(`${r.intro ?? ''} ${JSON.stringify(r.i18n)}`).forEach((id) => used.add(id));
  }
  for (const r of db.select({ intro: schema.categories.intro, i18n: schema.categories.i18n }).from(schema.categories).all()) {
    imageIdsIn(`${r.intro ?? ''} ${JSON.stringify(r.i18n)}`).forEach((id) => used.add(id));
  }
  // Henüz kaydedilmemiş otomatik kayıtlar (kapak kimliği dahil) ve ayarlardaki her şey (yazı şablonları,
  // site görselleri): JSON içindeki 12 karakterlik kimlikler de sayılır. Görsel olmayan bir değeri kimlik
  // sanmak zararsızdır; yalnızca o kimlikte bir görsel varsa korunur.
  const bare = (text: string) => {
    imageIdsIn(text).forEach((id) => used.add(id));
    for (const m of text.matchAll(/"([A-Za-z0-9_-]{12})"/g)) used.add(m[1]!);
  };
  for (const r of db.select({ data: schema.postAutosaves.data }).from(schema.postAutosaves).all()) bare(r.data);
  for (const r of db.select({ value: schema.settings.value }).from(schema.settings).all()) bare(r.value);
  return used;
}

/** Artık bir yerden çıkarılan görselleri, başka hiçbir yerde kullanılmıyorlarsa siler. Kütüphaneden seçilen
 *  görsel birden çok yazıda bulunabildiği için kapak değişince ya da yazı silinince görsel körlemesine silinmez. */
export async function releaseImages(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!list.length) return;
  // Asıl işlem (kayıt, silme) bu çağrıdan önce veritabanına yazılmıştır. Depolama anlık hata verirse işlem
  // başarısız sayılmaz; artakalan görseli Sistem → "Kullanılmayan görselleri temizle" sonra süpürür.
  try {
    const used = usedImageIds();
    for (const id of list) if (!used.has(id)) await deleteImage(id);
  } catch (err) {
    console.warn('[görsel] eski görsel silinemedi; temizlikte silinecek:', (err as Error).message);
  }
}
export const releaseImage = (id: string | null | undefined) => releaseImages([id]);

/** Görsel kütüphanesi: yazılara ve sayfalara yüklenmiş görseller, en yenisi önce. Kayıtların afiş ve
 *  kapakları (sayıca çok ve yazıda yeniden kullanılmaz) listelenmez. `q` alt metinde aranır. */
export function listLibrary(opts: { q?: string; offset?: number; limit?: number } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 24, 1), 60);
  const q = opts.q?.trim().slice(0, 80);
  const covers = db.select({ id: schema.mediaItems.imageId }).from(schema.mediaItems).where(isNotNull(schema.mediaItems.imageId));
  const rows = db
    .select()
    .from(schema.images)
    .where(and(notInArray(schema.images.id, covers), q ? like(schema.images.alt, `%${q.replace(/[%_]/g, '')}%`) : undefined))
    .orderBy(desc(schema.images.createdAt), desc(schema.images.id))
    .limit(limit + 1)
    .offset(Math.max(opts.offset ?? 0, 0))
    .all();
  return {
    items: rows.slice(0, limit).map((r) => ({ id: r.id, url: imageUrl(r, 1600), preview: imageUrl(r, 960), thumb: imageUrl(r, 480), alt: r.alt ?? '', width: r.width, height: r.height })),
    more: rows.length > limit,
  };
}

/** Hiçbir yazı, kayıt ya da sayfa tarafından kullanılmayan görseller. Yeni yüklenmiş ama henüz
 *  kaydedilmemiş görseller silinmesin diye bir günden yeni olanlar sayılmaz. */
export function findOrphanImages() {
  const used = usedImageIds();
  return db
    .select()
    .from(schema.images)
    .where(lt(schema.images.createdAt, new Date(Date.now() - 86400_000)))
    .all()
    .filter((img) => !used.has(img.id));
}

export async function deleteOrphanImages() {
  const orphans = findOrphanImages();
  for (const img of orphans) await deleteImage(img.id);
  return orphans.length;
}

export const imagesById = (ids: string[]) =>
  ids.length ? db.select().from(schema.images).where(inArray(schema.images.id, ids)).all() : [];

/** Paylaşım kartı (OG) ve Markdown içi kullanım için tek adres. */
export function imageUrl(img: ImageRow, maxWidth = 1600) {
  const webp = img.variants.filter((v) => v.format === 'webp' && v.w <= maxWidth);
  return webp.length ? publicUrl(webp[webp.length - 1]!.key) : publicUrl(img.originalKey);
}
