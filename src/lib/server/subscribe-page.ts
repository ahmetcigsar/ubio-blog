// Abonelik sayfasının (her dilde aynı) mantığı: istek, bot doğrulaması, onay, çıkış, tercihler ve adres değişikliği.
import type { APIContext } from 'astro';
import { locales, path, t, type Locale } from '../i18n';
import { displayName } from '../locale';
import {
  confirmEmailChange, confirmSubscription, formSource, isActive, newsletterMode, newsletterOn, newsletterSettings, pendingEmailChange, requestEmailChange, savePreferences, subscribe, subscriberByToken,
  unsubscribe, validEmail, type Frequency, type Subscriber,
} from './newsletter';
import { listPostCategories, postCategoryTitle } from './post-categories';
import { captchaConfig } from './providers';
import { limitIp, postedForm, rateLimit, verifyTurnstile } from './security';

export type SubscribeState =
  | 'form' | 'verify' | 'pending' | 'confirm' | 'confirmed' | 'leave' | 'left' | 'invalid' | 'error' | 'limited'
  /** Tercihler: form, kaydedildi, adres değişikliği istendi ya da istenemedi; yeni adresin onayı. */
  | 'prefs' | 'saved' | 'address-sent' | 'address-same' | 'address-error' | 'address-limited' | 'address' | 'address-done';
export interface Preferences {
  email: string;
  frequency: Exclude<Frequency, 'default'>;
  categories: { id: number; title: string; on: boolean }[];
  locale: Locale;
  languages: { code: Locale; name: string }[];
}
export interface SubscribeView {
  state: SubscribeState;
  /** Onay, çıkış ya da tercih formunun taşıyacağı belirteç. */
  token: string;
  /** Form yeniden çizilirken ziyaretçinin yazdığı adres; adres onayında yeni adres. */
  email: string;
  prefs?: Preferences;
}

const HOUR = 60 * 60_000;
/** Saatte en fazla bu kadar abonelik isteği işlenir (tüm ziyaretçiler toplamı): form, başkalarının adreslerine toplu
 *  onay e-postası göndermek için kullanılamasın. Sınır Modüller → E-bülten'den değişir. */
const globalPerHour = () => Number(newsletterSettings().signupsPerHour) || 40;

function preferencesOf(s: Subscriber, locale: Locale): Preferences {
  return {
    email: s.email,
    frequency: s.frequency === 'default' ? newsletterMode() : s.frequency,
    categories: listPostCategories().map((c) => ({ id: c.id, title: postCategoryTitle(c, locale), on: s.categories.includes(c.id) })),
    locale: s.locale,
    languages: locales().map((code) => ({ code, name: displayName(code, code) })),
  };
}

export async function handleSubscribePage(ctx: Pick<APIContext, 'request' | 'url' | 'locals'>): Promise<SubscribeView | { redirect: string }> {
  const { locale, ip, admin } = ctx.locals;
  const self = path(locale, 'subscribe');
  const q = ctx.url.searchParams;
  const view = (state: SubscribeState, extra: Partial<SubscribeView> = {}): SubscribeView => ({ state, token: '', email: '', ...extra });
  const prefs = (state: SubscribeState, token: string, extra: Partial<SubscribeView> = {}) => {
    const s = subscriberByToken(token);
    if (!s) return view('invalid');
    // Aboneliğini henüz onaylamamış (ya da gönderimi durmuş) kişi önce onaylar.
    if (!isActive(s)) return view('confirm', { token });
    return view(state, { token, prefs: preferencesOf(s, locale), ...extra });
  };
  /** Çıkış bağlantısının geldiği gönderim (yalnızca o gönderimin "ayrılan" sayısı için). */
  const issue = Number(q.get('b')) || 0;

  if (ctx.request.method === 'POST') {
    const form = await postedForm(ctx.request);
    const intent = form.get('intent');
    const token = String(form.get('token') ?? '');
    // Tek tıkla çıkış (RFC 8058): e-posta istemcisi, List-Unsubscribe adresine bu alanla POST gönderir.
    if (form.get('List-Unsubscribe') === 'One-Click') return view(unsubscribe(q.get('cik') ?? '', issue) ? 'left' : 'invalid');
    if (intent === 'cik') return view(unsubscribe(token, issue) ? 'left' : 'invalid');
    if (intent === 'onay') return view(confirmSubscription(token) ? 'confirmed' : 'invalid');
    if (intent === 'adres-onay') return view(confirmEmailChange(token) ? 'address-done' : 'invalid');
    if (intent === 'tercih') {
      const ok = savePreferences(token, { frequency: form.get('frequency'), categories: form.getAll('categories'), locale: form.get('locale') });
      return ok ? prefs('saved', token) : view('invalid');
    }
    if (intent === 'adres') {
      const email = String(form.get('email') ?? '').trim().slice(0, 200);
      if (!limitIp('abone-adres', ip, 10, HOUR)) return prefs('address-limited', token, { email });
      try {
        const out = await requestEmailChange(token, email);
        if (out === 'missing') return view('invalid');
        return prefs(out === 'sent' ? 'address-sent' : out === 'same' ? 'address-same' : out === 'limited' ? 'address-limited' : 'address-error', token, { email: out === 'sent' ? '' : email });
      } catch (err) {
        console.error('[subscription] the address change email could not be sent:', err);
        return prefs('address-error', token, { email });
      }
    }
    // Görünmez alanı dolduran bot: başarılı sansın.
    if (String(form.get('website') ?? '').trim()) return { redirect: `${self}?durum=bekliyor` };
    if (!newsletterOn()) return view('form');

    const email = String(form.get('email') ?? '').trim().slice(0, 200);
    if (!validEmail(email)) return view('error', { email });
    if (!limitIp('abone', ip, 10, HOUR)) return view('limited', { email });
    // Alt bilgideki kısa formda doğrulama kutusu yoktur (her sayfaya Turnstile yüklenmesin diye); oradan gelen istek
    // doğrulamayı ya olduğu yerde (betikle, bkz. components/Subscribe) ya da bu sayfada tamamlar.
    if (!admin && !(await verifyTurnstile(form.get('cf-turnstile-response'), ip))) return view('verify', { email });
    if (!rateLimit('abone:genel', globalPerHour(), HOUR)) return view('limited', { email });
    try {
      if (await subscribe(email, locale, { source: formSource(form.get('kaynak')) })) return { redirect: `${self}?durum=bekliyor` };
    } catch (err) {
      console.error('[subscription] the confirmation email could not be sent:', err);
    }
    return view('error', { email });
  }

  if (q.has('onay')) {
    // Onay bir düğmeyle tamamlanır: e-posta tarayıcılarının bağlantıyı önceden açması aboneliği başlatmasın.
    const token = q.get('onay') ?? '';
    const s = subscriberByToken(token);
    return view(!s ? 'invalid' : isActive(s) ? 'confirmed' : 'confirm', { token });
  }
  if (q.has('cik')) {
    // Çıkış da aynı nedenle bir düğmeyle onaylanır.
    const token = q.get('cik') ?? '';
    return view(subscriberByToken(token) ? 'leave' : 'invalid', { token });
  }
  if (q.has('tercih')) return prefs('prefs', q.get('tercih') ?? '');
  if (q.has('adres')) {
    const token = q.get('adres') ?? '';
    const email = pendingEmailChange(token);
    return email ? view('address', { token, email }) : view('invalid');
  }
  return view(q.get('durum') === 'bekliyor' ? 'pending' : 'form');
}

/** Durumun ziyaretçiye söylenen metni. */
export function subscribeMessage(state: SubscribeState, locale: Locale): string | null {
  const d = t(locale);
  const all: Partial<Record<SubscribeState, string>> = {
    verify: d.subscribeVerify, pending: d.subscribePending, confirmed: d.subscribeConfirmed, left: d.unsubscribed, invalid: d.subscribeInvalid, error: d.subscribeError, limited: d.rateLimited,
    saved: d.prefs.saved, 'address-sent': d.prefs.addressSent, 'address-same': d.prefs.addressSame, 'address-error': d.subscribeError, 'address-limited': d.rateLimited, 'address-done': d.prefs.addressDone,
  };
  return all[state] ?? null;
}
export const isBadState = (state: SubscribeState) => ['invalid', 'error', 'limited', 'address-error', 'address-limited'].includes(state);

/** Formu sayfadan ayrılmadan gönderen betiğin aldığı yanıt. */
export function subscribeJson(out: SubscribeView | { redirect: string }, locale: Locale) {
  const state: SubscribeState = 'redirect' in out ? 'pending' : out.state;
  return Response.json(
    { state, message: subscribeMessage(state, locale) ?? t(locale).subscribeOff, bad: isBadState(state), ...(state === 'verify' ? { siteKey: captchaConfig().siteKey || null } : {}) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
