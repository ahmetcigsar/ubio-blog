// Hareket kaydının tamamı CSV olarak (Güvenlik → Hareket kaydı). Yalnızca panelde duran bir kayıt, sunucuyu ele geçiren
// kişi tarafından değiştirilebilir; indirilen kopya başka yerde saklanır.
import { deviceInfo } from '../../../lib/device';
import type { APIRoute } from 'astro';
import { AUDIT_LABEL, audit, listAudit, type AuditAction } from '../../../lib/server/audit';
import { reauthRequired } from '../../../lib/server/auth';

/** Tablo programında formül sayılacak metin (=, +, -, @) düz yazı olarak açılsın. */
const cell = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const GET: APIRoute = ({ request, locals, cookies }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  const rows = listAudit(1_000_000).map((e) =>
    [e.createdAt.toISOString(), e.action, AUDIT_LABEL[e.action as AuditAction] ?? e.action, e.detail ?? '', e.userAgent ? deviceInfo(e.userAgent).name : '', e.country ?? '', e.newDevice ? 'yes' : '', e.ipHash ?? ''].map(cell).join(','),
  );
  audit('kayit-indir', null, { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country });
  return new Response('\ufeff' + ['time,action,label,detail,device,country,new_device,network', ...rows].join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="activity-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' },
  });
};
