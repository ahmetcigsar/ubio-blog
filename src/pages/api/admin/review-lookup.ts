// İncelemede otomatik doldurma: ?q=<ad>&kind=<tür>. Adaylar açık kaynaklardan sunucuda aranır (bkz. lib/server/review-lookup).
import { pt, panelLocale } from '../../../lib/pt';
import { REVIEW_KINDS } from '../../../lib/reviews';
import { limitIp } from '../../../lib/server/security';
import { handler, jsonError } from '../../../lib/server/http';
import { LookupError, lookupReview } from '../../../lib/server/review-lookup';

export const GET = handler('review-lookup', async ({ url, locals }) => {
  if (!limitIp('inceleme-ara', locals.ip, 60, 10 * 60_000)) return jsonError(pt('Too many searches. Try again in a few minutes.'), 429);
  const kind = REVIEW_KINDS.find((k) => k.value === url.searchParams.get('kind'))?.value ?? 'Thing';
  try {
    const hits = await lookupReview(url.searchParams.get('q') ?? '', kind, panelLocale());
    return Response.json({ hits });
  } catch (err) {
    if (err instanceof LookupError && err.reason === 'busy') return jsonError(pt('The sources are busy right now. Try again in a few seconds.'), 503);
    if (err instanceof LookupError) return jsonError(pt('The sources could not be reached. Check the server’s internet connection and try again.'), 502);
    throw err;
  }
}, () => pt('The search could not be completed.'));
