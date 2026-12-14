// Depolama değişince dosyaların taşınması. Panelden yeni bir depo seçildiğinde ayar "sıradaki depo" olarak
// kaydedilir; bu iş görsellerin bütün dosyalarını (özgün ve boyutlar) etkin depodan sıradakine kopyalar ve
// ancak hepsi kopyalandıktan sonra sıradaki depoyu etkinleştirir. O ana kadar site eski depodan sunulur ve yeni
// yüklemeler de oraya gider; iş bitmeden önce son bir tur, bu sırada yüklenenleri de kopyalar.
// Eski depodaki dosyalar silinmez: geri dönmek istenirse yerinde dururlar; kaldırmak site sahibine kalır.
import { db, schema } from '../../db';
import { getSettings, setSetting } from './content';
import { activatePendingStorage, pendingStorage, storageConfig, type StorageConfig } from './providers';
import { putObjectIn, readObjectIn, removeObjectIn } from './storage';

export interface MoveState { startedAt: number; total: number; copied: number; missing: number; finishedAt?: number; ok?: boolean; message?: string }

const g = globalThis as { __storageMove?: { state: MoveState; run: Promise<void> } | null };
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' };
const typeOf = (key: string) => TYPES[key.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

const allKeys = () => db.select({ o: schema.images.originalKey, v: schema.images.variants }).from(schema.images).all().flatMap((r) => [r.o, ...r.v.map((x) => x.key)]);

/** Hedef depoya yazılıp silinebildiğini dener; ayar yanlışsa taşıma hiç başlamaz. */
export async function probeStorage(c: StorageConfig) {
  const key = `panel-deneme/${Date.now()}.txt`;
  await putObjectIn(c, key, new TextEncoder().encode('ok'), 'text/plain');
  await removeObjectIn(c, key);
}

export function moveStatus(): { running: MoveState | null; last: MoveState | null; pending: boolean } {
  let last: MoveState | null = null;
  try {
    const raw = getSettings().storageMove;
    last = raw ? (JSON.parse(raw) as MoveState) : null;
  } catch {
    last = null;
  }
  return { running: g.__storageMove?.state ?? null, last, pending: Boolean(pendingStorage()) };
}

/** Taşımayı başlatır (sürüyorsa yenisini başlatmaz). İstek hemen döner; panel durumu sorar. */
export function startStorageMove() {
  if (g.__storageMove) return g.__storageMove.state;
  const to = pendingStorage();
  if (!to) throw new Error('Taşınacak bir depolama değişikliği yok.');
  const from = storageConfig().config;
  const state: MoveState = { startedAt: Date.now(), total: 0, copied: 0, missing: 0 };

  const copy = async (keys: string[], done: Set<string>) => {
    const queue = keys.filter((k) => !done.has(k));
    state.total += queue.length;
    // Dörtlü gruplar: depoyu ve belleği yormadan.
    const worker = async () => {
      for (let k = queue.pop(); k; k = queue.pop()) {
        const data = await readObjectIn(from, k);
        // Veritabanında adı olup depoda bulunmayan dosya (eski bir silme artığı) taşımayı durdurmaz.
        if (!data) state.missing++;
        else {
          await putObjectIn(to, k, data, typeOf(k));
          state.copied++;
        }
        done.add(k);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  };

  const run = (async () => {
    try {
      await probeStorage(to);
      const done = new Set<string>();
      await copy(allKeys(), done);
      // Taşıma sürerken yüklenenler.
      await copy(allKeys(), done);
      activatePendingStorage();
      finish({ ...state, ok: true, message: `${state.copied} dosya kopyalandı${state.missing ? `, ${state.missing} dosya eski depoda bulunamadı` : ''}. Yeni depo etkin; eski depodaki dosyalar silinmedi.` });
    } catch (err) {
      console.error('[depolama] taşıma başarısız:', err);
      finish({ ...state, ok: false, message: `Taşıma tamamlanamadı; eski depo etkin kalmaya devam ediyor. ${(err as Error).message?.slice(0, 200) ?? ''}`.trim() });
    }
  })();
  g.__storageMove = { state, run };
  return state;
}

function finish(state: MoveState) {
  g.__storageMove = null;
  setSetting('storageMove', JSON.stringify({ ...state, finishedAt: Date.now() }));
}

/** Testler için: süren taşımanın bitmesini bekler. */
export const storageMoveSettled = () => g.__storageMove?.run ?? Promise.resolve();
