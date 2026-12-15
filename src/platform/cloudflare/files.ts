// Sitenin dosya deposu: R2 (MEDIA bağlaması). Bucket herkese açık değildir; dosyalar `/media/...` üzerinden sunulur.
import { site } from './context';

const bucket = () => site().env.MEDIA;
/** Adres yolu gibi davranan anahtarlar reddedilir (disk deposuyla aynı kural). */
const valid = (key: string) => key !== '' && !key.startsWith('/') && !key.split('/').some((p) => p === '..' || p === '.');

export const filesLocation = () => 'Cloudflare R2';

export async function putFile(key: string, body: Uint8Array, contentType: string) {
  if (!valid(key)) return false;
  await bucket().put(key, body, { httpMetadata: { contentType } });
  return true;
}

export async function readStoredFile(key: string): Promise<Uint8Array | null> {
  const object = valid(key) ? await bucket().get(key) : null;
  return object ? new Uint8Array(await object.arrayBuffer()) : null;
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
