// Düzenleyicideki canlı önizleme: sitedeki Markdown işleyicisinin aynısı, aynı görsel boyutlarıyla.
import type { APIRoute } from 'astro';
import { renderMarkdown } from '../../../lib/server/markdown';

export const POST: APIRoute = async ({ request }) => {
  const { body } = (await request.json().catch(() => ({}))) as { body?: unknown };
  const src = typeof body === 'string' ? body.slice(0, 200_000) : '';
  return Response.json({ html: renderMarkdown(src) });
};
