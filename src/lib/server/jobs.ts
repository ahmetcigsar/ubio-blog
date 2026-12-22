import { recall, remember } from '@platform/schedule';
import { pt } from '../pt';
// Sık çalışan zamanlanmış işlerin son turu: e-bülten kuyruğu, zamanlı yayın ve çöp temizliği. Nerede tutulduğu ortama
// bağlıdır (bkz. platform/schedule). Seyrek işler (yedek, takipçi, Search Console, SEO) son çalışmalarını zaten ayarlara
// yazar; Sistem sayfası onları oradan okur (bkz. system.ts jobsOverview).

export type TrackedJob = 'bulten' | 'yayin' | 'giden' | 'gelen' | 'cop';
export interface JobRun { at: number; ok: boolean; ms: number; error?: string }

const save = (key: TrackedJob, run: JobRun) => remember(`job:${key}`, run);

/** İşi çalıştırır ve sonucunu kaydeder. Hata yeniden fırlatılır: çağıranın kendi günlük kaydı aynen çalışır. */
export async function trackJob<T>(key: TrackedJob, fn: () => T | Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const value = await fn();
    save(key, { at: Date.now(), ok: true, ms: Date.now() - started });
    return value;
  } catch (err) {
    save(key, { at: Date.now(), ok: false, ms: Date.now() - started, error: (err as Error).message?.slice(0, 300) || pt('Error') });
    throw err;
  }
}

export const lastRun = (key: TrackedJob) => recall<JobRun>(`job:${key}`);
