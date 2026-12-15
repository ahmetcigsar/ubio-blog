// Zamanlanmış işler: nesne istek gelmeyince bellekten atılır, zamanlayıcı kuramaz. Her işin sıradaki zamanı saklanır ve
// nesne en yakını için bir alarmla uyandırılır. Alarm siteyi yeniden açar, işler açılışta buraya bildirilir.
import { site } from './context';

/** `firstMs`: ilk kurulumdan ilk çalışmaya kadar geçen süre. `run` hatalarını kendisi yakalar. */
export interface ScheduledJob { name: string; everyMs: number; firstMs: number; run: () => unknown }

const NEXT = 'schedule';
/** Yakın zamanlı işler aynı uyanışta yapılır. */
const TOGETHER_MS = 60_000;
/** Alarm en çok 15 dakika sürebilir. Daha uzun iş (büyük bülten) arkada sürer: bekleyen ağ isteği nesneyi bellekte tutar. */
const WAIT_MS = 10 * 60_000;

let jobs: ScheduledJob[] = [];
const kv = () => site().ctx.storage.kv;
const times = () => kv().get<Record<string, number>>(NEXT) ?? {};
const save = (next: Record<string, number>) => {
  kv().put(NEXT, next);
  return site().ctx.storage.setAlarm(Math.min(...Object.values(next)));
};

export function runSchedule(list: ScheduledJob[]) {
  jobs = list;
  const known = times();
  const now = Date.now();
  // Kaldırılan işler düşer, yeniler eklenir.
  const next = Object.fromEntries(list.map((j) => [j.name, known[j.name] ?? now + j.firstMs]));
  if (JSON.stringify(next) !== JSON.stringify(known)) void save(next);
}

/** Alarm: zamanı gelen işler. Sıradaki alarm işlerden önce kurulur; yarıda kalan uyanış diğerlerini durdurmaz. */
export async function onAlarm() {
  const now = Date.now();
  const next = times();
  const due = jobs.filter((j) => (next[j.name] ?? 0) <= now + TOGETHER_MS);
  for (const j of due) next[j.name] = now + j.everyMs;
  if (jobs.length) await save(next);
  const work = (async () => {
    // Sırayla: bellek ve işlemci payı tek nesnenindir.
    for (const j of due) {
      try {
        await j.run();
      } catch (err) {
        console.error(`[schedule] ${j.name}:`, err);
      }
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise((r) => (timer = setTimeout(r, WAIT_MS)))]);
  clearTimeout(timer);
}

// Küçük durum kayıtları (işlerin son turu): nesne sık sık bellekten atıldığı için deposunda durur; sitenin tablolarına
// yazılmadığından okuma önbelleklerini bozmaz.
export const remember = (key: string, value: unknown) => kv().put(key, value);
export const recall = <T>(key: string) => kv().get<T>(key) ?? null;
