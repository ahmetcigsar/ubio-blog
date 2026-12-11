// Yeni yazı duyurusu: GET ?id=<yazı>&dil=<dil kodu> e-postanın HTML önizlemesi; POST { id, locale } yöneticiye deneme gönderimi.
import type { APIRoute } from 'astro';
import { announcementFor, sendTestAnnouncement } from '../../../lib/server/newsletter';
import { env } from '../../../lib/server/env';
import { DEFAULT_LOCALE, language } from '../../../lib/i18n';

// Bilinmeyen dil kodu varsayılan dile düşer (önceki davranış).
const localeOf = (v: unknown) => (typeof v === 'string' && language(v) ? v : DEFAULT_LOCALE);
const idOf = (v: unknown) => {
  const id = Number(v);
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const GET: APIRoute = ({ url }) => {
  const id = idOf(url.searchParams.get('id'));
  const mail = id ? announcementFor(id, localeOf(url.searchParams.get('dil'))) : null;
  if (!mail) return new Response('Bu dilde kaydedilmiş bir metin yok. Önce yazıyı kaydedin.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(mail.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { id?: unknown; locale?: unknown } | null;
  const id = idOf(b?.id);
  if (!id) return Response.json({ error: 'Yazı bulunamadı.' }, { status: 404 });
  try {
    const to = await sendTestAnnouncement(id, localeOf(b?.locale));
    // Geliştirmede e-posta kurulu değilse ileti sunucu günlüğüne yazılır.
    const logged = env.dev && !(env.email.token && env.email.from);
    return Response.json({ ok: true, message: logged ? 'Geliştirmede sunucu günlüğüne yazıldı' : `Deneme e-postası ${to} adresine gönderildi` });
  } catch (err) {
    return Response.json({ error: (err as Error).message || 'Deneme e-postası gönderilemedi.' }, { status: 400 });
  }
};
