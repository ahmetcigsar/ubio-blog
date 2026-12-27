// Sitenin dosya deposu: R2 (MEDIA bağlaması). Bucket herkese açık değildir; dosyalar `/media/...` üzerinden sunulur.
import { site } from './context';

const bucket = () => site().env.MEDIA;
/** Adres yolu gibi davranan anahtarlar reddedilir (disk deposuyla aynı kural). */
const valid = (key: string) => key !== '' && !key.startsWith('/') && !key.split('/').some((p) => p === '..' || p === '.');

export const filesLocation = () => 'Cloudflare R2';

/** R2'de disk yoktur: yer sınırı bilinmez. */
export const diskSpace = async (): Promise<{ free: number; total: number } | null> => null;

/** Siteyle derlenen bir dosyanın içeriği (ASSETS); adresi `?url` ile alınmıştır. */
export async function readBundled(url: string): Promise<Uint8Array> {
  const res = await site().env.ASSETS.fetch(new URL(url, 'https://assets.local').href);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function putFile(key: string, body: Uint8Array, contentType: string) {
  if (!valid(key)) return false;
  await bucket().put(key, body, { httpMetadata: { contentType } });
  return true;
}

export async function readStoredFile(key: string): Promise<Uint8Array | null> {
  const object = valid(key) ? await bucket().get(key) : null;
  return object ? new Uint8Array(await object.arrayBuffer()) : null;
}

/** Dosyanın bayt cinsinden büyüklüğü; yoksa null. */
export async function fileSize(key: string): Promise<number | null> {
  const object = valid(key) ? await bucket().head(key) : null;
  return object ? object.size : null;
}

export async function removeFile(key: string) {
  if (valid(key)) await bucket().delete(key);
}

export async function moveFile(key: string, to: string) {
  const object = valid(key) && valid(to) ? await bucket().get(key) : null;
  if (!object) return;
  await bucket().put(to, object.body, { httpMetadata: object.httpMetadata });
  await bucket().delete(key);
}

export async function purgeFiles(prefix: string, before: number) {
  let gone = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket().list({ prefix, cursor });
    const old = page.objects.filter((o) => o.uploaded.getTime() < before).map((o) => o.key);
    if (old.length) await bucket().delete(old);
    gone += old.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return gone;
}

// --- Akışla okuma ve yazma (büyük dosyalar: İndirmeler) ---

/** R2 akışın uzunluğunu baştan bilmek ister: gövde, bildirilen boyutta sabit uzunluklu bir akıştan geçirilir
 *  (boyut tutmazsa yazma hata verir). */
export async function putFileStream(key: string, body: ReadableStream<Uint8Array>, size: number, contentType: string) {
  if (!valid(key)) return false;
  const fixed = new FixedLengthStream(size);
  const piped = (body as unknown as { pipeTo(w: unknown): Promise<void> }).pipeTo(fixed.writable);
  await Promise.all([bucket().put(key, fixed.readable, { httpMetadata: { contentType } }), piped]);
  return true;
}

export async function openFile(key: string, range?: { start: number; end: number }): Promise<{ size: number; body: ReadableStream<Uint8Array> } | null> {
  if (!valid(key)) return null;
  const object = await bucket().get(key, range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined);
  return object ? { size: object.size, body: object.body as unknown as ReadableStream<Uint8Array> } : null;
}
