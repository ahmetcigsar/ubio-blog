// Bir veritabanı yedeğini indirir (GET) ya da geri yükler (POST): ?ad=<liste adı>; POST'ta ad yoksa gövde dosyanın kendisidir. Yedekte yorumcu ve abone e-postaları bulunduğu için
// her indirme hareket kaydına yazılır.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { BackupPasswordError, readBackup, restoreBackup } from '../../../lib/server/backup';
import { reauthRequired } from '../../../lib/server/auth';
import { handler, jsonError } from '../../../lib/server/http';

export const GET: APIRoute = async ({ url, request, locals, cookies }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  try {
    const out = await readBackup(`veritabani/${url.searchParams.get('ad') ?? ''}`);
    audit('yedek-indir', out.name, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return new Response(out.body as BodyInit, {
      headers: {
        'Content-Type': out.name.endsWith('.enc') ? 'application/octet-stream' : 'application/gzip',
        'Content-Disposition': `attachment; filename="${out.name}"`,
        ...(out.size ? { 'Content-Length': String(out.size) } : {}),
      },
    });
  } catch (err) {
    return new Response((err as Error).message || pt('The backup could not be downloaded.'), { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
};

export const POST = handler('restore', async ({ url, request, locals, cookies }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  const name = url.searchParams.get('ad');
  const data = new Uint8Array(name ? await new Response((await readBackup(`veritabani/${name}`)).body as BodyInit).arrayBuffer() : await request.arrayBuffer());
  if (!data.byteLength) return jsonError(pt('Choose a backup file.'));
  // Şifreli yedeğin parolası başlıkta gelir: adres satırında kayıtlara düşerdi, gövde ise dosyanın kendisidir.
  let password = '';
  try {
    password = decodeURIComponent(request.headers.get('x-backup-password') ?? '');
  } catch {
    // Bozuk kodlama: parola yok sayılır.
  }
  try {
    await restoreBackup(data, password || undefined);
  } catch (err) {
    if (err instanceof BackupPasswordError) return Response.json({ error: err.message, parola: true }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    throw err;
  }
  audit('yedek-yukle', name, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json({ ok: true });
});
