// SEO → Genel bakış → Site taraması: son taramanın sorunlarını CSV olarak indirir (yok sayılanlar dahil, işaretli).
import type { APIRoute } from 'astro';
import { ISSUE_LABEL, lastScan } from '../../../lib/server/seo-scan';

const cell = (v: string | number) => (/[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export const GET: APIRoute = () => {
  const scan = lastScan();
  const rows = [
    ...(scan?.issues ?? []).map((i) => ({ i, ignored: false })),
    ...(scan?.ignored ?? []).map((i) => ({ i, ignored: true })),
  ].map(({ i, ignored }) => [i.kind, ISSUE_LABEL[i.kind] ?? i.kind, i.severity === 'bad' ? 'serious' : 'suggestion', i.label, i.detail, i.fresh ? 'yes' : '', ignored ? 'yes' : ''].map(cell).join(','));
  const csv = ['kind,problem,severity,address or title,detail,new,ignored', ...rows].join('\n') + '\n';
  return new Response(`\uFEFF${csv}`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="seo-scan-${(scan?.at ?? new Date().toISOString()).slice(0, 10)}.csv"` },
  });
};
