import type { APIRoute } from 'astro';
import { firstPasskeyInSetup } from '../../../../lib/server/setup';
import { passkeyRegisterOptions, reauthRequired } from '../../../../lib/server/auth';

// Yeni passkey, ele geçirilmiş bir oturumun kalıcı erişimi olmasın diye yalnızca taze doğrulanmış oturumla eklenir.
export const POST: APIRoute = async ({ cookies }) => (firstPasskeyInSetup() ? null : reauthRequired(cookies)) ?? Response.json(await passkeyRegisterOptions(cookies));
