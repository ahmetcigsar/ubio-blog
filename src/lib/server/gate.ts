// Bakım modu (Modüller → Bakım modu) ve parolalı site (Site → Yayın). Yönetici oturumu her zaman siteyi görür; panel, giriş sayfası,
// simgeler ve sağlık denetimi kapıdan muaftır. Bakımda 503 (arama motorları sayfaları dizinden düşürmez),
// parolalı sitede 401 döner.
import type { APIContext } from 'astro';
import { dirOf, localSetting, path, t, type Locale } from '../i18n';
import { getSettings, siteName } from './content';
import { loginLimitIp } from './auth-state';
import { safeEqual } from './security';
import {
  checkSitePassword, MAINTENANCE_PASS_COOKIE, MAINTENANCE_PASS_DAYS, MAINTENANCE_PASS_PARAM, maintenanceLinkKey, maintenancePassToken, SITE_PASS_COOKIE, siteMode, sitePassToken,
} from './site-settings';
import { env } from './env';
import { maintenanceResponse } from './maintenance-page';
import { isManageLink } from './subscribers';

// Panel sayfaları kapıya hiç gelmez (bkz. middleware); burada yalnızca panelin API'si ve ortak dosyalar vardır.
// Klasörler `/` ile biter, tek dosyalar bütünüyle eşleşir: yoksa `/saglikli-yasam` gibi bir sayfa da kapıdan muaf olurdu.
const OPEN = /^\/(?:(?:api\/admin|api\/eb|api\/v1|_astro|media|dev-media|yazi-tipi|theme-files)\/|(?:_image|favicon\.(?:ico|svg)|apple-touch-icon\.png|icon-(?:192|512|maskable)\.png|manifest\.webmanifest|saglik|\.well-known\/security\.txt)\/?$)/;
/** Kapıdan muaf adres (panel, simgeler, derlenmiş dosyalar): site kapalıyken de önbelleğe alınabilir. */
export const isGateFree = (pathname: string) => OPEN.test(pathname);
const FIELD = 'site_parola';

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function page(locale: Locale, status: number, title: string, text: string, form?: { error: boolean; label: string; button: string; error_text: string }) {
  const name = siteName();
  const body = `<!doctype html><html lang="${locale}" dir="${dirOf(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(title)} · ${esc(name)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
:root{color-scheme:light dark;--bg:light-dark(#eceef3,#060709);--tile:light-dark(#fff,#0f1115);--ink:light-dark(#10131c,#eef0f6);--ink-2:light-dark(#50566a,#9ca2b4);--line:light-dark(rgb(16 22 40/.1),rgb(255 255 255/.09));--c:light-dark(#0a7ea6,#4ad8ff)}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:1.25rem;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(100%,28rem);padding:2rem;border-radius:1.6rem;background:var(--tile);box-shadow:inset 0 0 0 1px var(--line),0 24px 60px -40px rgb(0 0 0/.5)}
.k{display:flex;align-items:center;gap:.5rem;margin:0 0 1rem;font-size:.8rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-2)}.k i{width:.5rem;height:.5rem;border-radius:50%;background:var(--c)}
h1{margin:0 0 .5rem;font-size:1.6rem;line-height:1.2;letter-spacing:-.01em}p{margin:0;color:var(--ink-2)}
form{display:grid;gap:.6rem;margin-top:1.4rem}label{font-size:.85rem;font-weight:600}input{font:inherit;padding:.7rem .9rem;border-radius:.8rem;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
button{font:inherit;font-weight:650;padding:.7rem 1rem;border:0;border-radius:999px;background:var(--ink);color:var(--tile);cursor:pointer}.e{color:light-dark(#d4175f,#ff5c9b)}
</style></head><body><main><p class="k"><i></i>${esc(name)}</p><h1>${esc(title)}</h1><p>${esc(text)}</p>${
    form
      ? `<form method="post">${form.error ? `<p class="e" role="alert">${esc(form.error_text)}</p>` : ''}<label for="p">${esc(form.label)}</label><input id="p" name="${FIELD}" type="password" required autocomplete="current-password" autofocus><button>${esc(form.button)}</button></form>`
      : ''
  }</main></body></html>`;
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

const decoded = (p: string) => {
  try {
    return decodeURIComponent(p).replace(/(.)\/+$/, '$1');
  } catch {
    return p;
  }
};

/** Ziyaretçi kapıdan geçemiyorsa verilecek yanıt; geçebiliyorsa null. */
export async function gate(context: APIContext, pathname: string): Promise<Response | null> {
  if (context.locals.admin || OPEN.test(pathname)) return null;
  // Bakımın önizleme bağlantısı (?bakim=<anahtar>): doğruysa çerez verilir. Anahtar her durumda adresten silinir;
  // tarayıcı geçmişinde ve sonraki sayfalara giden Referer başlığında görünmesin.
  const key = context.url.searchParams.get(MAINTENANCE_PASS_PARAM);
  if (key !== null && (context.request.method === 'GET' || context.request.method === 'HEAD')) {
    const link = maintenanceLinkKey();
    if (link && safeEqual(key.slice(0, 100), link)) {
      context.cookies.set(MAINTENANCE_PASS_COOKIE, maintenancePassToken(link), { path: '/', httpOnly: true, sameSite: 'lax', secure: !env.dev, maxAge: 60 * 60 * 24 * MAINTENANCE_PASS_DAYS });
    }
    const clean = new URL(context.url);
    clean.searchParams.delete(MAINTENANCE_PASS_PARAM);
    return new Response(null, { status: 303, headers: { Location: clean.pathname + clean.search, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  const mode = siteMode();
  if (mode === 'open') return null;
  const locale = context.locals.locale;
  // E-postalardaki onay, tercih ve çıkış bağlantıları site kapalıyken de çalışır: gönderim sürerken abone çıkabilmeli.
  // Yalnızca gerçek bir abonenin belirteciyle açılır.
  if (decoded(pathname) === decoded(path(locale, 'subscribe')) && isManageLink(context.url.searchParams)) return null;
  const d = t(locale);
  const s = getSettings();
  // Bakım sayfasının şablonu ve metinleri Modüller → Bakım modu'nda.
  if (mode === 'maintenance') {
    const link = maintenanceLinkKey();
    const pass = context.cookies.get(MAINTENANCE_PASS_COOKIE)?.value;
    if (link && pass && safeEqual(pass, maintenancePassToken(link))) return null;
    return maintenanceResponse(locale);
  }

  const cookie = context.cookies.get(SITE_PASS_COOKIE)?.value;
  if (cookie && safeEqual(cookie, sitePassToken())) return null;
  let error = false;
  if (context.request.method === 'POST') {
    const form = await context.request.formData().catch(() => null);
    const password = form?.get(FIELD);
    if (typeof password === 'string') {
      // Parola denemesi kaynak başına 10 dakikada 10 ile sınırlı.
      if (loginLimitIp('site-parola', context.locals.ip, 10, 10 * 60_000, 4) && checkSitePassword(password.slice(0, 200))) {
        context.cookies.set(SITE_PASS_COOKIE, sitePassToken(), { path: '/', httpOnly: true, sameSite: 'lax', secure: !env.dev, maxAge: 60 * 60 * 24 * 30 });
        return new Response(null, { status: 303, headers: { Location: context.url.pathname + context.url.search, 'Cache-Control': 'no-store' } });
      }
      error = true;
    }
  }
  return page(locale, 401, d.privateTitle, localSetting(s, 'privateNote', locale) || d.privateText, { error, label: d.sitePassword, button: d.enterSite, error_text: d.wrongPassword });
}
