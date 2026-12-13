// Düzenleyicideki bağlantı arama (⌘K, [[ ve "Kayıt göm"): yayındaki yazılar ve kayıtlar, sitedeki aramayla.
import type { APIRoute } from 'astro';
import { isLocale, path } from '../../../lib/i18n';
import { mediaTitle } from '../../../lib/format';
import { imageUrl } from '../../../lib/server/images';
import { mediaPath } from '../../../lib/server/media';
import { search } from '../../../lib/server/search';

export const GET: APIRoute = ({ url }) => {
  const locale = url.searchParams.get('dil') ?? '';
  const q = url.searchParams.get('q') ?? '';
  if (!isLocale(locale) || q.trim().length < 2) return Response.json({ items: [] });
  const r = search(locale, q);
  const posts = r.posts.slice(0, 8).map(({ row }) => ({ kind: 'post' as const, title: row.tr.title, path: path(locale, 'posts', row.tr.slug), cover: null }));
  // Görsel, "Bir kayıt hakkında yaz"da yazının kapağı olarak da kullanılır.
  const media = r.media.slice(0, 10).map((m) => ({
    kind: 'media' as const,
    title: mediaTitle(m.item, locale),
    path: mediaPath(locale, m.item),
    cover: m.image ? imageUrl(m.image, 120) : null,
    image: m.image ? { id: m.image.id, url: imageUrl(m.image, 960), alt: m.image.alt ?? mediaTitle(m.item, locale) } : null,
  }));
  return Response.json({ items: [...posts, ...media] });
};
