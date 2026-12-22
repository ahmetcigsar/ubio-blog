// İndirme sayıları: dosya ayrıntısındaki dönem, sürüm ve kaynak kırılımı, İstatistikler ve Özet'teki toplamlar, CSV.
// Günlük toplamlar download_days'te, sürüm ve kaynak kırılımı download_sources'ta durur; ikincisi bu özellikle
// başladı ve sayaçların saklama süresi dolunca silinir, bu yüzden toplamı birincisinden az olabilir.
import { and, desc, eq, gte, lt, sql, sum } from 'drizzle-orm';
import { db, schema } from '../../db';
import { pt } from '../pt';
import { DownloadError } from './downloads';
import { daysAgo } from './traffic';

const { downloads, downloadVersions, downloadDays, downloadSources } = schema;

export const STAT_DAYS = [30, 90, 365] as const;
export const statDays = (raw: string | null) => STAT_DAYS.find((d) => String(d) === raw) ?? 30;

const within = (col: typeof downloadDays.day | typeof downloadSources.day, days: number, offset = 0) => and(gte(col, daysAgo(days - 1 + offset)), offset ? lt(col, daysAgo(offset - 1)) : undefined);

/** Son `days` günün (ya da `offset` gün önce biten dönemin) toplam indirmesi. */
export const downloadsTotal = (days = 30, offset = 0) => Number(db.select({ n: sum(downloadDays.n) }).from(downloadDays).where(within(downloadDays.day, days, offset)).get()?.n ?? 0);

/** Dönemin en çok indirilen dosyaları. */
export const topDownloads = (days = 30, limit = 10) =>
  db.select({ id: downloads.id, title: downloads.title, n: sql<number>`sum(${downloadDays.n})` }).from(downloadDays).innerJoin(downloads, eq(downloads.id, downloadDays.downloadId))
    .where(within(downloadDays.day, days)).groupBy(downloads.id).orderBy(desc(sql`sum(${downloadDays.n})`)).limit(limit).all().map((r) => ({ ...r, n: Number(r.n) }));

/** Bir dosyanın dönem içindeki indirmeleri: günler (boş günler dahil), sürümler ve kaynaklar. */
export function downloadStats(id: number, days: number) {
  const file = db.select().from(downloads).where(eq(downloads.id, id)).get();
  if (!file) throw new DownloadError(pt('File not found.'), 404);
  const byDay = new Map(db.select().from(downloadDays).where(and(eq(downloadDays.downloadId, id), within(downloadDays.day, days))).all().map((r) => [r.day, r.n]));
  const series = Array.from({ length: days }, (_, i) => daysAgo(days - 1 - i)).map((day) => ({ day, n: byDay.get(day) ?? 0 }));
  const rows = db.select().from(downloadSources).where(and(eq(downloadSources.downloadId, id), within(downloadSources.day, days))).all();
  const names = new Map(db.select().from(downloadVersions).where(eq(downloadVersions.downloadId, id)).all().map((v) => [v.id, v.label || v.fileName]));
  const tally = (key: (r: (typeof rows)[number]) => string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + r.n);
    return [...m].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
  };
  const total = series.reduce((a, d) => a + d.n, 0);
  const previous = Number(db.select({ n: sum(downloadDays.n) }).from(downloadDays).where(and(eq(downloadDays.downloadId, id), within(downloadDays.day, days, days))).get()?.n ?? 0);
  return {
    days, total, previous, allTime: file.downloadCount, series,
    versions: tally((r) => names.get(r.versionId) ?? pt('Deleted version')),
    sources: tally((r) => r.source).slice(0, 12),
  };
}
export type DownloadStats = ReturnType<typeof downloadStats>;

const cell = (v: string | number) => {
  // Hesap tablosu, = + - @ ile başlayan metni formül sayar: başına kesme işareti konur.
  const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Gün, dosya, sürüm ve kaynağa göre indirmeler. Kırılımı tutulmayan (eski) günler sürüm ve kaynak boş olarak yazılır. */
export function downloadsCsv(days: number, id: number | null) {
  const files = new Map(db.select({ id: downloads.id, title: downloads.title }).from(downloads).all().map((r) => [r.id, r.title]));
  const versions = new Map(db.select().from(downloadVersions).all().map((v) => [v.id, v.label || v.fileName]));
  const detail = db.select().from(downloadSources).where(and(within(downloadSources.day, days), id ? eq(downloadSources.downloadId, id) : undefined)).all();
  const known = new Map<string, number>();
  for (const r of detail) known.set(`${r.day}:${r.downloadId}`, (known.get(`${r.day}:${r.downloadId}`) ?? 0) + r.n);
  const rest = db.select().from(downloadDays).where(and(within(downloadDays.day, days), id ? eq(downloadDays.downloadId, id) : undefined)).all()
    .map((r) => ({ ...r, n: r.n - (known.get(`${r.day}:${r.downloadId}`) ?? 0) })).filter((r) => r.n > 0);
  const rows = [
    ...detail.map((r) => ({ day: r.day, file: files.get(r.downloadId) ?? '', version: versions.get(r.versionId) ?? '', source: r.source, n: r.n })),
    ...rest.map((r) => ({ day: r.day, file: files.get(r.downloadId) ?? '', version: '', source: '', n: r.n })),
  ].sort((a, b) => a.day.localeCompare(b.day) || a.file.localeCompare(b.file));
  return `\ufeff${['day,file,version,source,downloads', ...rows.map((r) => [r.day, r.file, r.version, r.source, r.n].map(cell).join(','))].join('\n')}\n`;
}
