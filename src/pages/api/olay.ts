// Ziyaretçi tarafındaki sayaç bildirimleri: sayfa görüntüleme, bağlantı tıklaması ve sayfa hızı ölçüleri.
// Kişisel veri saklanmaz (bkz. lib/server/traffic.ts). IP yalnızca bellekteki hız sınırı için kullanılır.
import type { APIRoute } from 'astro';
import { rateLimit } from '../../lib/server/security';
import { looksLikeBot, recordClick, recordView } from '../../lib/server/traffic';
import { recordAiReferral } from '../../lib/server/ai-traffic';
import { recordVitals } from '../../lib/server/vitals';

const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, locals }) => {
  // Site sahibinin kendi gezinmesi ve botlar sayılmaz.
  if (locals.admin || looksLikeBot(request.headers.get('user-agent'))) return done();
  if (!rateLimit(`olay:${locals.ip}`, 120, 10 * 60_000)) return done();
  try {
    const body = JSON.parse((await request.text()).slice(0, 600)) as { t?: unknown; p?: unknown; r?: unknown; id?: unknown; d?: unknown; lcp?: unknown; inp?: unknown; cls?: unknown };
    // r: yönlendiren alan adı ya da utm_source. Yalnızca bir yapay zekâ asistanıysa adıyla sayılır, kendisi saklanmaz.
    if (body.t === 'v' && typeof body.p === 'string') {
      if (recordView(body.p) && body.r) recordAiReferral(body.r, body.p);
    }
    else if (body.t === 'c') recordClick(Number(body.id));
    // Sayfa hızı (Core Web Vitals): yalnızca değerler ve cihaz türü; adres saklanmaz.
    else if (body.t === 'w') recordVitals(body);
  } catch {
    // Bozuk bildirim sessizce yok sayılır.
  }
  return done();
};
