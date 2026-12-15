// Diller: ekle (POST), güncelle ya da sırala (PATCH), çevirileri kaydet (PUT), sil (DELETE).
// Her yanıt güncel dil listesini taşır.
import { panelLocale, pt } from '../../../lib/pt';
import { displayName } from '../../../lib/locale';
import { UserError } from '../../../lib/server/http';
import { savePanelLocale } from '../../../lib/server/panel-locale';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { addLanguage, changeDefaultLanguage, deleteLanguage, LanguageError, languageRows, reorderLanguages, saveMessages, updateLanguage } from '../../../lib/server/languages';

const fail = (err: unknown) => {
  if (err instanceof LanguageError || err instanceof UserError) return Response.json({ error: err.message }, { status: 400 });
  console.error('[languages]', err);
  return Response.json({ error: pt('The language could not be saved.') }, { status: 500 });
};
const who = (request: Request, ip: string) => ({ ip, userAgent: request.headers.get('user-agent') });
const json = async (request: Request) => ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

/** { code, name?, dir? } */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const code = addLanguage(await json(request));
    audit('dil-kaydet', pt('{code} added', { code }), who(request, locals.ip));
    return Response.json({ code, languages: languageRows() });
  } catch (err) {
    return fail(err);
  }
};

/** { code, name?, dir?, enabled? } · { order: [kodlar] } · { default: kod } (sitenin varsayılan dili) · { panel: kod } (panelin dili) */
export const PATCH: APIRoute = async ({ request, locals }) => {
  const b = await json(request);
  try {
    if ('panel' in b) {
      savePanelLocale(b.panel);
      audit('dil-kaydet', pt('Panel language: {name}', { name: displayName(panelLocale()) }), who(request, locals.ip));
    } else if (typeof b.default === 'string') {
      const row = changeDefaultLanguage(b.default);
      audit('dil-kaydet', pt('Default language: {name} ({code})', { name: row.name, code: row.code }), who(request, locals.ip));
    } else if (Array.isArray(b.order)) reorderLanguages(b.order);
    else {
      updateLanguage(String(b.code ?? ''), b);
      if (typeof b.enabled === 'boolean') audit('dil-kaydet', `${b.code} ${b.enabled ? pt('switched on') : pt('switched off')}`, who(request, locals.ip));
    }
    return Response.json({ languages: languageRows() });
  } catch (err) {
    return fail(err);
  }
};

/** { code, messages: { "nav.posts": "Beiträge", … } } */
export const PUT: APIRoute = async ({ request, locals }) => {
  const b = await json(request);
  try {
    const result = saveMessages(String(b.code ?? ''), b.messages);
    audit('dil-kaydet', pt('{code} translations', { code: String(b.code) }), who(request, locals.ip));
    return Response.json({ ...result, languages: languageRows() });
  } catch (err) {
    return fail(err);
  }
};

export const DELETE: APIRoute = ({ url, request, locals }) => {
  try {
    const row = deleteLanguage(url.searchParams.get('code') ?? '');
    if (!row) return Response.json({ error: pt('Language not found.') }, { status: 404 });
    audit('dil-sil', `${row.name} (${row.code})`, who(request, locals.ip));
    return Response.json({ languages: languageRows() });
  } catch (err) {
    return fail(err);
  }
};
