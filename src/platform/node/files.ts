// Yerel dosya deposu: sunucunun diski. Adreste anahtarlar `/media/<anahtar>` olarak görünür (bkz. lib/server/storage).
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, writeFile, rm, rename, readFile, readdir, stat, statfs, utimes } from 'node:fs/promises';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env } from '../../lib/server/env';

/** Yerel dosyaların klasörü: MEDIA_DIR, yoksa veritabanının yanındaki `media`. Bu özellikten önce geliştirmede
 *  kullanılan `data/dev-media` klasörü duruyorsa o kullanılmaya devam eder. */
function mediaDir() {
  if (env.mediaDir) return resolve(env.mediaDir);
  const legacy = resolve('data/dev-media');
  if (env.dev && existsSync(legacy)) return legacy;
  return resolve(dirname(env.databasePath), 'media');
}

/** Panelde gösterilen yer. */
export const filesLocation = () => mediaDir();

/** Dosyaların durduğu diskte boş ve toplam yer; okunamıyorsa null. */
export async function diskSpace(): Promise<{ free: number; total: number } | null> {
  const dir = mediaDir();
  // Klasör ilk dosyada oluşur: henüz yoksa üstündeki klasöre bakılır.
  const st = await statfs(dir).catch(() => statfs(dirname(dir)).catch(() => null));
  return st ? { free: st.bavail * st.bsize, total: st.blocks * st.bsize } : null;
}

/** Siteyle derlenen bir dosyanın içeriği; adresi `?url` ile alınmıştır. Geliştirmede ve testlerde dosyanın kaynağı okunur. */
export const readBundled = async (url: string): Promise<Uint8Array> => new Uint8Array(await readFile(resolve(url.startsWith('/src/') ? '.' : 'dist/client', `.${url.split('?')[0]!}`)));

/** Klasördeki dosyanın yolu; klasörün dışına çıkan anahtar (../) reddedilir. */
function fileOf(key: string) {
  const dir = mediaDir();
  const file = normalize(join(dir, key));
  return file === dir || file.startsWith(dir + sep) ? file : null;
}

/** Yazar; anahtar geçersizse false döner. */
export async function putFile(key: string, body: Uint8Array, _contentType: string) {
  const file = fileOf(key);
  if (!file) return false;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
  return true;
}

/** Dosyanın içeriği; yoksa null. */
export async function readStoredFile(key: string): Promise<Uint8Array | null> {
  const file = fileOf(key);
  return file ? readFile(file).catch(() => null) : null;
}

/** Dosyanın bayt cinsinden büyüklüğü; yoksa null. */
export async function fileSize(key: string): Promise<number | null> {
  const file = fileOf(key);
  const info = file ? await stat(file).catch(() => null) : null;
  return info?.isFile() ? info.size : null;
}

export async function removeFile(key: string) {
  const file = fileOf(key);
  if (file) await rm(file, { force: true });
}

/** Dosyayı yeni ada taşır (çöpe alma); olmayan dosya sorun değildir. Tarihi taşındığı an olur: çöpteki bekleme süresi
 *  yüklendiği günden değil, çöpe girdiği andan sayılır (bkz. purgeFiles). */
export async function moveFile(key: string, to: string) {
  const file = fileOf(key);
  const kept = fileOf(to);
  if (!file || !kept) return;
  await mkdir(dirname(kept), { recursive: true });
  const now = new Date();
  await rename(file, kept).then(() => utimes(kept, now, now)).catch(() => undefined);
}

/** Önekin altında verilen andan eski dosyaları kalıcı siler; silinen dosya sayısını döndürür. */
export async function purgeFiles(prefix: string, before: number) {
  let gone = 0;
  const walk = async (dir: string): Promise<void> => {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        await walk(p);
        // Boşalan klasör kaldırılır (doluysa hata verir, yok sayılır).
        await rm(p, { recursive: false }).catch(() => undefined);
      } else if ((await stat(p)).mtimeMs < before) {
        await rm(p, { force: true });
        gone++;
      }
    }
  };
  await walk(join(mediaDir(), prefix));
  return gone;
}

// --- Akışla okuma ve yazma (büyük dosyalar: İndirmeler) ---
// Görsellerin aksine bu dosyalar belleğe alınmaz: istek gövdesi doğrudan diske, disk doğrudan yanıta akar.

/** Akışı dosyaya yazar; anahtar geçersizse false döner. Yarıda kesilen yazmada dosya silinir ve hata fırlatılır. */
export async function putFileStream(key: string, body: ReadableStream<Uint8Array>, _size: number, _contentType: string) {
  const file = fileOf(key);
  if (!file) return false;
  await mkdir(dirname(file), { recursive: true });
  try {
    await pipeline(Readable.fromWeb(body as never), createWriteStream(file));
  } catch (err) {
    await rm(file, { force: true });
    throw err;
  }
  return true;
}

/** Dosyanın (ya da `range` verilirse o bayt aralığının; uçlar dahil) akışı ve dosyanın tam boyutu; yoksa null. */
export async function openFile(key: string, range?: { start: number; end: number }): Promise<{ size: number; body: ReadableStream<Uint8Array> } | null> {
  const file = fileOf(key);
  const info = file ? await stat(file).catch(() => null) : null;
  if (!file || !info?.isFile()) return null;
  return { size: info.size, body: Readable.toWeb(createReadStream(file, range)) as unknown as ReadableStream<Uint8Array> };
}
