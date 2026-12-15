// Bakım modu: bakım sayfasının şablonu, tahmini dönüşü ve dile göre başlığı ile notu (JSON).
// Açmak/kapatmak modül anahtarıyla (/api/admin/module) yapılır.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { setSetting } from '../../../lib/server/content';
import { maintenancePage, saveMaintenancePage } from '../../../lib/server/site-settings';
import { adminLanguages, settingKey } from '../../../lib/i18n';
import { MAINTENANCE_LIMITS, normalizeMaintenance } from '../../../lib/maintenance';

/** { page: { template, accent, …, ctaUrl }, texts: { tr: { head, text, cta }, en: { … } } } */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = (await request.json().catch(() => null)) as { page?: unknown; texts?: unknown } | null;
  if (!body) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  const page = normalizeMaintenance(body.page, maintenancePage());
  saveMaintenancePage(page);
  const texts = body.texts && typeof body.texts === 'object' ? (body.texts as Record<string, { head?: unknown; text?: unknown; cta?: unknown }>) : {};
  for (const { code } of adminLanguages()) {
    const t = texts[code];
    if (!t || typeof t !== 'object') continue;
    if (typeof t.head === 'string') setSetting(settingKey('maintenanceHead', code), t.head.trim().slice(0, MAINTENANCE_LIMITS.head));
    if (typeof t.text === 'string') setSetting(settingKey('maintenance', code), t.text.trim().slice(0, MAINTENANCE_LIMITS.text));
    if (typeof t.cta === 'string') setSetting(settingKey('maintenanceCta', code), t.cta.trim().slice(0, MAINTENANCE_LIMITS.cta));
  }
  audit('modul-ayar', pt('Maintenance mode'), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json({ page });
};
