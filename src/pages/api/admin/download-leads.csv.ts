// İndirmeler: e-posta kilidiyle toplanan adresler CSV olarak (dosya başına).
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { reauthRequired } from '../../../lib/server/auth';
import { leadsOf } from '../../../lib/server/downloads';
import { idParam } from '../../../lib/server/http';

const cell = (v: string) => (/[",\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${v.replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"` : v);

export const GET: APIRoute = ({ request, url, locals, cookies }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  const id = idParam(url);
  const rows = id ? leadsOf(id) : [];
  audit('indirme-eposta', String(rows.length), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  const body = ['email,date', ...rows.map((r) => `${cell(r.email)},${r.createdAt.toISOString()}`)].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="download-${id ?? 0}-emails.csv"`, 'Cache-Control': 'no-store' } });
};
