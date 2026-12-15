import { pt } from '../pt';
// Sık çalışan zamanlanmış işlerin son turu (bellekte): e-bülten kuyruğu, zamanlı yayın ve çöp temizliği.
// Seyrek işler (yedek, takipçi, Search Console, SEO) son çalışmalarını zaten ayarlara yazar; Sistem sayfası onları
// oradan okur (bkz. system.ts jobsOverview). Bellekte tutulur: her turda veritabanına yazıp okuma önbelleklerini
// boşuna geçersiz kılmasın diye. Sunucu yeniden başlayınca ilk tur birkaç dakika içinde gelir.

export type TrackedJob = 'bulten' | 'yayin' | 'cop';
export interface JobRun { at: number; ok: boolean; ms: number; error?: string }

const g = globalThis as { __jobRuns?: Map<TrackedJob, JobRun> };
const runs = (g.__jobRuns ??= new Map());

/** İşi çalıştırır ve sonucunu kaydeder. Hata yeniden fırlatılır: çağıranın kendi günlük kaydı aynen çalışır. */
export async function trackJob<T>(key: TrackedJob, fn: () => T | Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const value = await fn();
    runs.set(key, { at: Date.now(), ok: true, ms: Date.now() - started });
    return value;
  } catch (err) {
    runs.set(key, { at: Date.now(), ok: false, ms: Date.now() - started, error: (err as Error).message?.slice(0, 300) || pt('Error') });
    throw err;
  }
}

export const lastRun = (key: TrackedJob) => runs.get(key) ?? null;
