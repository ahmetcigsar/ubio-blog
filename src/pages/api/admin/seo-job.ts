// SEO işlerinin durumu: panel, süren bir iş bitene kadar bunu sorar (bkz. lib/server/seo-jobs).
import type { APIRoute } from 'astro';
import { jobStates } from '../../../lib/server/seo-jobs';

export const GET: APIRoute = () => Response.json(jobStates(), { headers: { 'Cache-Control': 'no-store' } });
