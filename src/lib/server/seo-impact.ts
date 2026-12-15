// Değişikliğin etkisi: yayındaki bir yazının arama başlığı ya da açıklaması değiştiğinde kaydedilir; Search Console
// verisiyle değişiklikten önceki ve sonraki eşit uzunlukta dönemler karşılaştırılır (günlük tıklama, gösterim,
// tıklanma oranı, ortalama sıra). Karşılaştırma için değişiklikten sonra en az 7 günlük veri gerekir.
import { pt } from '../pt';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { toInputDate } from '../format';
import type { Locale } from '../i18n';

const { seoChanges, searchQueries } = schema;
const DAY = 86_400_000;
export const IMPACT_MIN_DAYS = 7;
export const FIELD_LABEL: Record<string, string> = { get seoTitle() { return pt('Search title'); }, get seoDescription() { return pt('Search description'); } };

export function recordSeoChange(c: { postId: number; locale: Locale; path: string; field: 'seoTitle' | 'seoDescription'; before: string | null; after: string | null }) {
  if ((c.before ?? '') === (c.after ?? '')) return;
  db.insert(seoChanges).values({ ...c, before: c.before || null, after: c.after || null }).run();
}

export interface Window { days: number; clicks: number; impressions: number; ctr: number; position: number | null }

function window(page: string, from: string, to: string, days: number): Window {
  const r = db
    .select({
      clicks: sql<number>`coalesce(sum(${searchQueries.clicks}), 0)`,
      impressions: sql<number>`coalesce(sum(${searchQueries.impressions}), 0)`,
      pos: sql<number | null>`sum(${searchQueries.position} * ${searchQueries.impressions}) / nullif(sum(${searchQueries.impressions}), 0)`,
    })
    .from(searchQueries)
    .where(and(eq(searchQueries.page, page), gte(searchQueries.day, from), lte(searchQueries.day, to)))
    .get();
  const clicks = r?.clicks ?? 0, impressions = r?.impressions ?? 0;
  return { days, clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: r?.pos === null || r?.pos === undefined ? null : Math.round(r.pos * 10) / 10 };
}

/** Bir değişikliğin önce/sonra karşılaştırması; sonrası için yeterli veri yoksa `after` null. */
export function impactOf(page: string, changedAt: Date, maxDays = 28) {
  const last = db.select({ day: sql<string | null>`max(${searchQueries.day})` }).from(searchQueries).get()?.day;
  if (!last) return null;
  const change = toInputDate(changedAt);
  const lastMs = new Date(last).getTime();
  const afterDays = Math.min(maxDays, Math.floor((lastMs - new Date(change).getTime()) / DAY));
  const span = Math.max(afterDays, IMPACT_MIN_DAYS);
  const day = (offset: number) => toInputDate(new Date(new Date(change).getTime() + offset * DAY));
  const before = window(page, day(-span), day(-1), span);
  const after = afterDays >= IMPACT_MIN_DAYS ? window(page, day(1), day(afterDays), afterDays) : null;
  return { before, after, waitDays: after ? 0 : IMPACT_MIN_DAYS - Math.max(afterDays, 0) };
}

/** Son değişiklikler ve etkileri (SEO → Search Console). */
export function recentChanges(limit = 20) {
  return db
    .select()
    .from(seoChanges)
    .orderBy(desc(seoChanges.changedAt))
    .limit(limit)
    .all()
    .map((c) => ({ ...c, label: FIELD_LABEL[c.field] ?? c.field, impact: impactOf(c.path, c.changedAt) }));
}

/** Bir yazının bir dildeki değişiklikleri (editörde gösterilir). */
export const changesOf = (postId: number, locale: Locale, limit = 5) =>
  db.select().from(seoChanges).where(and(eq(seoChanges.postId, postId), eq(seoChanges.locale, locale))).orderBy(desc(seoChanges.changedAt)).limit(limit).all()
    .map((c) => ({ ...c, label: FIELD_LABEL[c.field] ?? c.field, impact: impactOf(c.path, c.changedAt) }));
