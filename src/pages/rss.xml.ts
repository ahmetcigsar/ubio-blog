import type { APIRoute } from 'astro';
import { rssResponse } from '../lib/server/rss';
// /rss.xml · /en/rss.xml · /de/rss.xml (dil ön eki middleware'de çözülür)
export const GET: APIRoute = ({ locals }) => rssResponse(locals.locale)!;
