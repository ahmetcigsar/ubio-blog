// Etiket yönetimi: { action: 'rename', locale, from, to } (aynı ad varsa birleştirir) ve { action: 'delete', locale, tag }.
import type { APIRoute } from 'astro';
import { FormError } from '../../../lib/server/admin';
import { deleteTag, renameTag } from '../../../lib/server/posts';

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { action?: unknown; locale?: unknown; from?: unknown; to?: unknown; tag?: unknown } | null;
  try {
    if (b?.action === 'rename') return Response.json({ changed: renameTag(b.locale, b.from, b.to) });
    if (b?.action === 'delete') return Response.json({ changed: deleteTag(b.locale, b.tag) });
    return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[etiket]', err);
    return Response.json({ error: 'İşlem yapılamadı.' }, { status: 500 });
  }
};
