// Modüller: aç/kapat, ayarları kaydet, varsayılana dön ve modüle özgü eylemler (JSON). Yanıt güncel modül listesini taşır.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { UserError } from '../../../lib/server/http';
import { adminLanguages } from '../../../lib/i18n';
import { moduleExtras, moduleViews } from '../../../lib/server/module-info';
import { ModuleError, saveModule } from '../../../lib/server/modules';
import { sendTestWelcome } from '../../../lib/server/newsletter';
import { emit } from '../../../lib/server/outbox';
import { setBlocked } from '../../../lib/server/spam';

interface Body { key?: unknown; enabled?: unknown; settings?: unknown; reset?: unknown; action?: unknown; value?: unknown }

/** Ayar olmayan işler: { key: 'comments', action: 'unblock', value: '<özet>' }, { key: 'newsletter', action: 'test-welcome', value: 'tr' }. */
async function act(body: Body): Promise<string | null> {
  if (body.key === 'comments' && body.action === 'unblock' && typeof body.value === 'string') {
    setBlocked(body.value, false);
    return pt('The source was unblocked.');
  }
  if (body.key === 'newsletter' && body.action === 'test-welcome') {
    const language = adminLanguages().find((l) => l.code === body.value);
    if (!language) throw new ModuleError(pt('Language not found.'));
    return pt('The test was sent to {email}.', { email: await sendTestWelcome(language.code) });
  }
  return null;
}

/** { key: 'review', enabled?: boolean, settings?: { ratings: true, … }, reset?: true } */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  const meta = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  try {
    if (body.action !== undefined) {
      const done = await act(body);
      if (done === null) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
      return Response.json({ modules: moduleViews(), extras: moduleExtras(body.key as never), done });
    }
    const { def, before, after } = saveModule(body.key, body);
    const toggled = before.enabled !== after.enabled;
    audit(toggled ? (after.enabled ? 'modul-ac' : 'modul-kapat') : 'modul-ayar', def.title, meta);
    if (toggled) emit('module.changed', { module: def.key, enabled: after.enabled });
    return Response.json({ modules: moduleViews() });
  } catch (err) {
    if (err instanceof UserError) return Response.json({ error: err.message }, { status: err.status });
    console.error('[modul]', err);
    return Response.json({ error: pt('The module could not be saved.') }, { status: 500 });
  }
};
