// Webmention alıcısı (E-bülten gibi Modüller'den açılır). Gönderen site source ve target alanlarını form olarak
// yollar; doğrulama arka planda yapılır ve 202 döner (bkz. lib/server/webmention).
import type { APIRoute } from 'astro';
import { acceptWebmention } from '../../lib/server/webmention';

export const POST: APIRoute = async ({ request, locals }) => {
  const form = await request.formData().catch(() => null);
  const source = String(form?.get('source') ?? '').trim();
  const target = String(form?.get('target') ?? '').trim();
  const out = acceptWebmention(source, target, locals.ip);
  const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' };
  return out.ok ? new Response('Accepted', { status: 202, headers }) : new Response(out.error, { status: out.status, headers });
};
