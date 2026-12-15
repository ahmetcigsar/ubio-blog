// Sitenin erişim durumu (Özet'teki durum düğmesi): { mode: 'open' | 'maintenance' | 'password' }.
// Parola burada belirlenmez; parolalı moda geçmek için Site → Yayın'da önceden bir parola kaydedilmiş olmalı.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { getSettings } from '../../../lib/server/content';
import { setSiteMode, siteMode, type SiteMode } from '../../../lib/server/site-settings';

const LABEL: Record<SiteMode, string> = { get open() { return pt('Open ##status'); }, get maintenance() { return pt('In maintenance'); }, get password() { return pt('Password protected'); } };

export const POST: APIRoute = async ({ request, locals }) => {
  const b = (await request.json().catch(() => null)) as { mode?: unknown } | null;
  const mode = (Object.keys(LABEL) as SiteMode[]).find((m) => m === b?.mode);
  if (!mode) return Response.json({ error: pt('Invalid status.') }, { status: 400 });
  if (mode === 'password' && !getSettings().sitePassword) {
    return Response.json({ error: pt('Set a site password under Site → Publishing first.') }, { status: 400 });
  }
  if (siteMode() !== mode) {
    setSiteMode(mode);
    audit('site-modu', LABEL[mode], { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  }
  return Response.json({ mode });
};
