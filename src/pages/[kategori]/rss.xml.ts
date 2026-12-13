import type { APIRoute } from 'astro';
import { categoryBySlug } from '../../lib/server/categories';
import { logRssResponse } from '../../lib/server/rss';
// Tek kategorinin kayıt akışı: /kitaplar/rss.xml · /en/books/rss.xml (dil ön eki middleware'de çözülür).
export const GET: APIRoute = ({ params, locals, rewrite }) => {
  const category = categoryBySlug(locals.locale, params.kategori ?? '');
  return category && !category.hidden ? logRssResponse(locals.locale, category) : rewrite('/404');
};
