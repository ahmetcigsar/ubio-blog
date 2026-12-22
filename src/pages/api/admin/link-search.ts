// Düzenleyicideki bağlantı arama (⌘K ve [[): yayındaki yazılar ve sayfalar, sitedeki aramayla, ve İndirmeler'deki dosyalar.
// ?what=downloads yalnızca dosyaları verir ("Dosya ekle"); arama boşsa son değişenler gelir.
import type { APIRoute } from 'astro';
import { isLocale, path } from '../../../lib/i18n';
import { listPosts } from '../../../lib/server/content';
import { downloadTargets } from '../../../lib/server/download-usage';
import { downloadsOn } from '../../../lib/server/downloads';
import { search } from '../../../lib/server/search';

export const GET: APIRoute = ({ url }) => {
  const locale = url.searchParams.get('dil') ?? '';
  const q = url.searchParams.get('q') ?? '';
  const only = url.searchParams.get('what') === 'downloads';
  if (!isLocale(locale)) return Response.json({ items: [] });
  if (only) return Response.json({ items: downloadsOn() ? downloadTargets(locale, q, 30) : [], off: !downloadsOn() });
  // `son`: arama boşken en son yazılar (bülten düzenleyicisindeki yazı kartı).
  if (!q.trim() && url.searchParams.has('son'))
    return Response.json({ items: listPosts(locale, { limit: 8 }).map((r) => ({ kind: 'post' as const, title: r.tr.title, path: path(locale, 'posts', r.tr.slug), cover: null })) });
  if (q.trim().length < 2) return Response.json({ items: [] });
  const r = search(locale, q);
  const posts = r.posts.slice(0, 8).map(({ row }) => ({ kind: 'post' as const, title: row.tr.title, path: path(locale, 'posts', row.tr.slug), cover: null }));
  const pages = r.pages.slice(0, 4).map((p) => ({ kind: 'page' as const, title: p.title, path: p.path, cover: null }));
  return Response.json({ items: [...posts, ...pages, ...(downloadsOn() ? downloadTargets(locale, q, 6) : [])] });
};
