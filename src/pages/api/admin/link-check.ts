// Sayfa düzenleyicisi kendini eksi kimlikle bildirir (bkz. lib/server/link-check).
// Yayımlamadan önce düzenleyicideki (henüz kaydedilmemiş olabilir) metnin site içi bağlantılarını denetler.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { checkBodyLinks } from '../../../lib/server/link-check';

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { id?: unknown; bodies?: unknown } | null;
  const id = Number(b?.id);
  const bodies = (Array.isArray(b?.bodies) ? b.bodies : [])
    .map((x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {}))
    .filter((x) => typeof x.locale === 'string' && typeof x.body === 'string')
    .map((x) => ({ locale: (x.locale as string).slice(0, 12), body: (x.body as string).slice(0, 300_000) }));
  try {
    return Response.json({ issues: await checkBodyLinks(Number.isInteger(id) && id ? id : null, bodies) });
  } catch (err) {
    console.error('[link check]', err);
    return Response.json({ error: pt('The links could not be checked.') }, { status: 500 });
  }
};
