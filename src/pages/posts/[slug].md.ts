// /yazilar/x.md (/en/posts/x.md): yazının yapay zekâ asistanları için Markdown sürümü (bkz. lib/server/llms).
// Kendisi dizine girmez; asıl adres HTML sayfasıdır (Link: rel="canonical").
import type { APIRoute } from 'astro';
import { path } from '../../lib/i18n';
import { internalSegment } from '../../lib/site-paths';
import { env } from '../../lib/server/env';
import { postMarkdown } from '../../lib/server/llms';

export const GET: APIRoute = ({ locals }) => {
  const slug = internalSegment(locals.internal, 1).replace(/\.md$/, '');
  const body = postMarkdown(locals.locale, slug);
  if (body === null) return new Response('Bulunamadı.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400',
      'X-Robots-Tag': 'noindex',
      Link: `<${env.siteUrl}${path(locals.locale, 'posts', slug)}>; rel="canonical"`,
    },
  });
};
