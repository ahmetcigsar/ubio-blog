// Modüller listesi ve modül sayfaları için kısa durum bilgileri: hangi kategoriler review kullanıyor,
// kaç abone var, e-posta ve yapay zekâ anahtarları tanımlı mı. Panel sayfalarında okunur.
import { categoryRows } from './categories';
import { listSubscribers } from './newsletter';
import { env } from './env';
import { activeProvider, PROVIDER_INFO } from './ai';

export interface ModuleInfo {
  review: { id: number; title: string; tone: string; count: number }[];
  newsletter: { confirmed: number; pending: number; mailReady: boolean };
  /** Kullanılacak sağlayıcının adı; hiçbir anahtar tanımlı değilse null. */
  ai: { provider: string | null };
}

export function moduleInfo(): ModuleInfo {
  const subs = listSubscribers();
  const confirmed = subs.filter((s) => s.confirmedAt).length;
  const provider = activeProvider();
  return {
    review: categoryRows().filter((c) => c.review).map((c) => ({ id: c.id, title: c.title, tone: c.tone, count: c.count })),
    newsletter: { confirmed, pending: subs.length - confirmed, mailReady: Boolean(env.email.token && env.email.from) },
    ai: { provider: provider ? PROVIDER_INFO[provider].label : null },
  };
}
