// Etiketin RSS akışı: yalnızca o etiketteki yazılar, tam metin.
import type { APIRoute } from 'astro';
import { rssResponse } from '../../../../../lib/server/rss';

export const GET: APIRoute = ({ params }) => rssResponse('en', params.tag ?? '') ?? new Response(null, { status: 404 });
