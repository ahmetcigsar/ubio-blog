// İçeriğin tamamını zip olarak indirir (Sistem sayfasındaki "İçeriği indir").
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { buildExport } from '../../../lib/server/export';
import { env } from '../../../lib/server/env';
import { toInputDate } from '../../../lib/format';
import { reauthRequired } from '../../../lib/server/auth';

export const GET: APIRoute = ({ request, locals, cookies }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  const out = buildExport();
  audit('disa-aktar', pt('{posts} {posts|post|posts}, {media} {media|entry|entries}', { posts: out.counts.posts, media: out.counts.media }), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  const name = `${new URL(env.siteUrl).hostname.replace(/[^a-z0-9.-]/gi, '')}-content-${toInputDate(new Date())}.zip`;
  return new Response(new Uint8Array(out.zip), {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': String(out.zip.length) },
  });
};
