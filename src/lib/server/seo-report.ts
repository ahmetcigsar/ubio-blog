// SEO modülünün kendi kendine çalışan işleri: haftalık site taraması, haftalık e-posta raporu ve önemli sorunlarda
// hemen uyarı. E-postalar yöneticinin adresine (ADMIN_EMAIL) gider; SEO → Genel bakış → E-posta'dan açılır.
import { pt } from '../pt';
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
  if (!env.adminEmail) throw new Error(pt('ADMIN_EMAIL is not set.'));
  const site = siteIdentity(defaultLocale()).name || new URL(env.siteUrl).hostname;
  const text = [...lines, '', pt('Panel: {PANEL}', { PANEL: PANEL() })].join('\n');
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
    await mail(pt('SEO warning: {fresh} new {fresh|problem|problems}', { fresh: fresh.length }), [
      pt('The latest site scan found new problems:'),
      '',
      ...fresh.map((i) => `- ${ISSUE_LABEL[i.kind]}: ${i.label} — ${i.detail}`),
    ]).catch((err) => console.error('[seo] warning could not be sent:', (err as Error).message));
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
  lines.push(pt('Site SEO score: {score} / 100{v2}', { score: overview.score, v2: change ? pt(' ({v1}{change} since last week)', { v1: change > 0 ? '+' : '', change }) : '' }));
  if (overview.stats.average !== null) lines.push(pt('Average score of posts: {average}', { average: overview.stats.average }));
  const todo = overview.checks.filter((c) => c.status === 'bad');
  if (todo.length) lines.push(pt('Checks to fix: {list}', { list: todo.map((c) => c.label).join(', ') }));

  const totals = gscAccount() ? gscTotals(7) : null;
  if (totals) {
    const d = (a: number, b: number) => (b ? ` (${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%)` : '');
    lines.push('', pt('Google, last 7 days ({from} – {to}):', { from: totals.period.from, to: totals.period.to }));
    lines.push(pt('- Clicks: {clicks}{clicks2}', { clicks: totals.current.clicks, clicks2: d(totals.current.clicks, totals.previous.clicks) }));
    lines.push(pt('- Impressions: {impressions}{impressions2}', { impressions: totals.current.impressions, impressions2: d(totals.current.impressions, totals.previous.impressions) }));
    lines.push(pt('- Average position: {position}', { position: totals.current.position }));
    const down = decaying(28, 3);
    if (down.length) lines.push(pt('- Losing value: {v1}', { v1: down.map((r) => `${r.page} (${Math.round(r.change * 100)}%)`).join(', ') }));
    const fresh = newQueries(7, 90, 5);
    if (fresh.length) lines.push(pt('- Newly appearing searches: {v1}', { v1: fresh.map((r) => `“${r.query}” (${r.impressions})`).join(', ') }));
    const weak = weakSnippets(28, 3);
    if (weak.length) lines.push(pt('- Pages with a weak title (fewer clicks than expected): {v1}', { v1: weak.map((r) => `${r.page} (${r.clicks}/~${r.expected})`).join(', ') }));
    // Son 30 günde ölçülebilir hâle gelen başlık/açıklama değişiklikleri.
    const measured = recentChanges(20).filter((c) => c.impact?.after && Date.now() - c.changedAt.getTime() < 45 * DAY);
    for (const c of measured.slice(0, 5)) {
      const b = c.impact!.before, a = c.impact!.after!;
      const pd = (w: { clicks: number; days: number }) => (w.clicks / Math.max(w.days, 1)).toFixed(1);
      lines.push(pt('- {label} change ({path}): clicks/day {b} → {a}', { label: c.label, path: c.path, b: pd(b), a: pd(a) }));
    }
    const idx = indexReport();
    if (idx.total) lines.push(pt('- Index: {PASS} indexed, {NEUTRAL} not indexed, {FAIL} with a problem', { PASS: idx.counts.PASS, NEUTRAL: idx.counts.NEUTRAL, FAIL: idx.counts.FAIL }));
  }

  const scan = lastScan();
  if (scan) {
    const counts = new Map<string, number>();
    for (const i of scan.issues) counts.set(ISSUE_LABEL[i.kind], (counts.get(ISSUE_LABEL[i.kind]) ?? 0) + 1);
    lines.push('', pt('Site scan ({v1}): {v2}', { v1: scan.at.slice(0, 10), v2: scan.issues.length ? [...counts].map(([k, n]) => `${k} ${n}`).join(', ') : pt('no problems') }));
  }

  const speed = speedStore();
  const speedLines = Object.entries(speed).map(([p, runs]) => {
    const last = runs.at(-1)!, prev = runs.at(-2);
    return pt('- {p}: {score}{v3}, LCP {v4} s', { p, score: last.score, v3: prev ? pt(' (was {score})', { score: prev.score }) : '', v4: (last.lcp / 1000).toFixed(1) });
  });
  if (speedLines.length) lines.push('', pt('Page speed (mobile, PageSpeed):'), ...speedLines);

  const since = new Date(Date.now() - WEEK);
  const nf = db.select().from(schema.notFoundLog).where(gte(schema.notFoundLog.firstSeenAt, since)).orderBy(desc(schema.notFoundLog.hits)).limit(5).all();
  if (nf.length) lines.push('', pt('404s seen for the first time this week:'), ...nf.map((r) => pt('- {path} ({n} {n|request|requests})', { path: r.path, n: r.hits })));
  return lines;
}

export const sendReport = () => mail(pt('Weekly SEO report'), reportLines());

/** Search Console hatası bir kez bildirilir (aynı hata tekrar etmez). */
async function alertGscError() {
  const s = getSettings();
  const error = s.gscLastError || '';
  if (!error || error === s.seoAlertedGsc) return;
  setSetting('seoAlertedGsc', error);
  await mail(pt('The Search Console connection is not working'), [pt('Error in the last sync: {error}', { error })]);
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
          return { message: pt('Weekly scan: {issues} {issues|problem|problems}{v2}.', { issues: result.issues.length, v2: fresh.length ? pt(', {fresh} new serious {fresh|problem|problems}', { fresh: fresh.length }) : '' }) };
        });
      }
      if (c.reports.alerts) await alertGscError();
      // Sayfa hızı haftada bir; belirgin kötüleşme uyarılır.
      const sp = speedStatus().lastRun ?? 0;
      if (Date.now() - sp >= WEEK) {
        const worse = (await startJob('hiz', async () => {
          const r = await measureSpeed();
          return { message: pt('Weekly measurement: {measured} {measured|page|pages}.', { measured: r.measured }), value: r.worse };
        })) ?? [];
        if (worse.length && c.reports.alerts) {
          await mail(pt('Page speed dropped'), worse.map((w) => pt('- {path}: score {from} → {to}, LCP {lcpFrom} → {lcpTo} s', { path: w.path, from: w.before.score, to: w.after.score, lcpFrom: (w.before.lcp / 1000).toFixed(1), lcpTo: (w.after.lcp / 1000).toFixed(1) })));
        }
      }
      const sent = Number(getSettings().seoReportSent || 0);
      if (c.reports.weekly && Date.now() - sent >= WEEK) {
        await sendReport();
        setSetting('seoReportSent', String(Date.now()));
      }
    } catch (err) {
      console.error('[seo] scheduled job:', (err as Error).message);
    }
  };
  g.__seoReportTimer = setInterval(() => void tick(), 3600_000);
  g.__seoReportTimer.unref();
  setTimeout(() => void tick(), 180_000).unref();
}
