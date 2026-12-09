import type { APIRoute } from 'astro';
import { passkeyRegisterOptions } from '../../../../lib/server/auth';

export const POST: APIRoute = async ({ cookies }) => Response.json(await passkeyRegisterOptions(cookies));
