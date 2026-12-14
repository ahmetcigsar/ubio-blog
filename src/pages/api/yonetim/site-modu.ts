// Sitenin erişim durumu (Özet'teki durum düğmesi): { mode: 'open' | 'maintenance' | 'password' }.
// Parola burada belirlenmez; parolalı moda geçmek için Site → Yayın'da önceden bir parola kaydedilmiş olmalı.
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { getSettings, setSetting } from '../../../lib/server/content';
import { siteMode, type SiteMode } from '../../../lib/server/site-settings';

const LABEL: Record<SiteMode, string> = { open: 'Açık', maintenance: 'Bakımda', password: 'Parolalı' };

export const POST: APIRoute = async ({ request, locals }) => {
  const b = (await request.json().catch(() => null)) as { mode?: unknown } | null;
  const mode = (Object.keys(LABEL) as SiteMode[]).find((m) => m === b?.mode);
  if (!mode) return Response.json({ error: 'Geçersiz durum.' }, { status: 400 });
  if (mode === 'password' && !getSettings().sitePassword) {
    return Response.json({ error: 'Önce Site → Yayın bölümünde bir site parolası belirleyin.' }, { status: 400 });
  }
  if (siteMode() !== mode) {
    setSetting('siteMode', mode);
    audit('site-modu', LABEL[mode], { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  }
  return Response.json({ mode });
};
