// Bakım modunun önizleme bağlantısı: { on: true } yeni bağlantı oluşturur (varsa eskisini geçersiz kılar),
// { on: false } kapatır. Yanıt: { url } (kapalıyken null).
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { maintenanceLinkUrl, setMaintenanceLink } from '../../../lib/server/site-settings';

export const POST: APIRoute = async ({ request, locals }) => {
  const body = (await request.json().catch(() => null)) as { on?: unknown } | null;
  if (typeof body?.on !== 'boolean') return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
  const key = setMaintenanceLink(body.on);
  audit('modul-ayar', `Bakım modu · önizleme bağlantısı ${body.on ? 'oluşturuldu' : 'kapatıldı'}`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json({ url: maintenanceLinkUrl(key) });
};
