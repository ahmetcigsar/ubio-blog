// Görsel hattı: özgün dosya depoya yazılır, AVIF ve WebP boyutları üretilir ve bunlar da depoya kaydedilir.
// Boyutlar varsayılan olarak sunucuda (sharp) üretilir; istenirse Cloudflare görsel dönüştürmesinden alınır
// (bkz. providers.imageEngine). Ziyaretçiye her zaman önceden üretilmiş dosyalar sunulur.
import { pt } from '../pt';
import { adm } from '../admin-path';
import { safeGetBytes } from './safe-fetch';
import { UserError } from './http';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, lt, notInArray } from 'drizzle-orm';
import { resizeImage } from '@platform/resize';
import { db, schema } from '../../db';
import { contains } from '../../db/contains';
import type { ImageVariant } from '../../db/schema';
import { putObject, deleteObjects, transformUrl, publicUrl } from './storage';
import { imageEngine } from './providers';
import { defaultLocale } from '../locale';
import { CUSTOM_PREFIX as CUSTOM_PAGE_PREFIX } from './pages';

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
const REMOTE_HOSTS = ['image.tmdb.org', 'covers.openlibrary.org', 'i.scdn.co', 'i.ytimg.com', 'books.google.com', 'images.igdb.com', 'lastfm.freetls.fastly.net'];
const REDIRECT_HOSTS = /^(archive\.org|ia\d+\.us\.archive\.org)$/;

export class ImageError extends UserError {}

/** Dosyaları depoya yazar ve boyutlarını üretir. İlk sürüm `originals/<kimlik>.<uzantı>` ve `img/<kimlik>/<genişlik>.<biçim>`
 *  adlarını, değiştirilen görselin sonraki sürümleri `originals/<kimlik>-v2.<uzantı>` ve `img/<kimlik>/v2/<genişlik>.<biçim>`
 *  adlarını alır: dosyalar bir yıl değişmez diye önbelleğe alındığından yeni görsel yeni adreste durmalıdır. */
async function storeImage(id: string, version: number, data: Uint8Array, contentType: string) {
  const ext = TYPES[contentType.split(';')[0]!.trim().toLowerCase()];
  if (!ext) throw new ImageError(pt('Unsupported image type. Upload a JPEG, PNG, WebP, AVIF or GIF.'));
  if (data.byteLength > MAX_BYTES) throw new ImageError(pt('The image is over the 25 MB limit.'));

  const originalKey = version > 1 ? `originals/${id}-v${version}.${ext}` : `originals/${id}.${ext}`;
  await putObject(originalKey, data, contentType);

  let width: number | null = null;
  let height: number | null = null;
  const variants: ImageVariant[] = [];
  const keyOf = (w: number, format: string) => (version > 1 ? `img/${id}/v${version}/${w}.${format}` : `img/${id}/${w}.${format}`);
  const widthsFor = (full: number | null) => (full ? [...new Set(WIDTHS.filter((w) => w < full).concat(Math.min(full, 2400)))].sort((a, b) => a - b) : [960]);

  try {
    if (imageEngine().engine === 'cloudflare') {
      const info = await fetch(transformUrl(originalKey, 'format=json')!);
      if (info.ok) {
        const json = (await info.json()) as { original?: { width?: number; height?: number } };
        width = json.original?.width ?? null;
        height = json.original?.height ?? null;
      }
      await Promise.all(
        widthsFor(width).flatMap((w) =>
          FORMATS.map(async (format) => {
            const res = await fetch(transformUrl(originalKey, `format=${format},width=${w},fit=scale-down,quality=78`)!);
            // AVIF çok büyük görsellerde başka biçime düşebilir; beklenen biçim değilse kaydetme.
            if (!res.ok || !res.headers.get('content-type')?.includes(format)) return;
            await putObject(keyOf(w, format), new Uint8Array(await res.arrayBuffer()), `image/${format}`);
            variants.push({ w, h: width && height ? Math.round((w * height) / width) : 0, format, key: keyOf(w, format) });
          }),
        ),
      );
    } else {
      // Hareketli GIF boyutlandırılmaz: özgün dosya sunulur (AVIF/WebP'ye çevirmek hareketi bozabilir).
      ({ width, height } = await resizeImage(data, (full) => (ext === 'gif' ? [] : widthsFor(full)), FORMATS, async (w, h, format, body) => {
        await putObject(keyOf(w, format), body, `image/${format}`);
        variants.push({ w, h, format, key: keyOf(w, format) });
      }));
    }
  } catch (err) {
    console.error('[image] sizes could not be generated, the original file will be used:', err);
  }

  variants.sort((a, b) => a.w - b.w);
  return { originalKey, width, height, variants };
}

export async function createImage(data: Uint8Array, contentType: string, alt?: string) {
  const id = randomBytes(9).toString('base64url');
  const stored = await storeImage(id, 1, data, contentType);
  await db.insert(schema.images).values({ id, ...stored, alt: alt ?? null });
  return id;
}

/** Özgün dosya adındaki sürüm (originals/<kimlik>-v3.jpg → 3; sürümsüz ad 1). Kimliğin kendisi "-v2" ile bitebilir;
 *  bu yüzden ad, kimlikten sonrasına bakılarak okunur. */
export const imageVersion = (row: Pick<ImageRow, 'id' | 'originalKey'>) =>
  Number(row.originalKey.slice(`originals/${row.id}`.length).match(/^-v(\d+)\./)?.[1] ?? 1);

/** Görselin dosyasını değiştirir; kimlik aynı kaldığından kullanıldığı her yerde (kapak, yazı metni, bülten taslağı,
 *  profil) yenisi görünür. Alt metin korunur. Eski dosyalar silinir (R2'de çöp önekine taşınır); yalnızca gönderilmiş
 *  bir bültende geçen görselinkiler kalır, çünkü giden e-postalar eski adresi gösterir. */
export async function replaceImage(id: string, data: Uint8Array, contentType: string) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  const stored = await storeImage(id, imageVersion(row) + 1, data, contentType);
  db.update(schema.images).set(stored).where(eq(schema.images.id, id)).run();
  const oldKeys = [row.originalKey, ...row.variants.map((v) => v.key)];
  const mailed = db
    .select({ body: schema.newsletterIssues.body })
    .from(schema.newsletterIssues)
    .where(inArray(schema.newsletterIssues.status, ['sending', 'sent']))
    .all()
    .some((r) => imageIdsIn(r.body).includes(id));
  if (!mailed) {
    // Yeni sürüm kaydedildi; eski dosyalar silinemezse işlem başarısız sayılmaz.
    await deleteObjects(oldKeys).catch((err) => console.warn('[image] old version could not be deleted:', (err as Error).message));
  }
  return { keptOld: mailed };
}

export async function createImageFromFile(file: File, alt?: string) {
  return createImage(new Uint8Array(await file.arrayBuffer()), file.type, alt);
}

export async function createImageFromUrl(url: string, alt?: string) {
  let u = new URL(url);
  if (u.protocol !== 'https:' || !REMOTE_HOSTS.includes(u.hostname)) {
    throw new ImageError(pt('Images cannot be fetched from this address.'));
  }
  // Yönlendirmeler elle izlenir: her adımda hedefin izinli bir alan adı olduğu denetlenir.
  let res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  for (let hop = 0; res.status >= 300 && res.status < 400 && hop < 4; hop++) {
    const next = new URL(res.headers.get('location') ?? '', u);
    if (next.protocol !== 'https:' || !(REMOTE_HOSTS.includes(next.hostname) || REDIRECT_HOSTS.test(next.hostname))) {
      throw new ImageError(pt('The image redirected to an address that is not allowed.'));
    }
    u = next;
    res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  }
  if (!res.ok) throw new ImageError(pt('The image could not be downloaded.'));
  return createImage(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') ?? '', alt);
}

/** Başka bir sitedeki görseli indirir (yazı içe aktarma): iç ağ adreslerine istek atılmaz, boyut sınırlıdır. */
export async function createImageFromSite(url: string, alt?: string) {
  const res = await safeGetBytes(url, { maxBytes: MAX_BYTES + 1, timeoutMs: 20_000 });
  if (res.status !== 200) throw new ImageError(pt('The image could not be downloaded.'));
  return createImage(res.body, res.contentType, alt);
}
/** Dosya adının uzantısından görsel türü; desteklenmiyorsa null. */
export const imageTypeOf = (name: string) => {
  const ext = name.split('.').pop()!.toLowerCase().replace('jpeg', 'jpg');
  return Object.keys(TYPES).find((t) => TYPES[t] === ext) ?? null;
};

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

/** Görsel adresinden kimliği çıkarır (R2'deki boyutlar ya da özgün dosya, değiştirilmiş görselin sürümlü adları dahil).
 *  Kimlikler 12 karakterdir. */
export const IMAGE_ID_IN_URL = /\/(?:img\/([A-Za-z0-9_-]{12})\/(?:v\d+\/)?\d+\.\w+|originals\/([A-Za-z0-9_-]{12})(?:-v\d+)?\.\w+)/g;

export function imageIdsIn(text: string) {
  return [...text.matchAll(IMAGE_ID_IN_URL)].map((m) => (m[1] ?? m[2])!);
}

/** Bir görselin kullanıldığı yer: panelde gösterilecek ad ve (varsa) düzenleme adresi. */
export interface ImageUse { label: string; href?: string }

/** Görsel kimliğinden kullanıldığı yerlere: yazılar, kayıtlar, sayfalar, profil, eski sürümler, bültenler ve
 *  ayarlar. Kullanılmayan görselleri bulmak ve medya kütüphanesinde "nerede kullanılıyor" göstermek için. */
export function imageUsage() {
  const map = new Map<string, ImageUse[]>();
  const add = (id: string | null | undefined, use: ImageUse) => {
    if (!id) return;
    const list = map.get(id);
    if (!list) map.set(id, [use]);
    else if (!list.some((u) => u.label === use.label && u.href === use.href)) list.push(use);
  };
  const inText = (text: string, use: ImageUse) => imageIdsIn(text).forEach((id) => add(id, use));

  // Yazı başlıkları: varsayılan dildeki, yoksa ilk bulunan.
  const titles = new Map<number, string>();
  for (const r of db.select({ postId: schema.postTranslations.postId, locale: schema.postTranslations.locale, title: schema.postTranslations.title }).from(schema.postTranslations).all()) {
    if (!titles.has(r.postId) || r.locale === defaultLocale()) titles.set(r.postId, r.title || pt('Untitled post'));
  }
  const post = (id: number, what?: string): ImageUse => ({ label: pt('Post: {v1}{v2}', { v1: titles.get(id) ?? pt('Untitled post'), v2: what ? ` (${what})` : '' }), href: adm(`/posts/${id}`) });

  for (const r of db.select({ id: schema.posts.id, cover: schema.posts.coverImageId, social: schema.posts.socialImageId }).from(schema.posts).all()) {
    add(r.cover, post(r.id, 'kapak'));
    add(r.social, post(r.id, pt('share image')));
  }
  for (const r of db.select({ postId: schema.postTranslations.postId, body: schema.postTranslations.body }).from(schema.postTranslations).all()) inText(r.body, post(r.postId));
  // Geri yüklenebilen eski sürümlerdeki görseller de korunur (yoksa sürüm geri yüklenince kırık çıkar).
  for (const r of db.select({ postId: schema.postRevisions.postId, body: schema.postRevisions.body }).from(schema.postRevisions).all()) inText(r.body, post(r.postId, pt('old version')));

  for (const r of db.select({ id: schema.mediaItems.id, title: schema.mediaItems.title, imageId: schema.mediaItems.imageId, note: schema.mediaItems.note, i18n: schema.mediaItems.i18n }).from(schema.mediaItems).all()) {
    const use = { label: pt('Entry: {title}', { title: r.title }), href: adm(`/entries/${r.id}`) };
    add(r.imageId, use);
    // Kayıt notları (diğer dillerdekiler dahil).
    inText(`${r.note ?? ''} ${JSON.stringify(r.i18n)}`, use);
  }
  // Çöp kutusundaki kayıtların kapakları: kayıt geri alınınca kapağı da dönsün.
  for (const r of db.select({ title: schema.mediaTrash.title, imageId: schema.mediaTrash.imageId }).from(schema.mediaTrash).all()) {
    add(r.imageId, { label: pt('Deleted entry: {title}', { title: r.title }), href: adm('/entries/trash') });
  }

  for (const r of db.select({ key: schema.pages.key, title: schema.pages.title, imageId: schema.pages.imageId, body: schema.pages.body }).from(schema.pages).all()) {
    const use: ImageUse = r.key.startsWith(CUSTOM_PAGE_PREFIX)
      ? { label: pt('Page: {v1}', { v1: r.title || r.key.slice(CUSTOM_PAGE_PREFIX.length) }), href: adm(`/pages/${r.key.slice(CUSTOM_PAGE_PREFIX.length)}`) }
      : r.key === 'about'
        ? { label: pt('About page'), href: adm('/pages/about') }
        : r.key === 'privacy'
          ? { label: pt('Privacy page'), href: adm('/pages/privacy') }
          : r.key === 'now'
            ? { label: pt('Now page text'), href: adm('/pages') }
            : { label: pt('Page: {v1}', { v1: r.title || r.key }) };
    add(r.imageId, use);
    inText(r.body, use);
  }

  // Bağlantılar sayfasındaki düğmelerin küçük görselleri.
  for (const r of db.select({ label: schema.links.label, imageId: schema.links.imageId }).from(schema.links).all()) {
    add(r.imageId, { label: pt('Link: {label}', { label: r.label }), href: adm('/links') });
  }

  // Gönderilmiş ya da taslaktaki bültenler: gönderilen e-postadaki görsel silinirse e-posta kırık görünür.
  for (const r of db.select({ id: schema.newsletterIssues.id, subject: schema.newsletterIssues.subject, body: schema.newsletterIssues.body }).from(schema.newsletterIssues).all()) {
    inText(r.body, { label: pt('Newsletter: {v1}', { v1: r.subject || pt('No subject') }), href: adm(`/newsletter/${r.id}`) });
  }
  // Kategori ya da liste tanıtımları (diğer dillerdekiler dahil).
  for (const r of db.select({ id: schema.lists.id, title: schema.lists.title, intro: schema.lists.intro, i18n: schema.lists.i18n }).from(schema.lists).all()) {
    inText(`${r.intro ?? ''} ${JSON.stringify(r.i18n)}`, { label: pt('List: {title}', { title: r.title }), href: adm(`/lists/${r.id}`) });
  }
  for (const r of db.select({ title: schema.categories.title, intro: schema.categories.intro, i18n: schema.categories.i18n }).from(schema.categories).all()) {
    inText(`${r.intro ?? ''} ${JSON.stringify(r.i18n)}`, { label: pt('Section: {title}', { title: r.title }), href: adm('/collections') });
  }

  // Henüz kaydedilmemiş otomatik kayıtlar (kapak kimliği dahil) ve ayarlardaki her şey (yazı şablonları,
  // site görselleri): JSON içindeki 12 karakterlik kimlikler de sayılır. Görsel olmayan bir değeri kimlik
  // sanmak zararsızdır; yalnızca o kimlikte bir görsel varsa korunur.
  const bare = (text: string, use: ImageUse) => {
    inText(text, use);
    for (const m of text.matchAll(/"([A-Za-z0-9_-]{12})"/g)) add(m[1]!, use);
  };
  for (const r of db.select({ postId: schema.postAutosaves.postId, data: schema.postAutosaves.data }).from(schema.postAutosaves).all()) bare(r.data, post(r.postId, pt('unsaved changes')));
  for (const r of db.select({ key: schema.settings.key, value: schema.settings.value }).from(schema.settings).all()) {
    // Site ayarlarındaki profil görseli düz kimlik olarak durur.
    if (r.key === 'avatar') {
      const use = { label: pt('Profile picture'), href: adm('/site?section=identity') };
      add(r.value, use);
      bare(r.value, use);
    } else bare(r.value, { label: pt('Site settings'), href: adm('/site') });
  }
  return map;
}

/** Bir yazı, kayıt, sayfa, profil ya da eski sürüm tarafından kullanılan görsellerin kimlikleri. */
const usedImageIds = () => new Set(imageUsage().keys());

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
    console.warn('[image] old image could not be deleted; the next clean-up will remove it:', (err as Error).message);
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
    .where(and(notInArray(schema.images.id, covers), q ? contains(schema.images.alt, q) : undefined))
    .orderBy(desc(schema.images.createdAt), desc(schema.images.id))
    .limit(limit + 1)
    .offset(Math.max(opts.offset ?? 0, 0))
    .all();
  return {
    items: rows.slice(0, limit).map((r) => ({ id: r.id, url: imageUrl(r, 1600), preview: imageUrl(r, 960), thumb: imageUrl(r, 480), alt: r.alt ?? '', width: r.width, height: r.height })),
    more: rows.length > limit,
  };
}

/** Medya kütüphanesi ekranının süzgeçleri: yazı ve sayfa görselleri, kayıt kapakları, kullanılmayanlar, alt metni
 *  olmayanlar ya da tümü. Kayıt kapakları alt metin denetimine girmez: sitede onların alt metni kaydın adıdır. */
export type MediaFilter = 'content' | 'covers' | 'unused' | 'noalt' | 'all';
export const MEDIA_FILTERS: MediaFilter[] = ['content', 'covers', 'unused', 'noalt', 'all'];

export interface MediaAsset {
  id: string;
  url: string;
  thumb: string;
  preview: string;
  original: string;
  alt: string;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** Kayıt kapağı (ya da çöpteki kaydın kapağı): alt metni sitede kaydın adıdır. */
  cover: boolean;
  uses: ImageUse[];
}

/** Kayıtların ve çöpteki kayıtların kapakları. */
function coverIds(): Set<string> {
  const covers = new Set<string>();
  for (const r of db.select({ id: schema.mediaItems.imageId }).from(schema.mediaItems).where(isNotNull(schema.mediaItems.imageId)).all()) covers.add(r.id!);
  for (const r of db.select({ id: schema.mediaTrash.imageId }).from(schema.mediaTrash).where(isNotNull(schema.mediaTrash.imageId)).all()) covers.add(r.id!);
  return covers;
}

const asset = (r: ImageRow, uses: ImageUse[], cover: boolean): MediaAsset => ({
  id: r.id,
  url: imageUrl(r, 1600),
  thumb: imageUrl(r, 480),
  preview: imageUrl(r, 960),
  original: publicUrl(r.originalKey),
  alt: r.alt ?? '',
  width: r.width,
  height: r.height,
  createdAt: r.createdAt.toISOString(),
  cover,
  uses,
});

/** Medya kütüphanesi: bütün görseller, kullanıldıkları yerlerle birlikte, en yenisi önce. `q` alt metinde aranır.
 *  Kullanım haritası her istekte baştan çıkarılır; tek kişilik sitede görsel sayısı bunu kaldırır. */
export function listMediaAssets(opts: { q?: string; filter?: MediaFilter; offset?: number; limit?: number } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 48, 1), 96);
  const offset = Math.max(opts.offset ?? 0, 0);
  const q = opts.q?.trim().slice(0, 80).replace(/[%_]/g, '');
  const filter = opts.filter ?? 'content';
  const usage = imageUsage();
  const covers = coverIds();
  // Yeni yüklenmiş ama henüz bir yere eklenmemiş görsel "kullanılmayan" sayılır; Medya'daki toplu temizlik ("Hepsini sil") ise bir
  // günden yenileri atlar (bkz. findOrphanImages).
  const keep = (r: ImageRow) =>
    filter === 'all'
      ? true
      : filter === 'covers'
        ? covers.has(r.id)
        : filter === 'unused'
          ? !usage.has(r.id)
          : filter === 'noalt'
            ? !covers.has(r.id) && !r.alt?.trim()
            : !covers.has(r.id);
  const rows = db
    .select()
    .from(schema.images)
    .where(q ? contains(schema.images.alt, q) : undefined)
    .orderBy(desc(schema.images.createdAt), desc(schema.images.id))
    .all()
    .filter(keep);
  return {
    items: rows.slice(offset, offset + limit).map((r) => asset(r, usage.get(r.id) ?? [], covers.has(r.id))),
    total: rows.length,
    more: rows.length > offset + limit,
  };
}

/** Kütüphanedeki bir görsel (yükleme sonrası ızgaraya eklemek için). */
export function mediaAsset(id: string) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  return row ? asset(row, imageUsage().get(id) ?? [], coverIds().has(id)) : null;
}

/** Görselin kendi alt metni: kapak, paylaşım görseli ve profil görseli bunu kullanır. Yazı gövdesindeki
 *  Markdown görselleri alt metni metnin içinde taşır; o metinler burada değişmez. */
export function setImageAlt(id: string, alt: string) {
  const clean = alt.replace(/[[\]]/g, '').trim().slice(0, 200);
  const res = db.update(schema.images).set({ alt: clean || null }).where(eq(schema.images.id, id)).run();
  if (!res.changes) throw new ImageError(pt('Image not found.'), 404);
  return clean;
}

/** Kütüphaneden silme: yalnızca hiçbir yerde kullanılmayan görseller silinir, yoksa yazılarda kırık görsel kalır. */
export async function deleteUnusedImages(ids: string[]) {
  const usage = imageUsage();
  const list = [...new Set(ids)].slice(0, 200);
  const blocked = list.filter((id) => usage.has(id));
  const gone: string[] = [];
  for (const id of list) {
    if (usage.has(id)) continue;
    await deleteImage(id);
    gone.push(id);
  }
  return { deleted: gone, blocked };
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
