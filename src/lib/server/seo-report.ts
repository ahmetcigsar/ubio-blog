// SEO modülünün kendi kendine çalışan işleri: haftalık site taraması, haftalık e-posta raporu ve önemli sorunlarda
// hemen uyarı. E-postalar yöneticinin adresine (ADMIN_EMAIL) gider; SEO → Genel bakış → E-posta'dan açılır.
import { defaultLocale } from '../locale';
import { adm } from '../admin-path';
import { desc, gte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { getSettings, setSetting, siteIdentity } from './content';
import { sendEmail } from './email';
import { env } from './env';
import { moduleOn } from './modules';
import { decaying, gscAccount, gscTotals, indexReport, newQueries, weakSnippets } from './search-console';
import { recentChanges } from './seo-impact';
import { scoreHistory, seoOverview } from './seo-audit';
import { seoConfig } from './seo-config';
import { ISSUE_LABEL, lastScan, runScan, type ScanIssue, type ScanResult } from './seo-scan';
import { measureSpeed, speedStatus, speedStore } from './pagespeed';
import { startJob } from './seo-jobs';

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Hemen uyarılan sorunlar: ziyaretçiyi ya da bütün siteyi etkileyenler. */
const URGENT = new Set<ScanIssue['kind']>(['robots', 'broken']);
const PANEL = () => `${env.siteUrl}${adm('/seo')}`;
const key = (i: ScanIssue) => `${i.kind}:${i.label}`;

async function mail(subject: string, lines: string[]) {
  if (!env.adminEmail) throw new Error('ADMIN_EMAIL tanımlı değil.');
  const site = siteIdentity(defaultLocale()).name || new URL(env.siteUrl).hostname;
  const text = [...lines, '', `Panel: ${PANEL()}`].join('\n');
  await sendEmail({ to: env.adminEmail, subject: `${site} · ${subject}`, text });
}

/** Önceki taramada olmayan acil sorunlar. */
const newUrgent = (before: ScanResult | null, after: ScanResult) => {
  const seen = new Set((before?.issues ?? []).map(key));
  return after.issues.filter((i) => URGENT.has(i.kind) && !seen.has(key(i)));
};

/** Taramayı çalıştırır; uyarılar açıksa yeni acil sorunları e-postayla bildirir. */
export async function scanAndAlert() {
  const before = lastScan();
  const after = await runScan();
  const fresh = newUrgent(before, after);
  if (fresh.length && seoConfig().reports.alerts) {
    await mail(`SEO uyarısı: ${fresh.length} yeni sorun`, [
      'Son site taramasında yeni sorunlar bulundu:',
      '',
      ...fresh.map((i) => `- ${ISSUE_LABEL[i.kind]}: ${i.label} — ${i.detail}`),
    ]).catch((err) => console.error('[seo] uyarı gönderilemedi:', (err as Error).message));
  }
  return { result: after, fresh };
}

/** Haftalık raporun metni. */
export function reportLines() {
  const lines: string[] = [];
  const overview = seoOverview();
  const history = scoreHistory(14);
  const weekAgo = history.find((h) => new Date(h.day).getTime() >= Date.now() - 8 * DAY);
  const change = weekAgo ? overview.score - weekAgo.score : null;
  lines.push(`Site SEO puanı: ${overview.score} / 100${change ? ` (geçen haftaya göre ${change > 0 ? '+' : ''}${change})` : ''}`);
  if (overview.stats.average !== null) lines.push(`Yazıların ortalama puanı: ${overview.stats.average}`);
  const todo = overview.checks.filter((c) => c.status === 'bad');
  if (todo.length) lines.push(`Eksik denetimler: ${todo.map((c) => c.label).join(', ')}`);

  const totals = gscAccount() ? gscTotals(7) : null;
  if (totals) {
    const d = (a: number, b: number) => (b ? ` (${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%)` : '');
    lines.push('', `Google, son 7 gün (${totals.period.from} – ${totals.period.to}):`);
    lines.push(`- Tıklama: ${totals.current.clicks}${d(totals.current.clicks, totals.previous.clicks)}`);
    lines.push(`- Gösterim: ${totals.current.impressions}${d(totals.current.impressions, totals.previous.impressions)}`);
    lines.push(`- Ortalama sıra: ${totals.current.position}`);
    const down = decaying(28, 3);
    if (down.length) lines.push(`- Değer kaybeden: ${down.map((r) => `${r.page} (${Math.round(r.change * 100)}%)`).join(', ')}`);
    const fresh = newQueries(7, 90, 5);
    if (fresh.length) lines.push(`- Yeni görünen aramalar: ${fresh.map((r) => `“${r.query}” (${r.impressions})`).join(', ')}`);
    const weak = weakSnippets(28, 3);
    if (weak.length) lines.push(`- Başlığı zayıf sayfalar (beklenen tıklamanın altında): ${weak.map((r) => `${r.page} (${r.clicks}/~${r.expected})`).join(', ')}`);
    // Son 30 günde ölçülebilir hâle gelen başlık/açıklama değişiklikleri.
    const measured = recentChanges(20).filter((c) => c.impact?.after && Date.now() - c.changedAt.getTime() < 45 * DAY);
    for (const c of measured.slice(0, 5)) {
      const b = c.impact!.before, a = c.impact!.after!;
      const pd = (w: { clicks: number; days: number }) => (w.clicks / Math.max(w.days, 1)).toFixed(1);
      lines.push(`- ${c.label} değişikliği (${c.path}): tıklama/gün ${pd(b)} → ${pd(a)}`);
    }
    const idx = indexReport();
    if (idx.total) lines.push(`- Dizin: ${idx.counts.PASS} dizinde, ${idx.counts.NEUTRAL} dizinde değil, ${idx.counts.FAIL} sorunlu`);
  }

  const scan = lastScan();
  if (scan) {
    const counts = new Map<string, number>();
    for (const i of scan.issues) counts.set(ISSUE_LABEL[i.kind], (counts.get(ISSUE_LABEL[i.kind]) ?? 0) + 1);
    lines.push('', `Site taraması (${scan.at.slice(0, 10)}): ${scan.issues.length ? [...counts].map(([k, n]) => `${k} ${n}`).join(', ') : 'sorun yok'}`);
  }

  const speed = speedStore();
  const speedLines = Object.entries(speed).map(([p, runs]) => {
    const last = runs.at(-1)!, prev = runs.at(-2);
    return `- ${p}: ${last.score}${prev ? ` (önceki ${prev.score})` : ''}, LCP ${(last.lcp / 1000).toFixed(1)} sn`;
  });
  if (speedLines.length) lines.push('', 'Sayfa hızı (mobil, PageSpeed):', ...speedLines);

  const since = new Date(Date.now() - WEEK);
  const nf = db.select().from(schema.notFoundLog).where(gte(schema.notFoundLog.firstSeenAt, since)).orderBy(desc(schema.notFoundLog.hits)).limit(5).all();
  if (nf.length) lines.push('', 'Bu hafta ilk kez görülen 404’ler:', ...nf.map((r) => `- ${r.path} (${r.hits} istek)`));
  return lines;
}

export const sendReport = () => mail('Haftalık SEO raporu', reportLines());

/** Search Console hatası bir kez bildirilir (aynı hata tekrar etmez). */
async function alertGscError() {
  const s = getSettings();
  const error = s.gscLastError || '';
  if (!error || error === s.seoAlertedGsc) return;
  setSetting('seoAlertedGsc', error);
  await mail('Search Console bağlantısı çalışmıyor', [`Son eşitlemede hata: ${error}`]);
}

/** Saatte bir bakılır: tarama haftada bir, rapor haftada bir (açıksa), Search Console hatası oluştuğunda. */
export function startSeoReportSchedule() {
  const g = globalThis as { __seoReportTimer?: NodeJS.Timeout };
  if (g.__seoReportTimer || env.dev) return;
  const tick = async () => {
    if (!moduleOn('seo')) return;
    const c = seoConfig();
    try {
      const scan = lastScan();
      if (!scan || Date.now() - new Date(scan.at).getTime() >= WEEK) {
        await startJob('tarama', async () => {
          const { result, fresh } = await scanAndAlert();
          return { message: `Haftalık tarama: ${result.issues.length} sorun${fresh.length ? `, ${fresh.length} yeni önemli sorun` : ''}.` };
        });
      }
      if (c.reports.alerts) await alertGscError();
      // Sayfa hızı haftada bir; belirgin kötüleşme uyarılır.
      const sp = speedStatus().lastRun ?? 0;
      if (Date.now() - sp >= WEEK) {
        const worse = (await startJob('hiz', async () => {
          const r = await measureSpeed();
          return { message: `Haftalık ölçüm: ${r.measured} sayfa.`, value: r.worse };
        })) ?? [];
        if (worse.length && c.reports.alerts) {
          await mail('Sayfa hızı düştü', worse.map((w) => `- ${w.path}: puan ${w.before.score} → ${w.after.score}, LCP ${(w.before.lcp / 1000).toFixed(1)} → ${(w.after.lcp / 1000).toFixed(1)} sn`));
        }
      }
      const sent = Number(getSettings().seoReportSent || 0);
      if (c.reports.weekly && Date.now() - sent >= WEEK) {
        await sendReport();
        setSetting('seoReportSent', String(Date.now()));
      }
    } catch (err) {
      console.error('[seo] zamanlanmış iş:', (err as Error).message);
    }
  };
  g.__seoReportTimer = setInterval(() => void tick(), 3600_000);
  g.__seoReportTimer.unref();
  setTimeout(() => void tick(), 180_000).unref();
}
