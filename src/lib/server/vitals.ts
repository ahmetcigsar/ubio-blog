// Gerçek ziyaretçilerden Core Web Vitals. PageSpeed laboratuvar ölçümüdür ve etkileşim gecikmesini (INP) ölçemez;
// küçük sitelerin Google'daki gerçek kullanıcı verisi (CrUX) de çoğu zaman yoktur. Ziyaretçinin tarayıcısı sayfadan
// ayrılırken üç değeri sayaç bildirimiyle gönderir (bkz. scripts/fx.ts); burada yalnızca gün, ölçü, cihaz türü ve
// değer aralığı başına bir sayı tutulur. Adres, IP ya da tarayıcı bilgisi saklanmaz.
import { gte, lt, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { dayOf, daysAgo, RETENTION_DAYS } from './traffic';

const { webVitals } = schema;
export type Metric = 'lcp' | 'inp' | 'cls';
export type Device = 'm' | 'd';

/** Aralık genişliği ve üst sınır: LCP 100 ms, INP 10 ms, CLS 0,01 adımlarla; üstü son aralığa düşer. */
const STEP: Record<Metric, number> = { lcp: 100, inp: 10, cls: 0.01 };
const MAX_BUCKET = 120;
/** Google'ın eşikleri: iyi / geliştirilmeli sınırı ve kötü sınırı. */
export const THRESHOLDS: Record<Metric, [number, number]> = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25] };
/** Bir yüzdeliğin anlamlı olması için gereken en az ölçüm. */
export const MIN_SAMPLES = 20;

let lastPrune = 0;
export function recordVitals(input: { d?: unknown; lcp?: unknown; inp?: unknown; cls?: unknown }) {
  const device: Device = input.d === 'm' ? 'm' : 'd';
  const day = dayOf();
  for (const metric of ['lcp', 'inp', 'cls'] as const) {
    const v = Number(input[metric]);
    // LCP her sayfada vardır; INP yalnızca etkileşim olduysa (0 gelmez). Akıl dışı değerler atılır.
    if (!Number.isFinite(v) || v < 0 || (metric !== 'cls' && v === 0) || (metric === 'lcp' && v > 60_000) || (metric === 'inp' && v > 10_000) || (metric === 'cls' && v > 10)) continue;
    const bucket = Math.min(MAX_BUCKET, Math.round(v / STEP[metric]));
    db.insert(webVitals).values({ day, metric, device, bucket, n: 1 })
      .onConflictDoUpdate({ target: [webVitals.day, webVitals.metric, webVitals.device, webVitals.bucket], set: { n: sql`${webVitals.n} + 1` } })
      .run();
  }
  if (Date.now() - lastPrune > 86_400_000) {
    lastPrune = Date.now();
    db.delete(webVitals).where(lt(webVitals.day, daysAgo(RETENTION_DAYS))).run();
  }
}

export type VitalTone = 'good' | 'ok' | 'bad';
export interface VitalSummary { metric: Metric; device: Device; p75: number | null; samples: number; tone: VitalTone | null }

/** Son `days` günün 75. yüzdeliği (Google da sayfayı 75. yüzdelikle değerlendirir), ölçü ve cihaz başına. */
export function vitalsSummary(days = 28): VitalSummary[] {
  const rows = db.select().from(webVitals).where(gte(webVitals.day, daysAgo(days - 1))).all();
  const out: VitalSummary[] = [];
  for (const device of ['m', 'd'] as const)
    for (const metric of ['lcp', 'inp', 'cls'] as const) {
      const hist = rows.filter((r) => r.metric === metric && r.device === device).sort((a, b) => a.bucket - b.bucket);
      const samples = hist.reduce((a, r) => a + r.n, 0);
      let p75: number | null = null;
      if (samples >= MIN_SAMPLES) {
        let seen = 0;
        for (const r of hist) {
          seen += r.n;
          if (seen >= samples * 0.75) {
            p75 = r.bucket * STEP[metric];
            break;
          }
        }
      }
      const [good, poor] = THRESHOLDS[metric];
      out.push({ metric, device, p75, samples, tone: p75 === null ? null : p75 <= good ? 'good' : p75 <= poor ? 'ok' : 'bad' });
    }
  return out;
}
