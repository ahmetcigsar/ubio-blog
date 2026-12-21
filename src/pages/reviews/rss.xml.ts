// İncelemelerin RSS akışı (Reviews modülü): bütün incelemeler.
import type { APIRoute } from 'astro';
import { reviewsRssResponse } from '../../lib/server/rss';

export const GET: APIRoute = ({ locals }) => reviewsRssResponse(locals.locale) ?? new Response(null, { status: 404 });
