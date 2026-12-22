// E-postanın tarayıcıdaki hâli ("Tarayıcıda görüntüle" bağlantısı). Adres imzalıdır; kişiye özel bağlantı taşımaz.
import type { APIRoute } from 'astro';
import { onlineView } from '../../../../lib/server/newsletter';

export const GET: APIRoute = ({ params }) => {
  const html = onlineView(params.key ?? '');
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' };
  return html ? new Response(html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }) : new Response(null, { status: 404, headers });
};
