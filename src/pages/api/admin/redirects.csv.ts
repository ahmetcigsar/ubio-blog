// SEO → Yönlendirmeler: bütün yönlendirmeleri CSV olarak indirir (içe aktarmayla aynı sütunlar).
import type { APIRoute } from 'astro';
import { listRedirects } from '../../../lib/server/redirects';

const cell = (v: string | number) => (/[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export const GET: APIRoute = () => {
  const rows = listRedirects().map((r) => [r.fromPath, r.toPath, r.code, r.hits, r.manual ? 'manual' : 'automatic'].map(cell).join(','));
  const csv = ['source,target,type,uses,added by', ...rows].join('\n') + '\n';
  return new Response(`﻿${csv}`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="redirects-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
};
