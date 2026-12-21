// Düzenleyicideki bağlantı arama (⌘K ve [[): yayındaki yazılar, sitedeki aramayla.
import type { APIRoute } from 'astro';
import { isLocale, path } from '../../../lib/i18n';
import { search } from '../../../lib/server/search';

export const GET: APIRoute = ({ url }) => {
  const locale = url.searchParams.get('dil') ?? '';
  const q = url.searchParams.get('q') ?? '';
  if (!isLocale(locale) || q.trim().length < 2) return Response.json({ items: [] });
  const r = search(locale, q);
  const posts = r.posts.slice(0, 8).map(({ row }) => ({ kind: 'post' as const, title: row.tr.title, path: path(locale, 'posts', row.tr.slug), cover: null }));
  return Response.json({ items: posts });
};
