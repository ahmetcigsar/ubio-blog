// Yapay zekâ yardımı: { action: 'translate', from, to, draft } ve { action: 'suggest', locale, draft }.
import type { APIRoute } from 'astro';
import { isLocale } from '../../../lib/i18n';
import { AiError, aiReady, cleanDraft, suggestFields, translateDraft } from '../../../lib/server/ai';
import { tagPool } from '../../../lib/server/admin';
import { siteIdentity } from '../../../lib/server/content';

export const POST: APIRoute = async ({ request }) => {
  if (!aiReady()) return Response.json({ error: 'Yapay zekâ yardımı kapalı: ANTHROPIC_API_KEY tanımlı değil.' }, { status: 503 });
  const b = (await request.json().catch(() => null)) as { action?: unknown; from?: unknown; to?: unknown; locale?: unknown; draft?: unknown } | null;
  const draft = cleanDraft(b?.draft);
  try {
    if (b?.action === 'translate' && typeof b.from === 'string' && typeof b.to === 'string' && isLocale(b.from) && isLocale(b.to) && b.from !== b.to) {
      if (!draft.title.trim() && !draft.body.trim()) return Response.json({ error: 'Kaynak dilde çevrilecek metin yok.' }, { status: 400 });
      return Response.json({ draft: await translateDraft(draft, b.from, b.to) });
    }
    if (b?.action === 'suggest' && typeof b.locale === 'string' && isLocale(b.locale)) {
      if (draft.body.trim().split(/\s+/).length < 30) return Response.json({ error: 'Öneri için önce biraz daha yazın (en az 30 kelime).' }, { status: 400 });
      return Response.json({ suggestions: await suggestFields(draft, b.locale, tagPool()[b.locale] ?? [], siteIdentity(b.locale).name) });
    }
    return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
  } catch (err) {
    if (err instanceof AiError) return Response.json({ error: err.message }, { status: 502 });
    console.error('[yz]', err);
    return Response.json({ error: 'İşlem yapılamadı.' }, { status: 500 });
  }
};
