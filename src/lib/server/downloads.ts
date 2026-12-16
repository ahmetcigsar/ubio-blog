// İndirmeler modülü: dosya yükleme, sürümler, erişim durumları (açık, gizli bağlantı, şifreli, kapalı), ek paylaşım
// bağlantıları, koleksiyonlar, e-posta kilidi ve indirme sayaçları.
//
// Dosyalar sitenin kendi deposunda durur (sunucuda disk, Cloudflare'de R2; S3 deposu seçilmiş olsa da): o depo herkese
// açık değildir. Anahtarları tahmin edilemez, hiçbir sayfada geçmez ve /media adresinden sunulmaz; dosya yalnızca
// /api/download ucundan, erişim her istekte denetlenerek ve akışla (belleğe alınmadan) verilir.
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, min, ne, or, sql, sum } from 'drizzle-orm';
import { openFile, putFileStream, removeFile } from '@platform/files';
import { UPLOAD_LIMIT } from '@platform/runtime';
import { db, memo, schema } from '../../db';
import { isVisibility, type Visibility } from '../downloads';
import { slugify } from '../format';
import { cleanI18n, localized, type Locale } from '../i18n';
import { pt } from '../pt';
import { env } from './env';
import { UserError } from './http';
import { moduleFlag, moduleOn } from './modules';
import { hmac, safeEqual } from './security';
import { dayOf, daysAgo } from './traffic';

const { downloads, downloadVersions, downloadLinks, downloadCollections, downloadDays, downloadLeads } = schema;

export type DownloadRow = typeof downloads.$inferSelect;
export type VersionRow = typeof downloadVersions.$inferSelect;
export type LinkRow = typeof downloadLinks.$inferSelect;
export type CollectionRow = typeof downloadCollections.$inferSelect;

export class DownloadError extends UserError {}

export const downloadsOn = () => moduleOn('downloads');
/** Herkese açık dosyaların listelendiği sayfa (/downloads) yayında mı. */
export const listingOn = () => moduleFlag('downloads', 'listing');
export const uploadLimit = () => UPLOAD_LIMIT;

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

export interface StoredUpload { fileKey: string; fileName: string; size: number; contentType: string; sha256: string; crc32: number }

/** İstek gövdesini depoya akıtır; yol üstünde boyutu sayar, SHA-256 ve CRC-32 özetlerini çıkarır. */
export async function storeUpload(input: { body: ReadableStream<Uint8Array> | null; size: number; name: string; type: string }): Promise<StoredUpload> {
  const declared = input.size;
  if (!input.body || !Number.isInteger(declared) || declared <= 0) throw new DownloadError(pt('The file is empty.'));
  if (declared > UPLOAD_LIMIT) throw new DownloadError(pt('The file is larger than the upload limit.'), 413);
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

/** Yeni dosya: adı dosya adından gelir ve kapalı başlar (erişim panelden açılır). */
export function createDownload(upload: StoredUpload) {
  const title = upload.fileName.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 160) || upload.fileName;
  return db.transaction((tx) => {
    const top = (tx.select({ n: min(downloads.position) }).from(downloads).get()?.n ?? 0) - 1;
    const row = tx.insert(downloads).values({ title, slug: uniqueSlug(slugify(title), {}), token: newToken(), position: top }).returning().get();
    const version = tx.insert(downloadVersions).values({ downloadId: row.id, ...upload }).returning().get();
    tx.update(downloads).set({ versionId: version.id }).where(eq(downloads.id, row.id)).run();
    return row.id;
  });
}

/** Dosyanın yeni sürümü: bağlantılar aynı kalır, artık bu sürüm iner. `keepPrevious` kapalıysa önceki sürüm gizlenir. */
export function addVersion(downloadId: number, upload: StoredUpload, opts: { label?: string; note?: string; keepPrevious?: boolean } = {}) {
  const row = db.select().from(downloads).where(eq(downloads.id, downloadId)).get();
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
  title?: unknown; description?: unknown; i18n?: unknown; slug?: unknown; visibility?: unknown; password?: unknown;
  requireEmail?: unknown; expiresAt?: unknown; maxDownloads?: unknown; collectionId?: unknown;
}

export function saveDownload(input: DownloadInput) {
  const existing = db.select().from(downloads).where(eq(downloads.id, Number(input.id))).get();
  if (!existing) throw new DownloadError(pt('File not found.'), 404);
  const title = text(input.title, 160);
  if (!title) throw new DownloadError(pt('Give the file a name.'));
  const visibility: Visibility = isVisibility(input.visibility) ? input.visibility : existing.visibility;
  const passwordHash = nextPassword(input.password, existing.passwordHash);
  if (visibility === 'password' && !passwordHash) throw new DownloadError(pt('Set a password for the protected file.'));
  const collectionId = input.collectionId ? Number(input.collectionId) : null;
  if (collectionId && !db.select({ id: downloadCollections.id }).from(downloadCollections).where(eq(downloadCollections.id, collectionId)).get()) throw new DownloadError(pt('Collection not found.'));
  db.update(downloads)
    .set({
      title,
      description: text(input.description, 2000) || null,
      i18n: cleanI18n(input.i18n, { title: 160, description: 2000 }, existing.i18n),
      slug: uniqueSlug(slugify(text(input.slug, 90)) || existing.slug, { file: existing.id }),
      visibility,
      passwordHash,
      requireEmail: input.requireEmail === true,
      expiresAt: parseDate(input.expiresAt),
      maxDownloads: parseLimit(input.maxDownloads),
      collectionId,
      updatedAt: new Date(),
    })
    .where(eq(downloads.id, existing.id))
    .run();
  return existing.id;
}

async function removeFiles(keys: string[]) {
  await Promise.all(keys.map((k) => removeFile(k).catch((err) => console.warn('[downloads] file could not be deleted:', k, (err as Error).message))));
}

export async function deleteDownloads(ids: number[]) {
  const rows = ids.length ? db.select().from(downloads).where(inArray(downloads.id, ids)).all() : [];
  if (!rows.length) return [];
  const keys = db.select({ key: downloadVersions.fileKey }).from(downloadVersions).where(inArray(downloadVersions.downloadId, rows.map((r) => r.id))).all().map((r) => r.key);
  db.delete(downloads).where(inArray(downloads.id, rows.map((r) => r.id))).run();
  await removeFiles(keys);
  return rows;
}

/** Toplu durum değişikliği. Şifresi olmayan dosya şifreli yapılamaz: atlanır ve sayısı döner. */
export function setVisibility(ids: number[], visibility: Visibility) {
  const rows = ids.length ? db.select().from(downloads).where(inArray(downloads.id, ids)).all() : [];
  const ok = rows.filter((r) => visibility !== 'password' || r.passwordHash).map((r) => r.id);
  if (ok.length) db.update(downloads).set({ visibility, updatedAt: new Date() }).where(inArray(downloads.id, ok)).run();
  return { changed: ok.length, skipped: rows.length - ok.length };
}

export function reorderDownloads(ids: number[]) {
  const all = db.select({ id: downloads.id }).from(downloads).orderBy(asc(downloads.position), desc(downloads.id)).all().map((r) => r.id);
  const order = [...new Set([...ids.filter((id) => all.includes(id)), ...all])];
  db.transaction((tx) => order.forEach((id, position) => tx.update(downloads).set({ position }).where(eq(downloads.id, id)).run()));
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

// Ek paylaşım bağlantıları

export function saveLink(input: { id?: unknown; downloadId?: unknown; collectionId?: unknown; label?: unknown; password?: unknown; clearPassword?: unknown; expiresAt?: unknown; maxDownloads?: unknown }) {
  const id = Number(input.id) || null;
  const existing = id ? db.select().from(downloadLinks).where(eq(downloadLinks.id, id)).get() : null;
  if (id && !existing) throw new DownloadError(pt('Link not found.'), 404);
  const values = {
    label: text(input.label, 80) || null,
    passwordHash: nextPassword(input.password, existing?.passwordHash ?? null, input.clearPassword === true),
    expiresAt: parseDate(input.expiresAt),
    maxDownloads: parseLimit(input.maxDownloads),
  };
  if (existing) return void db.update(downloadLinks).set(values).where(eq(downloadLinks.id, existing.id)).run();
  const downloadId = Number(input.downloadId) || null;
  const collectionId = Number(input.collectionId) || null;
  const target = downloadId
    ? db.select({ id: downloads.id }).from(downloads).where(eq(downloads.id, downloadId)).get()
    : collectionId
      ? db.select({ id: downloadCollections.id }).from(downloadCollections).where(eq(downloadCollections.id, collectionId)).get()
      : null;
  if (!target) throw new DownloadError(pt('File not found.'), 404);
  db.insert(downloadLinks).values({ ...values, token: newToken(), downloadId: downloadId ?? null, collectionId: downloadId ? null : collectionId }).run();
}

export function deleteLink(id: number) {
  db.delete(downloadLinks).where(eq(downloadLinks.id, id)).run();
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
    i18n: cleanI18n(input.i18n, { title: 160, description: 2000 }, existing?.i18n),
    slug: uniqueSlug(slugify(text(input.slug, 90)) || existing?.slug || slugify(title), { collection: existing?.id }),
    visibility,
    passwordHash,
    updatedAt: new Date(),
  };
  return db.transaction((tx) => {
    const top = (tx.select({ n: min(downloadCollections.position) }).from(downloadCollections).get()?.n ?? 0) - 1;
    const collectionId = existing
      ? (tx.update(downloadCollections).set(values).where(eq(downloadCollections.id, existing.id)).run(), existing.id)
      : tx.insert(downloadCollections).values({ ...values, token: newToken(), position: top }).returning({ id: downloadCollections.id }).get().id;
    // Dosyalar: verilen liste koleksiyonun tamamıdır (listede olmayan çıkar).
    if (Array.isArray(input.files)) {
      const ids = input.files.map(Number).filter((n) => Number.isInteger(n) && n > 0);
      tx.update(downloads).set({ collectionId: null }).where(eq(downloads.collectionId, collectionId)).run();
      if (ids.length) tx.update(downloads).set({ collectionId }).where(inArray(downloads.id, ids)).run();
    }
    return collectionId;
  });
}

/** Koleksiyonu siler; dosyaları silinmez, koleksiyonsuz kalır. */
export function deleteCollection(id: number) {
  const row = db.select().from(downloadCollections).where(eq(downloadCollections.id, id)).get();
  if (row) db.delete(downloadCollections).where(eq(downloadCollections.id, id)).run();
  return row ?? null;
}

// E-posta kilidi

export const leadsOf = (downloadId: number) => db.select().from(downloadLeads).where(eq(downloadLeads.downloadId, downloadId)).orderBy(desc(downloadLeads.createdAt)).all();
export function clearLeads(downloadId: number) {
  db.delete(downloadLeads).where(eq(downloadLeads.downloadId, downloadId)).run();
}

// --- Panel için durum ---

const iso = (d: Date | null) => d?.toISOString() ?? null;
export type Availability = 'open' | 'expired' | 'limit';
const availability = (r: { expiresAt: Date | null; maxDownloads: number | null; downloadCount: number }, now = Date.now()): Availability =>
  r.expiresAt && r.expiresAt.getTime() <= now ? 'expired' : r.maxDownloads !== null && r.downloadCount >= r.maxDownloads ? 'limit' : 'open';

const linkView = (l: LinkRow) => ({
  id: l.id, token: l.token, downloadId: l.downloadId, collectionId: l.collectionId, label: l.label ?? '', hasPassword: Boolean(l.passwordHash),
  expiresAt: iso(l.expiresAt), maxDownloads: l.maxDownloads, downloadCount: l.downloadCount, state: availability(l), createdAt: l.createdAt.toISOString(),
});
const versionView = (v: VersionRow) => ({
  id: v.id, fileName: v.fileName, size: v.size, contentType: v.contentType, sha256: v.sha256, label: v.label ?? '', note: v.note ?? '', hidden: v.hidden, createdAt: v.createdAt.toISOString(),
});

/** Panelin gösterdiği her şey: dosyalar (sürümleri, bağlantıları ve son 30 günün sayılarıyla) ve koleksiyonlar. */
export function downloadState() {
  const files = db.select().from(downloads).orderBy(asc(downloads.position), desc(downloads.id)).all();
  const versions = db.select().from(downloadVersions).orderBy(desc(downloadVersions.id)).all();
  const links = db.select().from(downloadLinks).orderBy(desc(downloadLinks.id)).all();
  const since = daysAgo(29);
  const days = db.select().from(downloadDays).where(gte(downloadDays.day, since)).all();
  const leads = new Map(db.select({ id: downloadLeads.downloadId, n: count() }).from(downloadLeads).groupBy(downloadLeads.downloadId).all().map((r) => [r.id, r.n]));
  const axis = Array.from({ length: 30 }, (_, i) => daysAgo(29 - i));
  const collections = db.select().from(downloadCollections).orderBy(asc(downloadCollections.position), desc(downloadCollections.id)).all();
  return {
    limit: UPLOAD_LIMIT,
    storage: versions.reduce((a, v) => a + v.size, 0),
    downloads: files.map((f) => {
      const own = versions.filter((v) => v.downloadId === f.id);
      const byDay = new Map(days.filter((d) => d.downloadId === f.id).map((d) => [d.day, d.n]));
      const series = axis.map((day) => byDay.get(day) ?? 0);
      return {
        id: f.id, title: f.title, description: f.description ?? '', i18n: f.i18n, slug: f.slug, token: f.token, visibility: f.visibility, hasPassword: Boolean(f.passwordHash),
        requireEmail: f.requireEmail, expiresAt: iso(f.expiresAt), maxDownloads: f.maxDownloads, downloadCount: f.downloadCount, collectionId: f.collectionId,
        state: availability(f), updatedAt: f.updatedAt.toISOString(),
        current: own.find((v) => v.id === f.versionId) ? versionView(own.find((v) => v.id === f.versionId)!) : null,
        versions: own.map(versionView),
        links: links.filter((l) => l.downloadId === f.id).map(linkView),
        leads: leads.get(f.id) ?? 0,
        series,
        last30: series.reduce((a, n) => a + n, 0),
      };
    }),
    collections: collections.map((c) => ({
      id: c.id, title: c.title, description: c.description ?? '', i18n: c.i18n, slug: c.slug, token: c.token, visibility: c.visibility, hasPassword: Boolean(c.passwordHash),
      files: files.filter((f) => f.collectionId === c.id).map((f) => f.id),
      links: links.filter((l) => l.collectionId === c.id).map(linkView),
    })),
  };
}
export type DownloadState = ReturnType<typeof downloadState>;
export type DownloadView = DownloadState['downloads'][number];
export type CollectionView = DownloadState['collections'][number];
export type LinkView = ReturnType<typeof linkView>;
export type VersionView = ReturnType<typeof versionView>;

/** Özet ve İstatistikler için: son `days` günün toplam indirmesi. */
export const downloadsTotal = (days = 30) => Number(db.select({ n: sum(downloadDays.n) }).from(downloadDays).where(gte(downloadDays.day, daysAgo(days - 1))).get()?.n ?? 0);

// --- Ziyaretçi: adres, kapı, sayaç ---

export const downloadTitle = (r: Pick<DownloadRow, 'title' | 'i18n'>, locale: Locale) => localized(r, 'title', locale) || r.title;
export const downloadDescription = (r: Pick<DownloadRow, 'description' | 'i18n'>, locale: Locale) => localized(r, 'description', locale);

/** Dosya şu an indirilebilir mi: kapalı değil, süresi dolmamış, sınırı dolmamış ve yüklenmiş bir sürümü var. */
export const fileOpen = (f: DownloadRow) => f.visibility !== 'closed' && f.versionId !== null && availability(f) === 'open';

export type Address =
  | { kind: 'file'; file: DownloadRow; link: LinkRow | null; scope: string; key: string }
  | { kind: 'collection'; collection: CollectionRow; link: LinkRow | null; scope: string; key: string };

/** /downloads/<adres> hangi dosyayı ya da koleksiyonu gösterir. Açık ve şifreli olanların adresi okunur adlarıdır;
 *  gizli bağlantılı olanların adresi belirteçleridir; ek paylaşım bağlantılarınınki kendi belirteçleridir.
 *  Yönetici, okunur adla her durumdaki dosyayı açabilir (sitede önizleme). */
export function resolveAddress(key: string, admin = false): Address | null {
  if (!key || key.length > 200 || !downloadsOn()) return null;
  const byName = (v: Visibility) => admin || v === 'public' || v === 'password';
  const file = db.select().from(downloads).where(or(eq(downloads.slug, key), eq(downloads.token, key))).get();
  if (file && (file.slug === key ? byName(file.visibility) : file.visibility === 'unlisted')) return { kind: 'file', file, link: null, scope: `f${file.id}`, key };
  const collection = db.select().from(downloadCollections).where(or(eq(downloadCollections.slug, key), eq(downloadCollections.token, key))).get();
  if (collection && (collection.slug === key ? byName(collection.visibility) : collection.visibility === 'unlisted')) return { kind: 'collection', collection, link: null, scope: `c${collection.id}`, key };
  const link = db.select().from(downloadLinks).where(eq(downloadLinks.token, key)).get();
  if (!link) return null;
  // Kapalı dosya ya da koleksiyon hiçbir bağlantıyla açılmaz.
  if (link.downloadId) {
    const target = db.select().from(downloads).where(eq(downloads.id, link.downloadId)).get();
    return target && (admin || target.visibility !== 'closed') ? { kind: 'file', file: target, link, scope: `l${link.id}`, key } : null;
  }
  const target = link.collectionId ? db.select().from(downloadCollections).where(eq(downloadCollections.id, link.collectionId)).get() : null;
  return target && (admin || target.visibility !== 'closed') ? { kind: 'collection', collection: target, link, scope: `l${link.id}`, key } : null;
}

/** Adresin istediği şifrenin özeti: bağlantıdaysa bağlantının, değilse şifreli dosyanın ya da koleksiyonun. */
function passwordOf(a: Address) {
  if (a.link) return a.link.passwordHash;
  const target = a.kind === 'file' ? a.file : a.collection;
  return target.visibility === 'password' ? target.passwordHash : null;
}

const PASS_HOURS = 12;
const EMAIL_DAYS = 30;
// Çerezin değeri şifrenin kendisi değil, kayıtlı özetten türetilir: şifre değişince eski çerezler geçersizleşir.
const passCookie = (a: Address) => ({ name: `dlp_${a.scope}`, value: hmac(`dl:p:${a.scope}:${passwordOf(a) ?? ''}`).slice(0, 40) });
const emailCookie = (fileId: number) => ({ name: `dle_f${fileId}`, value: hmac(`dl:e:${fileId}`).slice(0, 40) });
const cookieOptions = (maxAge: number) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: !env.dev, maxAge });

export interface Gate {
  /** İndirilemez: süre doldu ya da sınır doldu. */
  blocked: 'expired' | 'limit' | null;
  /** Şifre isteniyor ve henüz verilmedi. */
  password: boolean;
  /** E-posta isteniyor ve henüz verilmedi. */
  email: boolean;
}

/** Ziyaretçinin bu adreste önündeki engeller. Yönetici hiçbirine takılmaz. */
export function gateOf(a: Address, cookies: AstroCookies, admin = false): Gate {
  if (admin) return { blocked: null, password: false, email: false };
  const states = [a.link ? availability(a.link) : 'open', a.kind === 'file' ? availability(a.file) : 'open'] as Availability[];
  const blocked = states.find((s) => s !== 'open') as 'expired' | 'limit' | undefined;
  const pass = passCookie(a);
  const needsPassword = Boolean(passwordOf(a)) && !safeEqual(cookies.get(pass.name)?.value ?? '', pass.value);
  const mail = a.kind === 'file' && a.file.requireEmail ? emailCookie(a.file.id) : null;
  return { blocked: blocked ?? null, password: needsPassword, email: Boolean(mail) && !safeEqual(cookies.get(mail!.name)?.value ?? '', mail!.value) };
}
export const gateClear = (g: Gate) => !g.blocked && !g.password && !g.email;

/** Şifre doğruysa çerez verir. */
export function unlockWithPassword(a: Address, password: string, cookies: AstroCookies) {
  if (!checkPassword(password.slice(0, 200), passwordOf(a))) return false;
  const c = passCookie(a);
  cookies.set(c.name, c.value, cookieOptions(PASS_HOURS * 3600));
  return true;
}

export const validEmail = (v: string) => v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/** E-posta adresini dosyayla birlikte kaydeder ve kilidi açar. */
export function unlockWithEmail(fileId: number, email: string, cookies: AstroCookies) {
  const clean = email.trim().toLowerCase();
  if (!validEmail(clean)) return false;
  db.insert(downloadLeads).values({ downloadId: fileId, email: clean }).onConflictDoNothing().run();
  const c = emailCookie(fileId);
  cookies.set(c.name, c.value, cookieOptions(EMAIL_DAYS * 86_400));
  return true;
}

/** Adresten inebilecek dosyalar. Dosya adresinde: güncel sürüm ve gizlenmemiş eski sürümler. Koleksiyonda: içindeki
 *  indirilebilir dosyaların güncel sürümleri (koleksiyona erişim, kapalılar dışında bütün dosyalarını kapsar). */
export function addressFiles(a: Address, admin = false): { file: DownloadRow; current: VersionRow; older: VersionRow[] }[] {
  const files = a.kind === 'file'
    ? [a.file]
    : db.select().from(downloads).where(eq(downloads.collectionId, a.collection.id)).orderBy(asc(downloads.position), desc(downloads.id)).all().filter((f) => admin || fileOpen(f));
  const ids = files.map((f) => f.id);
  const versions = ids.length ? db.select().from(downloadVersions).where(inArray(downloadVersions.downloadId, ids)).orderBy(desc(downloadVersions.id)).all() : [];
  return files.flatMap((file) => {
    const current = versions.find((v) => v.id === file.versionId);
    if (!current) return [];
    return [{ file, current, older: a.kind === 'file' ? versions.filter((v) => v.downloadId === file.id && v.id !== current.id && (admin || !v.hidden)) : [] }];
  });
}

/** İndirmeyi sayar. Sınırlar tek sorguda denetlenir: aynı anda gelen istekler sınırı aşamaz. Sınır dolmuşsa false. */
export function countDownload(file: DownloadRow, link: LinkRow | null) {
  return db.transaction((tx) => {
    const ok = tx.update(downloads).set({ downloadCount: sql`${downloads.downloadCount} + 1` })
      .where(and(eq(downloads.id, file.id), or(isNull(downloads.maxDownloads), lt(downloads.downloadCount, downloads.maxDownloads)))).returning({ id: downloads.id }).get();
    if (!ok) return false;
    if (link) {
      const linkOk = tx.update(downloadLinks).set({ downloadCount: sql`${downloadLinks.downloadCount} + 1` })
        .where(and(eq(downloadLinks.id, link.id), or(isNull(downloadLinks.maxDownloads), lt(downloadLinks.downloadCount, downloadLinks.maxDownloads)))).returning({ id: downloadLinks.id }).get();
      if (!linkOk) {
        // Bağlantının sınırı dolmuş: dosyanın az önce artan sayacı geri alınır.
        tx.update(downloads).set({ downloadCount: sql`${downloads.downloadCount} - 1` }).where(eq(downloads.id, file.id)).run();
        return false;
      }
    }
    tx.insert(downloadDays).values({ downloadId: file.id, day: dayOf(), n: 1 }).onConflictDoUpdate({ target: [downloadDays.downloadId, downloadDays.day], set: { n: sql`${downloadDays.n} + 1` } }).run();
    return true;
  });
}

// --- Herkese açık liste ---

const listingCache = new Map<string, { stamp: string; at: number; value: ReturnType<typeof readListing> }>();
function readListing() {
  if (!downloadsOn()) return { collections: [], files: [] };
  const now = Date.now();
  const all = db.select().from(downloads).orderBy(asc(downloads.position), desc(downloads.id)).all();
  const versions = new Map(db.select().from(downloadVersions).all().map((v) => [v.id, v]));
  const open = all.filter((f) => f.versionId !== null && availability(f, now) === 'open');
  const collections = db.select().from(downloadCollections).where(eq(downloadCollections.visibility, 'public')).orderBy(asc(downloadCollections.position), desc(downloadCollections.id)).all()
    .map((collection) => ({ collection, files: open.filter((f) => f.collectionId === collection.id && f.visibility !== 'closed') }))
    .filter((c) => c.files.length > 0);
  const inPublic = new Set(collections.map((c) => c.collection.id));
  return {
    collections: collections.map((c) => ({ collection: c.collection, count: c.files.length, size: c.files.reduce((a, f) => a + (versions.get(f.versionId!)?.size ?? 0), 0) })),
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

// --- Dosyayı gönderme ---

/** Tarayıcıda sayfa ya da betik olarak açılabilecek türler düz veri olarak gönderilir. */
const safeType = (type: string) => (/^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|text\/javascript|application\/javascript)/.test(type) ? 'application/octet-stream' : type);
const disposition = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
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

/** Sürümün dosyası, akışla. Depoda yoksa null. */
export async function sendVersion(v: VersionRow, request: Request): Promise<Response | null> {
  const range = parseRange(request.headers.get('range'), v.size);
  const headers = { ...SEND_HEADERS, 'Content-Type': safeType(v.contentType), 'Content-Disposition': disposition(v.fileName), 'Accept-Ranges': 'bytes', ETag: `"${v.sha256.slice(0, 32)}"` };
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
