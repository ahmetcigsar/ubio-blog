// Yazı şablonları (yeni yazıya ya da "/" menüsünden eklenen hazır metinler): liste, kaydet, sil.
import type { APIRoute } from 'astro';
import { FormError } from '../../../lib/server/admin';
import { deleteTemplate, listTemplates, saveTemplate } from '../../../lib/server/posts';

export const GET: APIRoute = () => Response.json({ items: listTemplates() });

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { name?: unknown; body?: unknown } | null;
  try {
    return Response.json({ items: saveTemplate(b?.name, b?.body) });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
};

export const DELETE: APIRoute = ({ url }) => Response.json({ items: deleteTemplate(url.searchParams.get('id')) });
