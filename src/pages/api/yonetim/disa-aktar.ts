// İçeriğin tamamını zip olarak indirir (Sistem sayfasındaki "İçeriği indir").
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { buildExport } from '../../../lib/server/export';
import { env } from '../../../lib/server/env';
import { toInputDate } from '../../../lib/format';

export const GET: APIRoute = ({ request, locals }) => {
  const out = buildExport();
  audit('disa-aktar', `${out.counts.posts} yazı, ${out.counts.media} kayıt`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  const name = `${new URL(env.siteUrl).hostname.replace(/[^a-z0-9.-]/gi, '')}-icerik-${toInputDate(new Date())}.zip`;
  return new Response(new Uint8Array(out.zip), {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': String(out.zip.length) },
  });
};
