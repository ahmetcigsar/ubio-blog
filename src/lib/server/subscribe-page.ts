// Abonelik sayfasının (her dilde aynı) mantığı: istek, bot doğrulaması, onay ve çıkış.
import type { APIContext } from 'astro';
import { path } from '../i18n';
import { confirmSubscription, newsletterOn, subscribe, subscriberByToken, unsubscribe, validEmail } from './newsletter';
import { limitIp, rateLimit, verifyTurnstile } from './security';

export type SubscribeState = 'form' | 'verify' | 'pending' | 'confirm' | 'confirmed' | 'leave' | 'left' | 'invalid' | 'error' | 'limited';
export interface SubscribeView {
  state: SubscribeState;
  /** Onay ya da çıkış düğmesinin taşıyacağı belirteç. */
  token: string;
  /** Form yeniden çizilirken ziyaretçinin yazdığı adres. */
  email: string;
}

const HOUR = 60 * 60_000;
/** Saatte en fazla bu kadar abonelik isteği işlenir (tüm ziyaretçiler toplamı): form, başkalarının
 *  adreslerine toplu onay e-postası göndermek için kullanılamasın. */
const GLOBAL_PER_HOUR = 40;

export async function handleSubscribePage(ctx: Pick<APIContext, 'request' | 'url' | 'locals'>): Promise<SubscribeView | { redirect: string }> {
  const { locale, ip, admin } = ctx.locals;
  const self = path(locale, 'subscribe');
  const q = ctx.url.searchParams;
  const view = (state: SubscribeState, extra: Partial<SubscribeView> = {}): SubscribeView => ({ state, token: '', email: '', ...extra });

  if (ctx.request.method === 'POST') {
    const form = await ctx.request.formData();
    const intent = form.get('intent');
    const token = String(form.get('token') ?? '');
    // Tek tıkla çıkış (RFC 8058): e-posta istemcisi, List-Unsubscribe adresine bu alanla POST gönderir.
    if (form.get('List-Unsubscribe') === 'One-Click') return view(unsubscribe(q.get('cik') ?? '') ? 'left' : 'invalid');
    if (intent === 'cik') return view(unsubscribe(token) ? 'left' : 'invalid');
    if (intent === 'onay') return view(confirmSubscription(token) ? 'confirmed' : 'invalid');
    // Görünmez alanı dolduran bot: başarılı sansın.
    if (String(form.get('website') ?? '').trim()) return { redirect: `${self}?durum=bekliyor` };
    if (!newsletterOn()) return view('form');

    const email = String(form.get('email') ?? '').trim().slice(0, 200);
    if (!validEmail(email)) return view('error', { email });
    if (!limitIp('abone', ip, 10, HOUR)) return view('limited', { email });
    // Alt bilgideki kısa formda doğrulama kutusu yoktur (her sayfaya Turnstile yüklenmesin diye);
    // oradan gelen istek bu sayfada, adres dolu olarak, doğrulamayla tamamlanır.
    if (!admin && !(await verifyTurnstile(form.get('cf-turnstile-response'), ip))) return view('verify', { email });
    if (!rateLimit('abone:genel', GLOBAL_PER_HOUR, HOUR)) return view('limited', { email });
    try {
      if (await subscribe(email, locale)) return { redirect: `${self}?durum=bekliyor` };
    } catch (err) {
      console.error('[subscription] the confirmation email could not be sent:', err);
    }
    return view('error', { email });
  }

  if (q.has('onay')) {
    // Onay bir düğmeyle tamamlanır: e-posta tarayıcılarının bağlantıyı önceden açması aboneliği başlatmasın.
    const token = q.get('onay') ?? '';
    const s = subscriberByToken(token);
    return view(!s ? 'invalid' : s.confirmedAt ? 'confirmed' : 'confirm', { token });
  }
  if (q.has('cik')) {
    // Çıkış da aynı nedenle bir düğmeyle onaylanır.
    const token = q.get('cik') ?? '';
    return view(subscriberByToken(token) ? 'leave' : 'invalid', { token });
  }
  return view(q.get('durum') === 'bekliyor' ? 'pending' : 'form');
}
