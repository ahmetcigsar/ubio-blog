// Okuyucu puanı (Reviews modülü, "Okuyucular da puan versin" açıkken): { post: <yazı kimliği>, rating: 1–10, scores?: { <ölçüt>: 1–10 } }.
// Ölçüt puanları yalnızca "Okuyucular ölçütlere de puan versin" açıkken ve incelemenin kategorisinin ölçütleri için saklanır.
// Ziyaretçi IP adresinin anahtarlı özetiyle tanınır: puanını değiştirebilir, iki kez sayılmaz. Yanıt yeni ortalamayı ve
// `lang` verildiyse özet satırını taşır.
import type { APIRoute } from 'astro';
import { hashIp, limitIp } from '../../lib/server/security';
import { looksLikeBot } from '../../lib/server/traffic';
import { postScale, readerSummary, saveReaderVote } from '../../lib/server/reviews';
import { isLocale } from '../../lib/i18n';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, locals }) => {
  if (looksLikeBot(request.headers.get('user-agent') ?? '')) return json({ ok: false }, 403);
  if (!limitIp('okuyucu-puani', locals.ip, 30, 10 * 60_000)) return json({ ok: false }, 429);
  let body: { post?: unknown; rating?: unknown; scores?: unknown; lang?: unknown };
  try {
    body = JSON.parse((await request.text()).slice(0, 1000));
  } catch {
    return json({ ok: false }, 400);
  }
  const stats = saveReaderVote(Number(body.post), body.rating, hashIp(locals.ip), body.scores);
  if (!stats) return json({ ok: false }, 404);
  // Özet satırı sayfanın dilinde, sunucuda yazılır (sayı biçimi ve çoğul).
  const lang = typeof body.lang === 'string' && isLocale(body.lang) ? body.lang : null;
  return json({ ok: true, ...stats, text: lang ? readerSummary(lang, stats, postScale(Number(body.post))) : undefined });
};
