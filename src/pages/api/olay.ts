// Ziyaretçi tarafındaki sayaç bildirimleri: sayfa görüntüleme, sayfanın açık olması, bağlantı tıklaması ve sayfa hızı.
// Kişisel veri saklanmaz (bkz. lib/server/traffic.ts). IP yalnızca bellekte kullanılır: hız sınırı ve şu anda
// sitede olanların ayırt edilmesi için (bkz. lib/server/live.ts).
import type { APIRoute } from 'astro';
import { resolveLocalePath } from '../../lib/i18n';
import { markGone, markPresent } from '../../lib/server/live';
import { limitIp } from '../../lib/server/security';
import { looksLikeBot, recordReferrer, recordSearch, recordView, recordVisitClick } from '../../lib/server/traffic';
import { recordAiReferral } from '../../lib/server/ai-traffic';
import { recordVitals } from '../../lib/server/vitals';

const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, locals }) => {
  // Site sahibinin kendi gezinmesi ve botlar sayılmaz.
  const ua = request.headers.get('user-agent') ?? '';
  if (locals.admin || looksLikeBot(ua)) return done();
  try {
    const body = JSON.parse((await request.text()).slice(0, 600)) as { t?: unknown; q?: unknown; p?: unknown; r?: unknown; id?: unknown; s?: unknown; d?: unknown; lcp?: unknown; inp?: unknown; cls?: unknown };
    // Sayfa açık (l) ya da ayrıldı (x): şu anda sitede olanlar. Sık geldiği için sayaçların sınırından yemez.
    if (body.t === 'l' || body.t === 'x') {
      if (typeof body.p === 'string' && limitIp('canli', locals.ip, 300, 10 * 60_000)) {
        if (body.t === 'l') markPresent(locals.ip, ua, body.p, { source: body.r, country: locals.country });
        else markGone(locals.ip, ua, body.p);
      }
      return done();
    }
    if (!limitIp('olay', locals.ip, 120, 10 * 60_000)) return done();
    // r: yönlendiren alan adı ya da utm_source. Alan adı ve gün sayılır; yapay zekâ asistanı ayrıca adıyla.
    // q: sitede aranan sözcük (sonuç sayısı burada, sunucuda bulunur).
    if (body.t === 'v' && typeof body.p === 'string') {
      if (recordView(body.p) && body.r) {
        recordReferrer(body.r);
        recordAiReferral(body.r, body.p);
      }
    }
    else if (body.t === 's' && typeof body.p === 'string') recordSearch(body.q, resolveLocalePath(body.p).locale);
    else if (body.t === 'c') recordVisitClick(Number(body.id), { ip: locals.ip, userAgent: ua }, body.s);
    // Sayfa hızı (Core Web Vitals): yalnızca değerler ve cihaz türü; adres saklanmaz.
    else if (body.t === 'w') recordVitals(body);
  } catch {
    // Bozuk bildirim sessizce yok sayılır.
  }
  return done();
};
