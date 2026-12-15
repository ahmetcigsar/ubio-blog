// Panel metinlerinin sözlüğü. Giriş sayfası da kullandığı için oturumsuz açılır; içeriği yalnızca arayüz metinleridir.
// Adres içeriğin özetini taşır (?v=), bu yüzden kalıcı olarak önbelleğe alınır (bkz. middleware).
import type { APIRoute } from 'astro';
import { hasPanelText, panelTextScript } from '../../../../lib/server/panel-locale';

export const GET: APIRoute = ({ params, url }) => {
  if (!hasPanelText(params.locale)) return new Response('Not found', { status: 404 });
  const { body, version } = panelTextScript(params.locale);
  const fresh = url.searchParams.get('v') === version;
  return new Response(body, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': fresh ? 'public, max-age=31536000, immutable' : 'no-store' } });
};
