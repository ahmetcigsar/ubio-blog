// İndirmeler modülü: dosya yükleme, sürümler, erişim durumları (açık, gizli bağlantı, şifreli, kapalı), koleksiyonlar
// ve indirme sayaçları.
//
// Dosyalar sitenin kendi deposunda durur (sunucuda disk, Cloudflare'de R2; S3 deposu seçilmiş olsa da): o depo herkese
// açık değildir. Anahtarları tahmin edilemez, hiçbir sayfada geçmez ve /media adresinden sunulmaz; dosya yalnızca
// /api/download ucundan, erişim her istekte denetlenerek ve akışla (belleğe alınmadan) verilir.
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, max, min, ne, or, sql } from 'drizzle-orm';
import { diskSpace, fileSize, openFile, putFileStream, removeFile } from '@platform/files';
import { UPLOAD_LIMIT } from '@platform/runtime';
import { db, memo, schema } from '../../db';
import { extensionOf, isVisibility, type Visibility } from '../downloads';
import { slugify } from '../format';
import { cleanI18n, localized, locales, path, type Locale } from '../i18n';
import { pt } from '../pt';
import { env } from './env';
import { UserError } from './http';
import { imagesById, imageUrl } from './images';
import { moduleFlag, moduleOn } from './modules';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo } from './redirects';
import { hmac, limitIp, safeEqual } from './security';
import { dayOf, daysAgo, pagePath, referrerHost } from './traffic';

const { downloads, downloadVersions, downloadCollections, downloadDays, downloadSources } = schema;

export type DownloadRow = typeof downloads.$inferSelect;
export type VersionRow = typeof downloadVersions.$inferSelect;
export type CollectionRow = typeof downloadCollections.$inferSelect;

export class DownloadError extends UserError {}

export const downloadsOn = () => moduleOn('downloads');
/** Herkese açık dosyaların listelendiği sayfa (/downloads) yayında mı. */
export const listingOn = () => moduleFlag('downloads', 'listing');
export const uploadLimit = () => UPLOAD_LIMIT;
/** İndirme sayıları ziyaretçiye gösterilsin mi. */
export const countsShown = () => moduleFlag('downloads', 'showCount');
/** Çöpteki dosya bu kadar gün geri alınabilir; sonra kalıcı silinir. */
export const TRASH_DAYS = 30;

// --- Şifre ve adres ---

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('base64url');
  return `${salt}:${scryptSync(password, salt, 32).toString('base64url')}`;
}
export function checkPassword(password: string, stored: string | null) {
  const [salt, hash] = (stored ?? '').split(':');
  if (!salt || !hash) return false;
  return safeEqual(scryptSync(password, salt, 32).toString('base64url'), hash);
}
/** Gizli bağlantının adresi: 120 bit, tahmin edilemez. */
export const newToken = () => randomBytes(15).toString('base64url');

/** Dosyaların ve koleksiyonların adresleri aynı yerde çözülür (/downloads/<adres>): ikisi arasında da tekildir. */
function uniqueSlug(wanted: string, self: { file?: number; collection?: number }) {
  const base = wanted || 'file';
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const file = db.select({ id: downloads.id }).from(downloads).where(self.file ? and(eq(downloads.slug, slug), ne(downloads.id, self.file)) : eq(downloads.slug, slug)).get();
    const col = db.select({ id: downloadCollections.id }).from(downloadCollections).where(self.collection ? and(eq(downloadCollections.slug, slug), ne(downloadCollections.id, self.collection)) : eq(downloadCollections.slug, slug)).get();
    if (!file && !col) return slug;
  }
}

/** Adres değişince eski adres yenisine gider (301). Yalnızca okunur adıyla açılan (açık, şifreli) öğelerde: gizli
 *  bağlantılı ya da hiç açılmamış bir dosyanın eski adı yeni adını ele vermesin. */
function moveAddress(from: string, to: string, visibility: Visibility) {
  if (from === to) return;
  for (const l of locales()) {
    if (visibility === 'public' || visibility === 'password') addRedirect(path(l, 'downloads', from), path(l, 'downloads', to));
    else dropRedirectsFrom(path(l, 'downloads', to));
  }
}
const forgetAddress = (slug: string) => locales().forEach((l) => dropRedirectsTo(path(l, 'downloads', slug)));

// --- Yükleme ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crcUpdate(crc: number, chunk: Uint8Array) {
  let c = crc;
  for (let i = 0; i < chunk.length; i++) c = CRC_TABLE[(c ^ chunk[i]!) & 0xff]! ^ (c >>> 8);
  return c;
}

/** Görünen dosya adı: yol parçaları ve denetim karakterleri atılır. */
export function cleanFileName(raw: string) {
  const name = raw.normalize('NFC').split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '').trim().replace(/^\.+/, '').slice(0, 180);
  return name || 'file';
}
/** Depodaki anahtar: tahmin edilemeyen klasör + yalın ASCII ad. */
function storageKey(name: string) {
  const ascii = slugify(name.replace(/\.[^.]*$/, ''), 60).replace(/[^a-z0-9-]/g, '') || 'file';
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) : '';
  return `downloads/${randomBytes(16).toString('hex')}/${ascii}${ext ? `.${ext}` : ''}`;
}

/** Diskte her zaman boş bırakılan yer: dolu disk veritabanını da durdurur. */
const DISK_RESERVE = 200 * 1024 * 1024;

export interface StoredUpload { fileKey: string; fileName: string; size: number; contentType: string; sha256: string; crc32: number }

/** İstek gövdesini depoya akıtır; yol üstünde boyutu sayar, SHA-256 ve CRC-32 özetlerini çıkarır. */
export async function storeUpload(input: { body: ReadableStream<Uint8Array> | null; size: number; name: string; type: string }): Promise<StoredUpload> {
  const declared = input.size;
  if (!input.body || !Number.isInteger(declared) || declared <= 0) throw new DownloadError(pt('The file is empty.'));
  if (declared > UPLOAD_LIMIT) throw new DownloadError(pt('The file is larger than the upload limit.'), 413);
  const space = await diskSpace();
  if (space && declared > space.free - DISK_RESERVE) throw new DownloadError(pt('There is not enough free space on the server’s disk for this file.'), 507);
  const fileName = cleanFileName(input.name);
  const fileKey = storageKey(fileName);
  const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(input.type) ? input.type.toLowerCase().slice(0, 100) : 'application/octet-stream';
  const hash = createHash('sha256');
  let crc = 0xffffffff;
  let size = 0;
  const counted = input.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > declared) return controller.error(new Error('longer than declared'));
        hash.update(chunk);
        crc = crcUpdate(crc, chunk);
        controller.enqueue(chunk);
      },
    }),
  );
  try {
    if (!(await putFileStream(fileKey, counted, declared, contentType))) throw new Error('invalid key');
    if (size !== declared) throw new Error('shorter than declared');
  } catch (err) {
    await removeFile(fileKey).catch(() => undefined);
    console.warn('[downloads] upload failed:', (err as Error).message);
    throw new DownloadError(pt('The upload was interrupted. Try again.'));
  }
  return { fileKey, fileName, size, contentType, sha256: hash.digest('hex'), crc32: (crc ^ 0xffffffff) >>> 0 };
}

const nextInCollection = (id: number) => (db.select({ n: max(downloads.collectionPosition) }).from(downloads).where(eq(downloads.collectionId, id)).get()?.n ?? -1) + 1;
const collectionExists = (id: number) => Boolean(db.select({ id: downloadCollections.id }).from(downloadCollections).where(eq(downloadCollections.id, id)).get());

/** Yeni dosya: adı dosya adından gelir. Erişim yüklemede seçilmediyse kapalı başlar; şifreli olamaz (şifresi yoktur). */
export function createDownload(upload: StoredUpload, opts: { visibility?: unknown; collectionId?: number | null } = {}) {
  const visibility = isVisibility(opts.visibility) && opts.visibility !== 'password' ? opts.visibility : 'closed';
  // Koleksiyon yükleme sürerken silinmiş olabilir: dosya o zaman koleksiyonsuz kalır, yükleme boşa gitmez.
  const collectionId = opts.collectionId && collectionExists(opts.collectionId) ? opts.collectionId : null;
  const title = upload.fileName.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 160) || upload.fileName;
  return db.transaction((tx) => {
    const top = (tx.select({ n: min(downloads.position) }).from(downloads).get()?.n ?? 0) - 1;
    const row = tx.insert(downloads).values({ title, slug: uniqueSlug(slugify(title), {}), token: newToken(), position: top, visibility, collectionId, collectionPosition: collectionId ? nextInCollection(collectionId) : 0 }).returning().get();
    for (const l of locales()) dropRedirectsFrom(path(l, 'downloads', row.slug));
    const version = tx.insert(downloadVersions).values({ downloadId: row.id, ...upload }).returning().get();
    tx.update(downloads).set({ versionId: version.id }).where(eq(downloads.id, row.id)).run();
    return row.id;
  });
}

/** Dosyanın yeni sürümü: bağlantılar aynı kalır, artık bu sürüm iner. `keepPrevious` kapalıysa önceki sürüm gizlenir. */
export function addVersion(downloadId: number, upload: StoredUpload, opts: { label?: string; note?: string; keepPrevious?: boolean } = {}) {
  const row = db.select().from(downloads).where(and(eq(downloads.id, downloadId), isNull(downloads.deletedAt))).get();
  if (!row) throw new DownloadError(pt('File not found.'), 404);
  return db.transaction((tx) => {
    if (opts.keepPrevious === false && row.versionId) tx.update(downloadVersions).set({ hidden: true }).where(eq(downloadVersions.id, row.versionId)).run();
    const version = tx.insert(downloadVersions).values({ downloadId, ...upload, label: opts.label?.trim().slice(0, 40) || null, note: opts.note?.trim().slice(0, 2000) || null }).returning().get();
    tx.update(downloads).set({ versionId: version.id, updatedAt: new Date() }).where(eq(downloads.id, downloadId)).run();
    return version.id;
  });
}

// --- Yönetim ---

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** Panelden gelen tarih (datetime-local ya da ISO); boşsa null. */
function parseDate(v: unknown) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new DownloadError(pt('The date is not valid.'));
  return d;
}
function parseLimit(v: unknown) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 1_000_000_000) throw new DownloadError(pt('The download limit must be a whole number above zero.'));
  return n;
}
/** Yeni şifre verilmişse özeti; boşsa önceki. `clear`: şifreyi kaldır (yalnızca bağlantılarda). */
function nextPassword(input: unknown, previous: string | null, clear = false) {
  if (clear) return null;
  if (typeof input !== 'string' || input === '') return previous;
  if (input.length < 4) throw new DownloadError(pt('The password must be at least 4 characters.'));
  return hashPassword(input.slice(0, 200));
}

export interface DownloadInput {
  id: number;
  title?: unknown; description?: unknown; license?: unknown; requirements?: unknown; coverImageId?: unknown; i18n?: unknown; slug?: unknown; visibility?: unknown; password?: unknown;
  expiresAt?: unknown; maxDownloads?: unknown; collectionId?: unknown;
}

export function saveDownload(input: DownloadInput) {
  const existing = db.select().from(downloads).where(and(eq(downloads.id, Number(input.id)), isNull(downloads.deletedAt))).get();
  if (!existing) throw new DownloadError(pt('File not found.'), 404);
  const title = text(input.title, 160);
  if (!title) throw new DownloadError(pt('Give the file a name.'));
  const visibility: Visibility = isVisibility(input.visibility) ? input.visibility : existing.visibility;
  const passwordHash = nextPassword(input.password, existing.passwordHash);
  if (visibility === 'password' && !passwordHash) throw new DownloadError(pt('Set a password for the protected file.'));
  const collectionId = input.collectionId ? Number(input.collectionId) : null;
  if (collectionId && !collectionExists(collectionId)) throw new DownloadError(pt('Collection not found.'));
  const slug = uniqueSlug(slugify(text(input.slug, 90)) || existing.slug, { file: existing.id });
  // Gönderilmeyen alan değişmez: eski bir sekme ya da betik yeni alanları silmesin.
  const cover = input.coverImageId === undefined ? existing.coverImageId : text(input.coverImageId, 40) || null;
  if (cover && cover !== existing.coverImageId && !imagesById([cover])[0]) throw new DownloadError(pt('Image not found.'));
  db.update(downloads)
    .set({
      title,
      description: text(input.description, 2000) || null,
      license: input.license === undefined ? existing.license : text(input.license, 200) || null,
      requirements: input.requirements === undefined ? existing.requirements : text(input.requirements, 300) || null,
      coverImageId: cover,
      i18n: input.i18n === undefined ? existing.i18n : cleanI18n(input.i18n, { title: 160, description: 2000, license: 200, requirements: 300 }, existing.i18n),
      slug,
      visibility,
      passwordHash,
      expiresAt: parseDate(input.expiresAt),
      maxDownloads: parseLimit(input.maxDownloads),
      collectionId,
      collectionPosition: collectionId === existing.collectionId ? existing.collectionPosition : collectionId ? nextInCollection(collectionId) : 0,
      updatedAt: new Date(),
    })
    .where(eq(downloads.id, existing.id))
    .run();
  moveAddress(existing.slug, slug, existing.visibility);
  return existing.id;
}

async function removeFiles(keys: string[]) {
  await Promise.all(keys.map((k) => removeFile(k).catch((err) => console.warn('[downloads] file could not be deleted:', k, (err as Error).message))));
}

/** Dosyaları çöpe atar: hiçbir adresten açılmazlar, TRASH_DAYS gün içinde aynı adres, erişim ve sayılarla geri alınabilirler. */
export function trashDownloads(ids: number[]) {
  const rows = ids.length ? db.select().from(downloads).where(and(inArray(downloads.id, ids), isNull(downloads.deletedAt))).all() : [];
  if (rows.length) db.update(downloads).set({ deletedAt: new Date() }).where(inArray(downloads.id, rows.map((r) => r.id))).run();
  return rows;
}
export function restoreDownloads(ids: number[]) {
  const rows = ids.length ? db.select().from(downloads).where(and(inArray(downloads.id, ids), isNotNull(downloads.deletedAt))).all() : [];
  if (rows.length) db.update(downloads).set({ deletedAt: null }).where(inArray(downloads.id, rows.map((r) => r.id))).run();
  return rows;
}
/** Dosyaları, sürümlerini ve sayılarını kalıcı siler. */
export async function deleteDownloads(ids: number[]) {
  const rows = ids.length ? db.select().from(downloads).where(inArray(downloads.id, ids)).all() : [];
  if (!rows.length) return [];
  const keys = db.select({ key: downloadVersions.fileKey }).from(downloadVersions).where(inArray(downloadVersions.downloadId, rows.map((r) => r.id))).all().map((r) => r.key);
  db.delete(downloads).where(inArray(downloads.id, rows.map((r) => r.id))).run();
  for (const r of rows) forgetAddress(r.slug);
  await removeFiles(keys);
  return rows;
}
/** Çöpteki dosyaları kalıcı siler: verilen kimlikler ya da (zamanlanmış turda) süresi dolanlar. Çöpte olmayana dokunmaz. */
export async function purgeDownloadTrash(ids?: number[], now = Date.now()) {
  const old = db.select({ id: downloads.id }).from(downloads)
    .where(and(isNotNull(downloads.deletedAt), ids ? (ids.length ? inArray(downloads.id, ids) : sql`0`) : lt(downloads.deletedAt, new Date(now - TRASH_DAYS * 86_400_000)))).all();
  return deleteDownloads(old.map((r) => r.id));
}

/** Toplu durum değişikliği. Şifresi olmayan dosya şifreli yapılamaz: atlanır ve sayısı döner. */
export function setVisibility(ids: number[], visibility: Visibility) {
  const rows = ids.length ? db.select().from(downloads).where(inArray(downloads.id, ids)).all() : [];
  const ok = rows.filter((r) => visibility !== 'password' || r.passwordHash).map((r) => r.id);
  if (ok.length) db.update(downloads).set({ visibility, updatedAt: new Date() }).where(inArray(downloads.id, ok)).run();
  return { changed: ok.length, skipped: rows.length - ok.length };
}

/** Dosyaları bir koleksiyonun sonuna ekler; null: koleksiyondan çıkarır. */
export function moveToCollection(ids: number[], collectionId: number | null) {
  if (collectionId && !collectionExists(collectionId)) throw new DownloadError(pt('Collection not found.'), 404);
  db.transaction((tx) => {
    let at = collectionId ? nextInCollection(collectionId) : 0;
    for (const id of ids) {
      const row = tx.select({ collectionId: downloads.collectionId }).from(downloads).where(eq(downloads.id, id)).get();
      if (row && row.collectionId !== collectionId) tx.update(downloads).set({ collectionId, collectionPosition: collectionId ? at++ : 0, updatedAt: new Date() }).where(eq(downloads.id, id)).run();
    }
  });
}
/** Toplu bitiş tarihi; boş değer tarihi kaldırır. */
export function setExpiry(ids: number[], value: unknown) {
  const expiresAt = parseDate(value);
  if (ids.length) db.update(downloads).set({ expiresAt, updatedAt: new Date() }).where(inArray(downloads.id, ids)).run();
}

export function reorderDownloads(ids: number[]) {
  const all = db.select({ id: downloads.id }).from(downloads).orderBy(asc(downloads.position), desc(downloads.id)).all().map((r) => r.id);
  const order = [...new Set([...ids.filter((id) => all.includes(id)), ...all])];
  db.transaction((tx) => order.forEach((id, position) => tx.update(downloads).set({ position }).where(eq(downloads.id, id)).run()));
}

export function reorderCollections(ids: number[]) {
  const all = db.select({ id: downloadCollections.id }).from(downloadCollections).orderBy(asc(downloadCollections.position), desc(downloadCollections.id)).all().map((r) => r.id);
  const order = [...new Set([...ids.filter((id) => all.includes(id)), ...all])];
  db.transaction((tx) => order.forEach((id, position) => tx.update(downloadCollections).set({ position }).where(eq(downloadCollections.id, id)).run()));
}

/** Gizli bağlantının adresini yeniler: eski adres çalışmaz olur. */
export function renewToken(kind: 'file' | 'collection', id: number) {
  if (kind === 'file') db.update(downloads).set({ token: newToken() }).where(eq(downloads.id, id)).run();
  else db.update(downloadCollections).set({ token: newToken() }).where(eq(downloadCollections.id, id)).run();
}

export function resetCount(id: number) {
  db.update(downloads).set({ downloadCount: 0 }).where(eq(downloads.id, id)).run();
}

// Sürümler

export function updateVersion(input: { id: unknown; label?: unknown; note?: unknown; hidden?: unknown }) {
  const v = db.select().from(downloadVersions).where(eq(downloadVersions.id, Number(input.id))).get();
  if (!v) throw new DownloadError(pt('Version not found.'), 404);
  db.update(downloadVersions)
    .set({ label: text(input.label, 40) || null, note: text(input.note, 2000) || null, ...(typeof input.hidden === 'boolean' && { hidden: input.hidden }) })
    .where(eq(downloadVersions.id, v.id))
    .run();
}

/** Bir sürümü güncel yapar (eski sürüme dönüş). */
export function setCurrentVersion(id: number) {
  const v = db.select().from(downloadVersions).where(eq(downloadVersions.id, id)).get();
  if (!v) throw new DownloadError(pt('Version not found.'), 404);
  db.update(downloadVersions).set({ hidden: false }).where(eq(downloadVersions.id, id)).run();
  db.update(downloads).set({ versionId: id, updatedAt: new Date() }).where(eq(downloads.id, v.downloadId)).run();
}

export async function deleteVersion(id: number) {
  const v = db.select().from(downloadVersions).where(eq(downloadVersions.id, id)).get();
  if (!v) throw new DownloadError(pt('Version not found.'), 404);
  const others = db.select().from(downloadVersions).where(and(eq(downloadVersions.downloadId, v.downloadId), ne(downloadVersions.id, id))).orderBy(desc(downloadVersions.id)).all();
  if (!others.length) throw new DownloadError(pt('This is the only version. Delete the file instead.'));
  db.transaction((tx) => {
    const file = tx.select().from(downloads).where(eq(downloads.id, v.downloadId)).get();
    if (file?.versionId === id) {
      tx.update(downloadVersions).set({ hidden: false }).where(eq(downloadVersions.id, others[0]!.id)).run();
      tx.update(downloads).set({ versionId: others[0]!.id }).where(eq(downloads.id, v.downloadId)).run();
    }
    tx.delete(downloadVersions).where(eq(downloadVersions.id, id)).run();
  });
  await removeFiles([v.fileKey]);
}

// Koleksiyonlar

export function saveCollection(input: { id?: unknown; title?: unknown; description?: unknown; i18n?: unknown; slug?: unknown; visibility?: unknown; password?: unknown; files?: unknown }) {
  const id = Number(input.id) || null;
  const existing = id ? db.select().from(downloadCollections).where(eq(downloadCollections.id, id)).get() : null;
  if (id && !existing) throw new DownloadError(pt('Collection not found.'), 404);
  const title = text(input.title, 160);
  if (!title) throw new DownloadError(pt('Give the collection a name.'));
  const visibility: Visibility = isVisibility(input.visibility) ? input.visibility : (existing?.visibility ?? 'unlisted');
  const passwordHash = nextPassword(input.password, existing?.passwordHash ?? null);
  if (visibility === 'password' && !passwordHash) throw new DownloadError(pt('Set a password for the protected collection.'));
  const values = {
    title,
    description: text(input.description, 2000) || null,
    // Çeviriler gönderilmediyse oldukları gibi kalır.
    i18n: input.i18n === undefined && existing ? existing.i18n : cleanI18n(input.i18n, { title: 160, description: 2000 }, existing?.i18n),
    slug: uniqueSlug(slugify(text(input.slug, 90)) || existing?.slug || slugify(title), { collection: existing?.id }),
    visibility,
    passwordHash,
    updatedAt: new Date(),
  };
  const saved = db.transaction((tx) => {
    const top = (tx.select({ n: min(downloadCollections.position) }).from(downloadCollections).get()?.n ?? 0) - 1;
    const collectionId = existing
      ? (tx.update(downloadCollections).set(values).where(eq(downloadCollections.id, existing.id)).run(), existing.id)
      : tx.insert(downloadCollections).values({ ...values, token: newToken(), position: top }).returning({ id: downloadCollections.id }).get().id;
    // Dosyalar: verilen liste koleksiyonun tamamıdır (listede olmayan çıkar) ve sırası koleksiyondaki sıradır.
    // Çöpteki dosyalar listede görünmez: geri alınınca yine koleksiyonlarında olsunlar diye onlara dokunulmaz.
    if (Array.isArray(input.files)) {
      const ids = [...new Set(input.files.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      tx.update(downloads).set({ collectionId: null, collectionPosition: 0 }).where(and(eq(downloads.collectionId, collectionId), isNull(downloads.deletedAt))).run();
      ids.forEach((id, collectionPosition) => tx.update(downloads).set({ collectionId, collectionPosition }).where(and(eq(downloads.id, id), isNull(downloads.deletedAt))).run());
    }
    return collectionId;
  });
  if (existing) moveAddress(existing.slug, values.slug, existing.visibility);
  else for (const l of locales()) dropRedirectsFrom(path(l, 'downloads', values.slug));
  return saved;
}

/** Koleksiyonu siler; dosyaları silinmez, koleksiyonsuz kalır. */
export function deleteCollection(id: number) {
  const row = db.select().from(downloadCollections).where(eq(downloadCollections.id, id)).get();
  if (row) {
    db.delete(downloadCollections).where(eq(downloadCollections.id, id)).run();
    forgetAddress(row.slug);
  }
  return row ?? null;
}

// --- Panel için durum ---

const iso = (d: Date | null) => d?.toISOString() ?? null;
export type Availability = 'open' | 'expired' | 'limit';
const availability = (r: { expiresAt: Date | null; maxDownloads: number | null; downloadCount: number }, now = Date.now()): Availability =>
  r.expiresAt && r.expiresAt.getTime() <= now ? 'expired' : r.maxDownloads !== null && r.downloadCount >= r.maxDownloads ? 'limit' : 'open';

/** Bitişine en çok bu kadar gün kalan ya da sınırının bu kadarını dolduran dosya panelde uyarı alır. */
export const SOON_DAYS = 7;
const NEAR_LIMIT = 0.8;
/** Yakında kendiliğinden kapanacak dosya: süresi bitmek ya da sınırı dolmak üzere. */
export function warningOf(r: Pick<DownloadRow, 'expiresAt' | 'maxDownloads' | 'downloadCount' | 'visibility'>, now = Date.now()): 'expiring' | 'near-limit' | null {
  if (r.visibility === 'closed' || availability(r, now) !== 'open') return null;
  if (r.expiresAt && r.expiresAt.getTime() - now <= SOON_DAYS * 86_400_000) return 'expiring';
  return r.maxDownloads !== null && r.downloadCount >= Math.max(1, Math.ceil(r.maxDownloads * NEAR_LIMIT)) ? 'near-limit' : null;
}
/** Panel uyarısı: yakında kapanacak dosyaların sayısı. */
export const closingSoon = () => (downloadsOn() ? db.select().from(downloads).where(and(isNull(downloads.deletedAt), or(isNotNull(downloads.expiresAt), isNotNull(downloads.maxDownloads)))).all().filter((r) => warningOf(r)).length : 0);

const inCollectionOrder = (a: DownloadRow, b: DownloadRow) => a.collectionPosition - b.collectionPosition || a.position - b.position || b.id - a.id;

const versionView = (v: VersionRow) => ({
  id: v.id, fileName: v.fileName, size: v.size, contentType: v.contentType, sha256: v.sha256, label: v.label ?? '', note: v.note ?? '', hidden: v.hidden, createdAt: v.createdAt.toISOString(),
});

/** Panelin gösterdiği her şey: dosyalar (sürümleri, bağlantıları ve son 30 günün sayılarıyla) ve koleksiyonlar. */
export function downloadState() {
  const every = db.select().from(downloads).orderBy(asc(downloads.position), desc(downloads.id)).all();
  const files = every.filter((f) => !f.deletedAt);
  const versions = db.select().from(downloadVersions).orderBy(desc(downloadVersions.id)).all();
  const since = daysAgo(29);
  const days = db.select().from(downloadDays).where(gte(downloadDays.day, since)).all();
  const axis = Array.from({ length: 30 }, (_, i) => daysAgo(29 - i));
  const collections = db.select().from(downloadCollections).orderBy(asc(downloadCollections.position), desc(downloadCollections.id)).all();
  const covers = new Map(imagesById(files.flatMap((f) => f.coverImageId ?? [])).map((i) => [i.id, imageUrl(i, 320)]));
  return {
    limit: UPLOAD_LIMIT,
    storage: versions.reduce((a, v) => a + v.size, 0),
    downloads: files.map((f) => {
      const own = versions.filter((v) => v.downloadId === f.id);
      const byDay = new Map(days.filter((d) => d.downloadId === f.id).map((d) => [d.day, d.n]));
      const series = axis.map((day) => byDay.get(day) ?? 0);
      return {
        id: f.id, title: f.title, description: f.description ?? '', license: f.license ?? '', requirements: f.requirements ?? '', coverImageId: f.coverImageId, cover: (f.coverImageId && covers.get(f.coverImageId)) || null, i18n: f.i18n, slug: f.slug, token: f.token, visibility: f.visibility, hasPassword: Boolean(f.passwordHash),
        expiresAt: iso(f.expiresAt), maxDownloads: f.maxDownloads, downloadCount: f.downloadCount, collectionId: f.collectionId,
        state: availability(f), warning: warningOf(f), createdAt: f.createdAt.toISOString(), updatedAt: f.updatedAt.toISOString(),
        current: own.find((v) => v.id === f.versionId) ? versionView(own.find((v) => v.id === f.versionId)!) : null,
        versions: own.map(versionView),
        series,
        last30: series.reduce((a, n) => a + n, 0),
      };
    }),
    collections: collections.map((c) => ({
      id: c.id, title: c.title, description: c.description ?? '', i18n: c.i18n, slug: c.slug, token: c.token, visibility: c.visibility, hasPassword: Boolean(c.passwordHash),
      files: files.filter((f) => f.collectionId === c.id).sort(inCollectionOrder).map((f) => f.id),
    })),
    trash: every.filter((f) => f.deletedAt).sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime()).map((f) => ({
      id: f.id, title: f.title, size: versions.filter((v) => v.downloadId === f.id).reduce((a, v) => a + v.size, 0), fileName: versions.find((v) => v.id === f.versionId)?.fileName ?? '',
      deletedAt: f.deletedAt!.toISOString(), daysLeft: Math.max(0, TRASH_DAYS - Math.floor((Date.now() - f.deletedAt!.getTime()) / 86_400_000)),
    })),
  };
}
export type VersionView = ReturnType<typeof versionView>;

// --- Ziyaretçi: adres, kapı, sayaç ---

export const downloadTitle = (r: Pick<DownloadRow, 'title' | 'i18n'>, locale: Locale) => localized(r, 'title', locale) || r.title;
/** Açıklama, Markdown olarak yazılmıştır; tek satır sonları da korunur (alan eskiden düz metindi). */
export const downloadDescription = (r: Pick<DownloadRow, 'description' | 'i18n'>, locale: Locale) => localized(r, 'description', locale).replace(/([^\n])\n(?!\n)/g, '$1  \n');
export const downloadFact = (r: Pick<DownloadRow, 'license' | 'requirements' | 'i18n'>, field: 'license' | 'requirements', locale: Locale) => localized(r, field, locale);

/** Dosya şu an indirilebilir mi: çöpte ya da kapalı değil, süresi dolmamış, sınırı dolmamış ve yüklenmiş bir sürümü var. */
export const fileOpen = (f: DownloadRow) => !f.deletedAt && f.visibility !== 'closed' && f.versionId !== null && availability(f) === 'open';

export type Address =
  | { kind: 'file'; file: DownloadRow; scope: string; key: string }
  | { kind: 'collection'; collection: CollectionRow; scope: string; key: string };

/** /downloads/<adres> hangi dosyayı ya da koleksiyonu gösterir. Açık ve şifreli olanların adresi okunur adlarıdır;
 *  gizli bağlantılı olanların adresi belirteçleridir.
 *  Yönetici, okunur adla her durumdaki dosyayı açabilir (sitede önizleme). */
export function resolveAddress(key: string, admin = false): Address | null {
  if (!key || key.length > 200 || !downloadsOn()) return null;
  const byName = (v: Visibility) => admin || v === 'public' || v === 'password';
  const file = db.select().from(downloads).where(and(isNull(downloads.deletedAt), or(eq(downloads.slug, key), eq(downloads.token, key)))).get();
  if (file && (file.slug === key ? byName(file.visibility) : file.visibility === 'unlisted')) return { kind: 'file', file, scope: `f${file.id}`, key };
  const collection = db.select().from(downloadCollections).where(or(eq(downloadCollections.slug, key), eq(downloadCollections.token, key))).get();
  return collection && (collection.slug === key ? byName(collection.visibility) : collection.visibility === 'unlisted') ? { kind: 'collection', collection, scope: `c${collection.id}`, key } : null;
}

/** Adresin istediği şifrenin özeti: şifreli dosyanın ya da koleksiyonun. */
function passwordOf(a: Address) {
  const target = a.kind === 'file' ? a.file : a.collection;
  return target.visibility === 'password' ? target.passwordHash : null;
}

const PASS_HOURS = 12;
const DAY = 86_400_000;
// Çerezin değeri şifrenin kendisi değil, kayıtlı özetten türetilir: şifre değişince eski çerezler geçersizleşir.
const passCookie = (a: Address) => ({ name: `dlp_${a.scope}`, value: hmac(`dl:p:${a.scope}:${passwordOf(a) ?? ''}`).slice(0, 40) });
const cookieOptions = (maxAge: number) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: !env.dev, maxAge });

export interface Gate {
  /** İndirilemez: süre doldu ya da sınır doldu. */
  blocked: 'expired' | 'limit' | null;
  /** Şifre isteniyor ve henüz verilmedi. */
  password: boolean;
}

/** Ziyaretçinin bu adreste önündeki engeller. Yönetici hiçbirine takılmaz. */
export function gateOf(a: Address, cookies: AstroCookies, admin = false): Gate {
  if (admin) return { blocked: null, password: false };
  const state = a.kind === 'file' ? availability(a.file) : 'open';
  const pass = passCookie(a);
  return { blocked: state === 'open' ? null : state, password: Boolean(passwordOf(a)) && !safeEqual(cookies.get(pass.name)?.value ?? '', pass.value) };
}
export const gateClear = (g: Gate) => !g.blocked && !g.password;

/** Şifre doğruysa çerez verir. */
export function unlockWithPassword(a: Address, password: string, cookies: AstroCookies) {
  if (!checkPassword(password.slice(0, 200), passwordOf(a))) return false;
  const c = passCookie(a);
  cookies.set(c.name, c.value, cookieOptions(PASS_HOURS * 3600));
  return true;
}

/** Adresten inebilecek dosyalar. Dosya adresinde: güncel sürüm ve gizlenmemiş eski sürümler. Koleksiyonda: içindeki
 *  indirilebilir dosyaların güncel sürümleri (koleksiyona erişim, kapalılar dışında bütün dosyalarını kapsar). */
export function addressFiles(a: Address, admin = false): { file: DownloadRow; current: VersionRow; older: VersionRow[] }[] {
  const files = a.kind === 'file'
    ? [a.file]
    : db.select().from(downloads).where(and(eq(downloads.collectionId, a.collection.id), isNull(downloads.deletedAt))).all().sort(inCollectionOrder).filter((f) => admin || fileOpen(f));
  const ids = files.map((f) => f.id);
  const versions = ids.length ? db.select().from(downloadVersions).where(inArray(downloadVersions.downloadId, ids)).orderBy(desc(downloadVersions.id)).all() : [];
  return files.flatMap((file) => {
    const current = versions.find((v) => v.id === file.versionId);
    if (!current) return [];
    return [{ file, current, older: a.kind === 'file' ? versions.filter((v) => v.downloadId === file.id && v.id !== current.id && (admin || !v.hidden)) : [] }];
  });
}

/** İndirmeyi sayar. Sınır tek sorguda denetlenir: aynı anda gelen istekler sınırı aşamaz. Sınır dolmuşsa false. */
export function countDownload(file: DownloadRow, versionId: number | null = file.versionId, source = 'direct') {
  return db.transaction((tx) => {
    const ok = tx.update(downloads).set({ downloadCount: sql`${downloads.downloadCount} + 1` })
      .where(and(eq(downloads.id, file.id), or(isNull(downloads.maxDownloads), lt(downloads.downloadCount, downloads.maxDownloads)))).returning({ id: downloads.id }).get();
    if (!ok) return false;
    const day = dayOf();
    tx.insert(downloadDays).values({ downloadId: file.id, day, n: 1 }).onConflictDoUpdate({ target: [downloadDays.downloadId, downloadDays.day], set: { n: sql`${downloadDays.n} + 1` } }).run();
    if (versionId) {
      const key = { downloadId: file.id, versionId, day, source: roomForSource({ downloadId: file.id, versionId, day, source }) };
      tx.insert(downloadSources).values({ ...key, n: 1 })
        .onConflictDoUpdate({ target: [downloadSources.downloadId, downloadSources.versionId, downloadSources.day, downloadSources.source], set: { n: sql`${downloadSources.n} + 1` } }).run();
    }
    return true;
  });
}

const KNOWN_SOURCES = ['direct', 'list', 'collection', 'zip', 'other'];
/** Adreste gelen kaynak uydurulabilir: günde ilk kez görülen kaynak sayısı sınırlıdır, fazlası "other" sayılır. */
const NEW_SOURCES_PER_DAY = 300;
let newSources = { day: '', n: 0 };
function roomForSource(k: { downloadId: number; versionId: number; day: string; source: string }) {
  if (KNOWN_SOURCES.includes(k.source)) return k.source;
  if (newSources.day !== k.day) newSources = { day: k.day, n: 0 };
  const seen = db.select({ n: downloadSources.n }).from(downloadSources).where(and(eq(downloadSources.downloadId, k.downloadId), eq(downloadSources.versionId, k.versionId), eq(downloadSources.day, k.day), eq(downloadSources.source, k.source))).get();
  return seen || newSources.n++ < NEW_SOURCES_PER_DAY ? k.source : 'other';
}

/** Ziyaretçinin dosya sayfasına geldiği yer; indirme bağlantısına eklenir (?k=). Sitenin kendi sayfasıysa adresi, başka
 *  bir siteyse yalnızca alan adı; dosya sayfasının kendisinden (şifre adımı) ya da adres yazılarak gelindiyse "direct". */
export function sourceFrom(referer: string | null, own: { host: string; key: string }) {
  if (!referer) return 'direct';
  let from: URL;
  try {
    from = new URL(referer);
  } catch {
    return 'direct';
  }
  // Ters vekilin arkasında isteğin adresi iç adres olabilir: sitenin kendi adresi de sayılır.
  if (from.host !== own.host && from.host !== new URL(env.siteUrl).host) return referrerHost(from.hostname) ?? 'direct';
  const page = pagePath(from.pathname);
  if (!page) return 'direct';
  const lists = locales().map((l) => path(l, 'downloads'));
  if (lists.includes(page)) return 'list';
  if (lists.some((l) => page === `${l}/${own.key}`)) return 'direct';
  return lists.some((l) => page.startsWith(`${l}/`)) ? 'collection' : page;
}
/** Bağlantıdan gelen kaynak: tanınan bir ad, sitenin bir sayfası ya da bir alan adı; değilse "direct". */
export const cleanSource = (raw: string | null) => (!raw ? 'direct' : KNOWN_SOURCES.includes(raw) ? raw : raw.startsWith('/') ? (pagePath(raw) ?? 'direct') : (referrerHost(raw) ?? 'direct'));

export interface Visitor { ip: string; userAgent: string | null; /** İndirmenin geldiği yer (bkz. sourceFrom). */ source?: string }

/** Ziyaretçinin indirmesini sayar; aynı ziyaretçi (aynı bağlantı ve tarayıcı) aynı sürümü bir gün içinde yeniden
 *  indirirse sayılmaz: iki kez tıklayan ya da indirme yöneticisiyle birkaç istek açan biri sınırı tek başına
 *  doldurmasın. Kimin indirdiği saklanmaz: adres yalnızca bellekte, hız sınırı gibi tutulur. Sınır dolmuşsa false. */
export function countVisit(file: DownloadRow, versionId: number, visitor: Visitor) {
  const browser = hmac(`dl:ua:${visitor.userAgent ?? ''}`).slice(0, 16);
  if (!limitIp(`dl-say:${versionId}:${browser}`, visitor.ip, 1, DAY)) return true;
  return countDownload(file, versionId, visitor.source);
}

// --- Herkese açık liste ---

const listingCache = new Map<string, { stamp: string; at: number; value: ReturnType<typeof readListing> }>();
function readListing() {
  if (!downloadsOn()) return { collections: [], files: [] };
  const now = Date.now();
  const all = db.select().from(downloads).where(isNull(downloads.deletedAt)).orderBy(asc(downloads.position), desc(downloads.id)).all();
  const versions = new Map(db.select().from(downloadVersions).all().map((v) => [v.id, v]));
  const open = all.filter((f) => f.versionId !== null && availability(f, now) === 'open');
  const collections = db.select().from(downloadCollections).where(eq(downloadCollections.visibility, 'public')).orderBy(asc(downloadCollections.position), desc(downloadCollections.id)).all()
    .map((collection) => ({ collection, files: open.filter((f) => f.collectionId === collection.id && f.visibility !== 'closed').sort(inCollectionOrder) }))
    .filter((c) => c.files.length > 0);
  const inPublic = new Set(collections.map((c) => c.collection.id));
  return {
    collections: collections.map((c) => {
      const current = c.files.flatMap((f) => versions.get(f.versionId!) ?? []);
      return { collection: c.collection, count: c.files.length, titles: c.files, downloads: c.files.reduce((a, f) => a + f.downloadCount, 0), size: current.reduce((a, v) => a + v.size, 0), updated: new Date(Math.max(...current.map((v) => v.createdAt.getTime()))) };
    }),
    files: open.filter((f) => f.visibility === 'public' && !(f.collectionId && inPublic.has(f.collectionId))).map((file) => ({ file, version: versions.get(file.versionId!)! })).filter((r) => r.version),
  };
}
/** Listelenen koleksiyonlar ve dosyalar: herkese açık olanlar. Açık bir koleksiyondaki dosya ayrıca listelenmez. */
export const publicListing = () => memo(listingCache, 'all', readListing, 60_000);
/** Menüde İndirilenler bağlantısı gösterilsin mi: liste sayfası açık ve içinde bir şey var. */
export function hasPublicDownloads() {
  if (!listingOn()) return false;
  const l = publicListing();
  return l.files.length + l.collections.length > 0;
}

// --- Önizleme ---

export type PreviewKind = 'image' | 'audio' | 'video' | 'pdf';
export interface Preview { kind: PreviewKind; type: string }
// Tarayıcının kendisinin açtığı türler. Tür, yüklemede bildirilene değil uzantıya göre bu listeden verilir: SVG ve
// HTML gibi betik taşıyabilen türler hiç önizlenmez.
const PREVIEW_TYPES: Record<string, Preview> = {
  png: { kind: 'image', type: 'image/png' },
  jpg: { kind: 'image', type: 'image/jpeg' },
  jpeg: { kind: 'image', type: 'image/jpeg' },
  gif: { kind: 'image', type: 'image/gif' },
  webp: { kind: 'image', type: 'image/webp' },
  avif: { kind: 'image', type: 'image/avif' },
  mp3: { kind: 'audio', type: 'audio/mpeg' },
  m4a: { kind: 'audio', type: 'audio/mp4' },
  aac: { kind: 'audio', type: 'audio/aac' },
  ogg: { kind: 'audio', type: 'audio/ogg' },
  oga: { kind: 'audio', type: 'audio/ogg' },
  wav: { kind: 'audio', type: 'audio/wav' },
  flac: { kind: 'audio', type: 'audio/flac' },
  mp4: { kind: 'video', type: 'video/mp4' },
  m4v: { kind: 'video', type: 'video/mp4' },
  webm: { kind: 'video', type: 'video/webm' },
  pdf: { kind: 'pdf', type: 'application/pdf' },
};
/** Resim önizlemesi bu boyuta kadar gösterilir; ses, video ve PDF parça parça okunduğu için sınırsızdır. */
const IMAGE_PREVIEW_MAX = 20 * 1024 * 1024;
/** Listede küçük resim olarak gösterilen resmin en büyük boyutu. */
const THUMB_MAX = 3 * 1024 * 1024;

/** Dosya sayfada önizlenebilir mi. İndirme sınırı olan dosya önizlenmez: önizleme sayılmaz, sınırı aşmanın yolu
 *  olmasın. */
export function previewOf(file: Pick<DownloadRow, 'maxDownloads'>, v: Pick<VersionRow, 'fileName' | 'size'>): Preview | null {
  if (file.maxDownloads !== null) return null;
  const preview = PREVIEW_TYPES[extensionOf(v.fileName)];
  if (!preview || (preview.kind === 'image' && v.size > IMAGE_PREVIEW_MAX)) return null;
  return preview;
}
/** Listede küçük resmi gösterilecek mi: önizlenebilen küçük bir resim. */
export const thumbOf = (file: Pick<DownloadRow, 'maxDownloads'>, v: Pick<VersionRow, 'fileName' | 'size'>) => previewOf(file, v)?.kind === 'image' && v.size <= THUMB_MAX;

// --- Dosyayı gönderme ---

/** Tarayıcıda sayfa ya da betik olarak açılabilecek türler düz veri olarak gönderilir. */
const safeType = (type: string) => (/^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|text\/javascript|application\/javascript)/.test(type) ? 'application/octet-stream' : type);
const disposition = (name: string, type: 'attachment' | 'inline' = 'attachment') => `${type}; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
const SEND_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'X-Robots-Tag': 'noindex',
};

/** İstenen bayt aralığı (yarım kalan indirmeyi sürdürme); yoksa null, geçersizse 'bad'. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'bad' | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? 'bad' : { start, end };
}

/** Sürümün dosyası depoda duruyor mu: sayılmadan önce bakılır, bulunamayan dosya sayacı ve sınırı tüketmez. */
export async function versionStored(v: Pick<VersionRow, 'fileKey' | 'size'>) {
  if ((await fileSize(v.fileKey)) === v.size) return true;
  console.warn('[downloads] missing file:', v.fileKey);
  return false;
}

/** Sürümün dosyası, akışla. Depoda yoksa null. `preview` verilirse dosya ek olarak değil, sayfada gösterilmek üzere
 *  (inline) ve önizleme türüyle gönderilir (bkz. previewOf). */
export async function sendVersion(v: VersionRow, request: Request, preview?: Preview): Promise<Response | null> {
  const range = parseRange(request.headers.get('range'), v.size);
  const headers = {
    ...SEND_HEADERS,
    'Content-Type': preview ? preview.type : safeType(v.contentType),
    'Content-Disposition': disposition(v.fileName, preview ? 'inline' : 'attachment'),
    'Accept-Ranges': 'bytes',
    ETag: `"${v.sha256.slice(0, 32)}"`,
    // Önizleme yalnızca bu sitenin sayfasında çerçeveye girer. PDF görüntüleyicileri sandbox altında açılmaz; PDF'te
    // betik izni yine yoktur (default-src 'none').
    ...(preview && { 'Cache-Control': 'private, max-age=600', 'Content-Security-Policy': `${preview.kind === 'pdf' ? '' : 'sandbox; '}default-src 'none'; frame-ancestors 'self'` }),
  };
  if (range === 'bad') return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${v.size}` } });
  if (request.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(v.size) } });
  const file = await openFile(v.fileKey, range ?? undefined);
  if (!file) return null;
  if (!range) return new Response(file.body as never, { headers: { ...headers, 'Content-Length': String(file.size) } });
  return new Response(file.body as never, { status: 206, headers: { ...headers, 'Content-Length': String(range.end - range.start + 1), 'Content-Range': `bytes ${range.start}-${range.end}/${file.size}` } });
}

// ZIP: dosyalar sıkıştırılmadan (stored) art arda yazılır. Boyut ve CRC yüklemede kaydedildiği için başlıklar dosyalar
// okunmadan yazılabilir; arşiv belleğe alınmadan akar ve toplam boyutu baştan bellidir.
const ZIP_LIMIT = 0xffffffff;
const dosTime = (d: Date) => ({ time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });

/** Arşivdeki adlar tekildir: aynı adlı ikinci dosya "ad (2).uzantı" olur. */
function zipNames(versions: VersionRow[]) {
  const seen = new Map<string, number>();
  return versions.map((v) => {
    const n = (seen.get(v.fileName.toLowerCase()) ?? 0) + 1;
    seen.set(v.fileName.toLowerCase(), n);
    return n === 1 ? v.fileName : v.fileName.replace(/(\.[^.]*)?$/, (ext) => ` (${n})${ext}`);
  });
}

/** Sürümlerin toplandığı ZIP; 4 GB'ı aşıyorsa (ya da dosya yoksa) null. */
export function zipOf(versions: VersionRow[], archiveName: string): Response | null {
  const names = zipNames(versions).map((n) => Buffer.from(n, 'utf8'));
  const total = versions.reduce((a, v, i) => a + 30 + names[i]!.length + v.size + 46 + names[i]!.length, 22);
  if (!versions.length || total > ZIP_LIMIT || versions.length > 0xffff) return null;
  async function* parts(): AsyncGenerator<Uint8Array> {
    const central: Buffer[] = [];
    let offset = 0;
    for (const [i, v] of versions.entries()) {
      const name = names[i]!;
      const { time, date } = dosTime(v.createdAt);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // UTF-8 ad
      local.writeUInt16LE(0, 8); // sıkıştırma yok
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(v.crc32, 14);
      local.writeUInt32LE(v.size, 18);
      local.writeUInt32LE(v.size, 22);
      local.writeUInt16LE(name.length, 26);
      yield local;
      yield name;
      const file = await openFile(v.fileKey);
      if (!file || file.size !== v.size) throw new Error(`[downloads] missing file: ${v.fileKey}`);
      const reader = file.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
      }
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(0, 10);
      c.writeUInt16LE(time, 12);
      c.writeUInt16LE(date, 14);
      c.writeUInt32LE(v.crc32, 16);
      c.writeUInt32LE(v.size, 20);
      c.writeUInt32LE(v.size, 24);
      c.writeUInt16LE(name.length, 28);
      c.writeUInt32LE(offset, 42);
      central.push(c, name);
      offset += 30 + name.length + v.size;
    }
    const dir = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(versions.length, 8);
    end.writeUInt16LE(versions.length, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(offset, 16);
    yield dir;
    yield end;
  }
  const source = parts();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await source.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await source.return(undefined);
    },
  });
  return new Response(body as never, { headers: { ...SEND_HEADERS, 'Content-Type': 'application/zip', 'Content-Disposition': disposition(`${cleanFileName(archiveName)}.zip`), 'Content-Length': String(total) } });
}
