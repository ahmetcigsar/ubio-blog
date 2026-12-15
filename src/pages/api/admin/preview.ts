// Düzenleyicideki canlı önizleme: sitedeki Markdown işleyicisinin aynısı, aynı görsel boyutlarıyla.
import type { APIRoute } from 'astro';
import { isLocale } from '../../../lib/i18n';
import { renderMarkdown } from '../../../lib/server/markdown';

export const POST: APIRoute = async ({ request }) => {
  const { body, locale } = (await request.json().catch(() => ({}))) as { body?: unknown; locale?: unknown };
  const src = typeof body === 'string' ? body.slice(0, 200_000) : '';
  // Dil, dipnot ve not kutusu başlıklarının dilini belirler.
  return Response.json({ html: renderMarkdown(src, { locale: typeof locale === 'string' && isLocale(locale) ? locale : undefined }) });
};
