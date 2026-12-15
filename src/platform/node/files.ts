// Yerel dosya deposu: sunucunun diski. Adreste anahtarlar `/media/<anahtar>` olarak görünür (bkz. lib/server/storage).
import { existsSync } from 'node:fs';
import { mkdir, writeFile, rm, rename, readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join, normalize, resolve, sep } from 'node:path';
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

export async function removeFile(key: string) {
  const file = fileOf(key);
  if (file) await rm(file, { force: true });
}

/** Dosyayı yeni ada taşır (çöpe alma); olmayan dosya sorun değildir. */
export async function moveFile(key: string, to: string) {
  const file = fileOf(key);
  const kept = fileOf(to);
  if (!file || !kept) return;
  await mkdir(dirname(kept), { recursive: true });
  await rename(file, kept).catch(() => undefined);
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
