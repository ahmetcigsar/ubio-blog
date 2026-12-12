// /llms.txt: yapay zekâ asistanları için sitenin özeti (bkz. lib/server/llms). SEO → Dizin'den kapatılabilir.
import { llmsTxt } from '../lib/server/llms';

export const GET = () => {
  const body = llmsTxt();
  if (body === null) return new Response('Bulunamadı.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' } });
};
