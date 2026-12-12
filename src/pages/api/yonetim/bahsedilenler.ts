// Düzenleyicideki iç bağlantı önerileri: yazıda adı geçen ama bağlantısı verilmemiş kayıtlar (bkz. unlinkedMentions).
import type { APIRoute } from 'astro';
import { isLocale } from '../../../lib/i18n';
import { unlinkedMentions } from '../../../lib/server/media';

export const POST: APIRoute = async ({ request }) => {
  const { body, locale } = (await request.json().catch(() => ({}))) as { body?: unknown; locale?: unknown };
  if (typeof body !== 'string' || typeof locale !== 'string' || !isLocale(locale)) return Response.json({ items: [] });
  return Response.json({ items: unlinkedMentions(body.slice(0, 200_000), locale) });
};
