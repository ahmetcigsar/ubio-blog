// Sayfa hızı: Google PageSpeed Insights (Lighthouse, mobil, laboratuvar ölçümü) haftada bir ana sayfayı ve
// aramadan en çok tıklanan birkaç sayfayı ölçer. Sonuçlar `settings` tablosunda `seoSpeed` anahtarında, sayfa başına
// son 12 ölçüm olarak durur. Gerçek kullanıcı verisi (CrUX) küçük sitelerde çoğu zaman olmadığından laboratuvar
// ölçümü kullanılır: değerler mutlak değil, kendi geçmişiyle karşılaştırmak içindir.
import { pt } from '../pt';
import { desc, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { keyOf } from './keys';

const KEY = 'seoSpeed';
const KEEP = 12;
const PAGES = 5;

export interface SpeedRun { at: number; score: number; lcp: number; cls: number; tbt: number }
export type SpeedStore = Record<string, SpeedRun[]>;

export function speedStore(): SpeedStore {
  try {
    return JSON.parse(getSettings()[KEY] ?? '{}') as SpeedStore;
  } catch {
    return {};
  }
}

/** PageSpeed yanıtından puan (0–100), LCP (ms), CLS ve TBT (ms). */
export function parsePagespeed(json: unknown): Omit<SpeedRun, 'at'> | null {
  const lh = (json as { lighthouseResult?: { categories?: { performance?: { score?: number } }; audits?: Record<string, { numericValue?: number }> } })?.lighthouseResult;
  const score = lh?.categories?.performance?.score;
  if (typeof score !== 'number') return null;
  const a = lh?.audits ?? {};
  const v = (k: string) => Math.round((a[k]?.numericValue ?? 0) * (k === 'cumulative-layout-shift' ? 1000 : 1)) / (k === 'cumulative-layout-shift' ? 1000 : 1);
  return { score: Math.round(score * 100), lcp: v('largest-contentful-paint'), cls: v('cumulative-layout-shift'), tbt: v('total-blocking-time') };
}

/** Ölçülecek sayfalar: ana sayfa ve Search Console'a göre son 28 günde en çok tıklananlar (veri yoksa yalnızca ana sayfa). */
export function speedTargets() {
  const top = db
    .select({ page: schema.searchQueries.page, clicks: sql<number>`sum(${schema.searchQueries.clicks})` })
    .from(schema.searchQueries)
    .where(sql`${schema.searchQueries.day} >= date('now', '-28 days')`)
    .groupBy(schema.searchQueries.page)
    .orderBy(desc(sql`sum(${schema.searchQueries.clicks})`))
    .limit(PAGES)
    .all()
    .map((r) => r.page);
  return [...new Set(['/', ...top])].slice(0, PAGES);
}

/** Sayfaları ölçer ve kaydeder; belirgin kötüleşmeleri döndürür (puan 15+ düştü ya da LCP 4 saniyeyi aştı). */
export async function measureSpeed(paths = speedTargets()) {
  if (/^(localhost|127\.|\[::1\])/.test(new URL(env.siteUrl).hostname)) throw new Error(pt('A local address cannot be measured: PageSpeed needs the site’s public address.'));
  const store = speedStore();
  const worse: { path: string; before: SpeedRun; after: SpeedRun }[] = [];
  const errors: string[] = [];
  for (const p of paths) {
    const q = new URLSearchParams({ url: env.siteUrl + encodeURI(p), strategy: 'mobile', category: 'performance' });
    const key = keyOf('PAGESPEED_API_KEY');
    if (key) q.set('key', key);
    try {
      const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: AbortSignal.timeout(90_000) });
      const json = await res.json().catch(() => null);
      const run = res.ok ? parsePagespeed(json) : null;
      if (!run) {
        errors.push(`${p}: ${(json as { error?: { message?: string } })?.error?.message ?? res.status}`);
        continue;
      }
      const entry = { ...run, at: Date.now() };
      const prev = store[p]?.at(-1);
      if (prev && (prev.score - entry.score >= 15 || (entry.lcp > 4000 && prev.lcp <= 4000))) worse.push({ path: p, before: prev, after: entry });
      store[p] = [...(store[p] ?? []), entry].slice(-KEEP);
    } catch (err) {
      errors.push(`${p}: ${(err as Error).message}`);
    }
  }
  // Artık ölçülmeyen sayfaların geçmişi tutulmaz.
  for (const k of Object.keys(store)) if (!paths.includes(k) && Date.now() - (store[k]!.at(-1)?.at ?? 0) > 60 * 86_400_000) delete store[k];
  setSetting(KEY, JSON.stringify(store));
  setSetting('seoSpeedRun', String(Date.now()));
  setSetting('seoSpeedError', errors.join('; ').slice(0, 300));
  return { measured: paths.length - errors.length, worse, errors };
}

export const speedStatus = () => {
  const s = getSettings();
  return { lastRun: Number(s.seoSpeedRun || 0) || null, error: s.seoSpeedError || null };
};
