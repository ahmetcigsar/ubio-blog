import { adm } from '../../lib/admin-path';
import type { APIRoute } from 'astro';
import { destroySession } from '../../lib/server/auth';
import { audit } from '../../lib/server/audit';

export const POST: APIRoute = ({ cookies, redirect, locals, request }) => {
  audit('cikis', null, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  destroySession(cookies);
  return redirect(adm('/login'), 303);
};
