// Bir veritabanı yedeğini indirir: ?ad=<liste adı>. Yedekte yorumcu ve abone e-postaları bulunduğu için
// her indirme hareket kaydına yazılır.
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { readBackup } from '../../../lib/server/backup';

export const GET: APIRoute = async ({ url, request, locals }) => {
  try {
    const out = await readBackup(`veritabani/${url.searchParams.get('ad') ?? ''}`);
    audit('yedek-indir', out.name, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return new Response(out.body as BodyInit, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${out.name}"`,
        ...(out.size ? { 'Content-Length': String(out.size) } : {}),
      },
    });
  } catch (err) {
    return new Response((err as Error).message || 'Yedek indirilemedi.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
};
