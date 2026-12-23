import { createHash } from 'node:crypto';
import { LONG_RUNNING } from '@platform/runtime';
import { defineMiddleware } from 'astro:middleware';
import { UPLOAD_LIMIT } from '@platform/runtime';
import { hasSession, rememberNext } from './lib/server/auth';
import { installShutdown } from './lib/server/lifecycle';
import { installErrorLog } from './lib/server/error-log';
import { env } from './lib/server/env';
import { startSchedule } from './lib/server/schedule';
import { countHit, logNotFound, manualRedirect, resolveRedirect, type Resolved } from './lib/server/redirects';
import { recordBotVisit } from './lib/server/ai-traffic';
import { shortLink } from './lib/server/content';
import { looksLikeBot, recordVisitClick } from './lib/server/traffic';
import { limitIp } from './lib/server/security';
import { pendingStorage, storageConfig } from './lib/server/providers';
import { movedLocalePath, normalizePath, resolveLocalePath, t } from './lib/i18n';
import { pageAt } from './lib/server/pages';
import { gate, isGateFree } from './lib/server/gate';
import { noteArrival } from './lib/server/access-path';
import { clientCountry, clientIp } from './lib/server/client-ip';
import { siteMode } from './lib/server/site-settings';
import { announceSetupLink, setupPending } from './lib/server/setup';
import { isCrossSiteForm } from './lib/server/origin';
import { hasApiKey } from './lib/server/api-keys';
import { adm, fromInternalAdmin, fromLegacyAdmin, isCustomAdmin, toInternalAdmin } from './lib/admin-path';
import { pt } from './lib/pt';
import { AUDIT_LABEL, onSecurityEvent } from './lib/server/audit';
import { emit } from './lib/server/outbox';
import { deviceInfo } from './lib/device';
import { syncSecret } from './lib/server/secret-rotation';
import { syncPanelLocale } from './lib/server/panel-locale';
import { announcePanelPath, syncAdminBase } from './lib/server/panel-path';

installErrorLog();
syncPanelLocale();
syncSecret();
announcePanelPath();
announceSetupLink();
if (LONG_RUNNING) installShutdown();
startSchedule();
onSecurityEvent(({ action, detail, ctx }) => emit('security.event', { action, label: AUDIT_LABEL[action], detail, device: ctx?.userAgent ? deviceInfo(ctx.userAgent).name : null, country: ctx?.country ?? null, newDevice: ctx?.newDevice ?? false }));

// Güvenlik başlıkları. Betikler: sayfadaki her satır içi <script> bloğunun SHA-256 özeti CSP'ye yazılır (bkz. withInlineHashes);
// böylece sayfaya sonradan sızan bir betik çalışmaz, satır içi olay öznitelikleri (onclick=) hiç çalışmaz. Özet içerikten
// hesaplandığı için önbellekteki sayfayla başlık her zaman uyumludur. Stiller: --i gibi satır içi değişkenler yaygın
// olduğundan style="…" açık kalır (stil üzerinden betik çalıştırılamaz); <style> blokları ziyaretçi sayfalarında
// betikler gibi özetle tanınır. Panel sayfaları kendi görsellerinden başkasını yüklemez (bkz. panelImages). Dış kaynaklar yalnızca Turnstile ve
// Cloudflare analitiği.
const SCRIPT_HOSTS = "https://challenges.cloudflare.com https://static.cloudflareinsights.com";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${SCRIPT_HOSTS}`,
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  // Yazılardaki video ve ses kütüphanedeki dosyalardır; depo ayrı bir alan adında olabilir (img-src ile aynı kural).
  "media-src 'self' blob: https:",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com",
  // Yazılardaki oynatıcılar yalnızca ziyaretçi tıklayınca yüklenir (bkz. markdown.ts embeds). 'self': paneldeki bakım
  // sayfası önizlemesi; sitenin diğer sayfaları frame-ancestors 'none' gönderdiği için çerçeveye yalnızca o girer.
  "frame-src 'self' https://challenges.cloudflare.com https://www.youtube-nocookie.com https://player.vimeo.com https://open.spotify.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

/** HTML yanıttaki satır içi betiklerin özetleriyle CSP: 'unsafe-inline' yerine 'sha256-…' listesi. Betiği olmayan sayfada
 *  yalnızca 'self' ve izinli dış adresler kalır. Yanıt bir kez belleğe okunur (kişisel sitenin sayfaları küçüktür). */
async function withInlineHashes(response: Response, adminInner: string | null) {
  const html = await response.text();
  const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
  const hashes = new Set<string>();
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(m[1]!)) continue;
    hashes.add(hash(m[2]!));
  }
  let csp = CSP.replace(`script-src 'self' 'unsafe-inline' ${SCRIPT_HOSTS}`, `script-src 'self' ${[...hashes].join(' ')} ${SCRIPT_HOSTS}`.replace(/\s+/g, ' '));
  if (adminInner === null) {
    const styles = new Set([...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => hash(m[1]!)));
    csp += `; style-src-elem ${["'self'", ...styles].join(' ')}`;
  } else if (!WIDE_IMAGES.test(adminInner)) {
    const own = panelImages();
    csp = csp.replace("img-src 'self' data: blob: https:", `img-src 'self' data: blob:${own}`).replace("media-src 'self' blob: https:", `media-src 'self' blob:${own}`);
  }
  const out = new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });
  out.headers.delete('content-length');
  out.headers.set('Content-Security-Policy', csp);
  // Panelde metinden HTML kurulması (innerHTML) yalnızca adı belli bir politikadan geçmeli. Şimdilik yalnızca bildirilir
  // (tarayıcının konsolunda görünür), engellenmez.
  if (adminInner !== null) out.headers.set('Content-Security-Policy-Report-Only', "require-trusted-types-for 'script'; trusted-types panel-html");
  return out;
}

/** Başka sitelerin görselleri de gösterilebilen panel sayfaları: düzenleyiciler (metindeki dış görsellerin önizlemesi,
 *  inceleme arama sonuçları) ve sitenin kendi sayfasını gösteren bağlantı önizlemesi. */
const WIDE_IMAGES = /^\/admin\/(?:(?:posts|pages)\/[^/]+|links-preview)\/?$/;
/** Medya deposunun adresi (ve dosyalar taşınıyorsa yenisi): sızan bir görsel adresi veriyi başka bir yere taşıyamaz. */
function panelImages() {
  const origins = new Set<string>();
  for (const c of [storageConfig().config, pendingStorage()]) {
    if (c?.kind === 's3' && URL.canParse(c.baseUrl)) origins.add(new URL(c.baseUrl).origin);
  }
  return [...origins].map((o) => ` ${o}`).join('');
}

const PAGE_CACHE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400';

// Dosya yolları: panelin adresi değiştirilmişse istek buraya yeniden yazılır (bkz. lib/admin-path).
// Kurulum sayfası oturumu kendisi denetler: kurulum bağlantısı oturumsuz açılır.
const OPEN_ADMIN = ['/admin/login', '/api/admin/login', '/api/admin/text/', '/admin/setup'];
/** Kurulum sürerken de açılan panel sayfaları; diğerleri sihirbaza yönlenir. */
const SETUP_PAGES = /^\/admin\/(setup|login|logout)\/?$/;
const PUBLIC_BODY_LIMIT = 64 * 1024;
/** Anahtarla gelen API isteğinin gövdesi (bkz. pages/api/v1); anahtar rotada denetlenir. */
const API_BODY_LIMIT = 1024 * 1024;
/** Anahtarla görsel yükleme (bkz. pages/api/v1/images): görsel sınırı 25 MB'tır; gövde anahtar doğrulanmadan okunmaz. */
const API_IMAGE_LIMIT = 26 * 1024 * 1024;
/** Anahtarla indirme sürümü yükleme: gövde belleğe alınmadan depoya akar, sınır paneldeki yüklemeyle aynıdır. */
const API_VERSION = /^\/api\/v1\/downloads\/[^/]+\/versions\/?$/;
const apiLimit = (pathname: string) => (pathname === '/api/v1/images' ? API_IMAGE_LIMIT : API_VERSION.test(pathname) ? UPLOAD_LIMIT : API_BODY_LIMIT);

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  syncAdminBase();
  syncPanelLocale();
  // Başka bir siteden gönderilen form reddedilir. Geliştirmede isteğin kendi adresi de kabul edilir
  // (localhost, 127.0.0.1 ya da ağdaki adres).
  if (isCrossSiteForm(context.request, env.siteUrl, env.dev ? [context.url.origin] : [])) {
    return new Response(`Cross-site ${context.request.method} form submissions are forbidden`, { status: 403 });
  }
  // Dil, ziyaretçinin istediği adresten okunur: /404'e yeniden yazılan İngilizce sayfa İngilizce kalır.
  // Astro ziyaretçinin adresini sonuna / ekleyerek ve Latin dışı harfleri çözerek verebilir (/ja/posts/映画/): tek biçime getirilir.
  const asked = normalizePath(context.originPathname || pathname);
  const route = resolveLocalePath(asked);
  // Sayfa içinden yapılan yeniden yazmada (/en/x → /x → /404) ara katman yeniden çalışır ve ziyaretçinin adresi
  // ara adres olur; ilk turda belirlenen dil korunur.
  const rerun = asked !== normalizePath(pathname);
  if (!(rerun && context.locals.locale)) {
    context.locals.locale = route.locale;
    context.locals.internal = route.internal ?? undefined;
  }
  // Gerçek istemci adresi: başlıklara yalnızca isteği Cloudflare ya da yerel vekil (Traefik) getirdiyse güvenilir
  // (bkz. client-ip.ts). Aksi halde ziyaretçi başlığa istediği adresi yazıp hız sınırlarını atlatabilirdi.
  let socket: string | undefined;
  try {
    socket = context.clientAddress;
  } catch {
    socket = undefined;
  }
  if (!env.dev) noteArrival(context.request.headers, socket);
  context.locals.ip = clientIp(context.request.headers, socket);
  context.locals.country = clientCountry(context.request.headers, socket);
  context.locals.admin = hasSession(context.cookies);

  // Oturumsuz gönderimler (yorum, iletişim, abonelik, sayaç, giriş) küçük olmalı: büyük gövde belleğe okunmadan reddedilir.
  // Boyutunu bildirmeyen (parçalı) gövde bu denetimi atlayabileceği için reddedilir; tarayıcılar form ve
  // fetch gönderimlerinde boyutu her zaman bildirir.
  // Gövde taşıyan diğer yöntemler de (PUT, PATCH, DELETE) aynı sınıra uyar: büyük gövde yalnızca yöneticinin dosya yüklemesidir.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(context.request.method) && !context.locals.admin) {
    const length = context.request.headers.get('content-length');
    if (length === null && context.request.body) return new Response('Length Required', { status: 411, headers: { 'Cache-Control': 'no-store' } });
    const api = pathname.startsWith('/api/v1/') && hasApiKey(context.request);
    if (Number(length ?? 0) > (api ? apiLimit(pathname) : PUBLIC_BODY_LIMIT)) return new Response('Payload Too Large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
  }

  // Panel: adresi değiştirilmişse ziyaretçinin istediği adres (/ofis/posts) sayfa dosyasının yoluna (/admin/posts) çevrilir.
  const adminInner = rerun ? null : toInternalAdmin(asked);
  const isAdminPage = adminInner !== null;
  const isAdminApi = pathname.startsWith('/api/admin/');
  // Panelin artık kullanılmayan adresleri: eski /yonetim/… adresleri (Türkçe sözcükleriyle) ve, adres değiştirilmişse,
  // dosya yolunun kendisi (/admin/…). Oturumu olan yönetici bugünkü adrese yönlendirilir (eski yer imleri, e-postalardaki
  // ve veritabanında saklanmış bağlantılar çalışır). Oturumsuz istek yalnızca adres varsayılandayken yönlendirilir;
  // değiştirilmiş adresi ele vermemek için aksi halde sıradan bir "bulunamadı" görür.
  const legacyAdmin = rerun || isAdminPage ? null : fromLegacyAdmin(asked, context.url.search);
  const directAdmin = rerun || isAdminPage || !isCustomAdmin() ? null : fromInternalAdmin(asked);
  const movedAdmin = legacyAdmin ?? (directAdmin !== null ? directAdmin + context.url.search : null);
  if (movedAdmin !== null && (context.locals.admin || !isCustomAdmin())) {
    const read = context.request.method === 'GET' || context.request.method === 'HEAD';
    return new Response(null, { status: read ? 302 : 307, headers: { Location: movedAdmin, 'Cache-Control': 'no-store' } });
  }
  if ((isAdminPage || isAdminApi) && !context.locals.admin && !OPEN_ADMIN.some((p) => (adminInner ?? pathname).startsWith(p))) {
    if (isAdminApi) return Response.json({ error: pt('Your session has ended. Sign in from a new tab and try again.') }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    if (context.request.method === 'GET') rememberNext(context.cookies, asked + context.url.search);
    return context.redirect(adm('/login'));
  }

  if (isAdminPage && context.locals.admin && context.request.method === 'GET' && !SETUP_PAGES.test(adminInner) && setupPending()) return context.redirect(adm('/setup'));

  // Bakım modu ya da parolalı site (Site → Yayın): yönetici ve panel dışındaki istekler burada durur.
  if (!rerun && !isAdminPage && !isAdminApi) {
    const closed = await gate(context, pathname);
    if (closed) {
      if (!env.dev) for (const [k, v] of Object.entries(SECURITY_HEADERS)) closed.headers.set(k, v);
      return closed;
    }
  }

  const isRead = context.request.method === 'GET' || context.request.method === 'HEAD';
  const plain = (p: string) => p.replace(/(.)\/$/, '$1');
  // Yönlendirme ya da 410: hedef bir yolsa sorgu korunur.
  const follow = (r: Resolved, body?: Response) => {
    // SEO taramasının kendi istekleri kullanım sayısına eklenmez.
    if (!/seo-tarama/.test(context.request.headers.get('user-agent') ?? '')) countHit(r.from);
    if (r.code === 410) return new Response(body?.body ?? t(context.locals.locale).gone, { status: 410, headers: { 'Content-Type': body?.headers.get('content-type') ?? 'text/plain; charset=utf-8' } });
    const to = r.to.startsWith('http') ? r.to : r.to + context.url.search;
    return new Response(null, { status: r.code, headers: { Location: to, 'Cache-Control': r.code === 301 ? 'public, max-age=3600' : 'no-store' } });
  };
  // SEO → Yönlendirmeler'de elle eklenenler sayfa var olsa da önce uygulanır.
  const manual = isRead && !rerun && !isAdminPage && !isAdminApi ? manualRedirect(plain(asked)) : null;
  if (manual && manual.code !== 410) return follow(manual);

  // Sayfa dosyaları İngilizce adlıdır; her dilin adresi (/yazilar/x, /de/beitraege/x) dosyaya (/posts/x) yeniden yazılır ve
  // sayfa dili locals.locale'den okur. Dilde karşılığı olmayan adres (/en/robots.txt) bulunamadı sayılır.
  const rewrite =
    adminInner !== null ? (adminInner === asked ? undefined : adminInner)
    : directAdmin !== null ? '/404'
    : route.internal === undefined || rerun || route.internal === asked ? undefined : route.internal ?? '/404';
  let response = await (rewrite !== undefined ? next(rewrite + context.url.search) : next());
  // Bulunamayan adres bir zamanlar başka bir yazının adresiyse kalıcı olarak yenisine gider; yönlendirmesi yoksa
  // 404 izleyiciye yazılır (SEO → 404 izleyici).
  if (manual) response = follow(manual, response);
  else if (!rerun && response.status === 404 && !isAdminPage && !isAdminApi && isRead) {
    // Kısa adres (/git): Bağlantılar'daki bir satıra gider ve tıklamayı sunucuda sayar (betik gerekmez; basılı
    // malzemedeki adres ve QR kodu için). Yönetici, botlar ve HEAD istekleri sayılmaz.
    const short = shortLink(plain(asked), context.locals.locale);
    // Başlığa yazılamayacak bir adres (satır sonu) yönlendirilmez.
    if (short && !/[\r\n\0]/.test(short.url)) {
      const ua = context.request.headers.get('user-agent');
      // Sayım aynı adresten on dakikada en çok 60 kez denenir: sayaç da, "bir kez say" kayıtları da şişirilemez.
      const counted = context.request.method === 'GET' && !context.locals.admin && !looksLikeBot(ua) && !/seo-tarama/.test(ua ?? '') && limitIp('kisa', context.locals.ip, 60, 10 * 60_000);
      if (counted) recordVisitClick(short.id, { ip: context.locals.ip, userAgent: ua }, 'short');
      return new Response(null, { status: 302, headers: { Location: short.url, 'Cache-Control': 'no-store', ...(env.dev ? {} : SECURITY_HEADERS) } });
    }
    const to = resolveRedirect(plain(asked)) ?? (asked !== pathname ? resolveRedirect(plain(pathname)) : null);
    // Varsayılan dil değiştiyse eski adresler (bkz. movedLocalePath). Tarayıcı yönlendirmeyi saklamaz: dil geri
    // değiştirilirse iki adres birbirine yönlenip döngü oluşturmasın.
    const moved = to ? null : movedLocalePath(plain(asked), (l, slug) => pageAt(l, slug));
    if (to) response = follow(to, response);
    else if (moved) response = new Response(null, { status: 301, headers: { Location: moved + context.url.search, 'Cache-Control': 'no-store' } });
    else if (!context.locals.admin && !/^\/(_astro|_image|og|media|dev-media)\//.test(pathname)) logNotFound(plain(asked), context.request.headers.get('referer'), context.request.headers.get('user-agent'));
  }
  // SEO → Yapay zekâ: siteyi okuyan yapay zekâ ve arama botları (yalnızca bot adı, adres ve gün).
  if (isRead && !rerun && !isAdminPage && !isAdminApi && !context.locals.admin && response.status < 400) recordBotVisit(context.request.headers.get('user-agent'), plain(asked));
  // Site kapalıyken kapıdan muaf adreslerde (/_astro/yok.js, /api/v1/yok, /admin/login/yok) bulunamadı sayfası gösterilmez:
  // menüyü ve son yazıları içerir, parolasız ziyaretçi onları görmemeli.
  if (response.status === 404 && !rerun && !context.locals.admin && (isAdminPage || isAdminApi || isGateFree(pathname)) && response.headers.get('content-type')?.includes('text/html') && siteMode() !== 'open') {
    response = new Response(t(context.locals.locale).notFoundTitle, { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  // Geliştirmede Vite'ın betikleri ve HMR bağlantısı engellenmesin diye başlıklar yalnızca üretimde eklenir.
  if (!env.dev) {
    if (response.headers.get('content-type')?.includes('text/html') && !response.headers.has('Content-Security-Policy') && response.body) response = await withInlineHashes(response, adminInner ?? (rerun ? toInternalAdmin(asked) : null));
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!response.headers.has(k)) response.headers.set(k, v);
  }
  // Paneldeki Bağlantılar, giriş sayfası ve yazı tipi önizlemeleri panelde çerçeve içinde gösterilir: yalnızca o yanıtlar,
  // yalnızca sitenin kendi sayfalarına (oturum açmış yöneticinin paneline) çerçevelenme izni verir.
  if (adminInner && ['/admin/links-preview', '/admin/sign-in-preview', '/admin/typeface-preview'].includes(adminInner)) {
    const csp = response.headers.get('Content-Security-Policy');
    if (csp) response.headers.set('Content-Security-Policy', csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
  }
  if (isAdminPage || isAdminApi) {
    if (!pathname.startsWith('/api/admin/text/')) response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  } else if (!isGateFree(pathname) && siteMode() !== 'open') {
    // Bakımdaki ya da parolalı sitenin sayfaları (parolayı geçen ziyaretçiye gösterilenler, paylaşım görselleri ve
    // RSS dahil) hiçbir aradaki önbellekte saklanmaz; yoksa parolasız ziyaretçiye de sunulabilirlerdi.
    response.headers.set('Cache-Control', 'private, no-store');
  } else if (!response.headers.has('Cache-Control') && response.headers.get('content-type')?.includes('text/html')) {
    // Ziyaretçi sayfaları: tarayıcı her seferinde sorar, aradaki önbellek (Cloudflare) kısa süre saklar ve
    // süresi dolanı arka planda tazeler. Yönetici oturumunda (taslak önizlemesi) ve form gönderiminde saklanmaz.
    const cacheable = context.request.method === 'GET' && !context.locals.admin;
    response.headers.set(
      'Cache-Control',
      !cacheable ? 'private, no-store' : response.status === 200 ? PAGE_CACHE : response.status === 404 ? 'public, max-age=0, s-maxage=60' : 'no-store',
    );
  }
  return response;
});
