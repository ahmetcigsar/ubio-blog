// E-bülten önizlemesi ve deneme gönderimi.
// GET ?id=<yazı>&dil=<dil> yazı duyurusunun HTML'i; GET ?bulten=<gönderim>&dil=<dil> bülten ya da özetin HTML'i.
// POST { id, locale } yazı duyurusunu, POST { issue } bülteni yalnızca yöneticiye gönderir.
import type { APIRoute } from 'astro';
import { UserError } from '../../../lib/server/http';
import { announcementFor, issuePreview, sendTestAnnouncement, sendTestIssue } from '../../../lib/server/newsletter';
import { env } from '../../../lib/server/env';
import { mailReady } from '../../../lib/server/providers';
import { DEFAULT_LOCALE, language } from '../../../lib/i18n';

// Bilinmeyen dil kodu varsayılan dile düşer (önceki davranış).
const localeOf = (v: unknown) => (typeof v === 'string' && language(v) ? v : DEFAULT_LOCALE);
const idOf = (v: unknown) => {
  const id = Number(v);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const html = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const missing = (text: string) => new Response(text, { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export const GET: APIRoute = ({ url }) => {
  const locale = localeOf(url.searchParams.get('dil'));
  const issue = idOf(url.searchParams.get('bulten'));
  if (issue) {
    const mail = issuePreview(issue, locale);
    return mail ? html(mail.html) : missing('Gönderilecek içerik yok.');
  }
  const id = idOf(url.searchParams.get('id'));
  const mail = id ? announcementFor(id, locale) : null;
  return mail ? html(mail.html) : missing('Bu dilde kaydedilmiş bir metin yok. Önce yazıyı kaydedin.');
};

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { id?: unknown; locale?: unknown; issue?: unknown } | null;
  const issue = idOf(b?.issue);
  const id = idOf(b?.id);
  if (!issue && !id) return Response.json({ error: 'Yazı bulunamadı.' }, { status: 404 });
  try {
    const to = issue ? await sendTestIssue(issue) : await sendTestAnnouncement(id!, localeOf(b?.locale));
    // Geliştirmede e-posta kurulu değilse ileti sunucu günlüğüne yazılır.
    const logged = env.dev && !mailReady();
    return Response.json({ ok: true, message: logged ? 'Geliştirmede sunucu günlüğüne yazıldı' : `Deneme e-postası ${to} adresine gönderildi` });
  } catch (err) {
    // E-posta sağlayıcısının hatası panelde gösterilir (ayar sorunu çözülsün diye) ve günlüğe yazılır.
    console.error('[deneme e-postası]', err);
    return Response.json({ error: (err as Error).message || 'Deneme e-postası gönderilemedi.' }, { status: err instanceof UserError ? 400 : 502 });
  }
};
