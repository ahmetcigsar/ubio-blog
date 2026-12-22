// Bülten arşivinin RSS akışı (E-bülten modülünde arşiv açıksa).
import type { APIRoute } from 'astro';
import { newsletterRssResponse } from '../../lib/server/rss';

export const GET: APIRoute = ({ locals }) => newsletterRssResponse(locals.locale) ?? new Response(null, { status: 404 });
