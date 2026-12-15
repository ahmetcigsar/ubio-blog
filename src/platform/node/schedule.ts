// Zamanlanmış işler: sunucu sürekli açık olduğundan her işin kendi zamanlayıcısı vardır.

/** `firstMs`: açılıştan ilk çalışmaya kadar geçen süre. `run` hatalarını kendisi yakalar. */
export interface ScheduledJob { name: string; everyMs: number; firstMs: number; run: () => unknown }

const g = globalThis as { __schedule?: Set<string>; __remembered?: Map<string, unknown> };

export function runSchedule(jobs: ScheduledJob[]) {
  const started = (g.__schedule ??= new Set());
  for (const job of jobs) {
    if (started.has(job.name)) continue;
    started.add(job.name);
    setInterval(job.run, job.everyMs).unref();
    setTimeout(job.run, job.firstMs).unref();
  }
}

// Küçük durum kayıtları (işlerin son turu). Bellekte tutulur: her turda veritabanına yazıp okuma önbelleklerini boşuna
// geçersiz kılmasın diye. Sunucu yeniden başlayınca ilk tur birkaç dakika içinde gelir.
const memory = (g.__remembered ??= new Map());
export const remember = (key: string, value: unknown) => void memory.set(key, value);
export const recall = <T>(key: string) => (memory.get(key) as T | undefined) ?? null;
