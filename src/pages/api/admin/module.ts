// Modüller: aç/kapat ve ayarları kaydet (JSON). Yanıt güncel modül listesini taşır.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { ModuleError, moduleRows, saveModule } from '../../../lib/server/modules';
import { seoChanged } from '../../../lib/server/seo-config';

/** { key: 'review', enabled?: boolean, settings?: { ratings: true, … } } */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = (await request.json().catch(() => null)) as { key?: unknown; enabled?: unknown; settings?: unknown } | null;
  if (!body) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  try {
    const { def, before, after } = saveModule(body.key, { enabled: body.enabled, settings: body.settings });
    // SEO ayarlarına bağlı önbellekler (markdown çıktısı) modül açılıp kapanınca da tazelenir.
    if (def.key === 'seo') seoChanged();
    const action = before.enabled !== after.enabled ? (after.enabled ? 'modul-ac' : 'modul-kapat') : 'modul-ayar';
    audit(action, def.title, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return Response.json({ modules: moduleRows() });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[modul]', err);
    return Response.json({ error: pt('The module could not be saved.') }, { status: 500 });
  }
};
