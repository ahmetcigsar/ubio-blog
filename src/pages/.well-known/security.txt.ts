// Güvenlik açığı bildirimi için iletişim (RFC 9116). Yönetici e-postası burada yazılmaz (giriş adresidir);
// bildirimler iletişim sayfasından gelir. Expires her istekte bir yıl sonrasına ayarlanır.
import { env } from '../../lib/server/env';
import { defaultLocale, path } from '../../lib/i18n';

export const GET = () => {
  const expires = new Date(Date.now() + 365 * 86_400_000);
  expires.setUTCHours(0, 0, 0, 0);
  const body = [
    `Contact: ${env.siteUrl}${path(defaultLocale(), 'contact')}`,
    `Expires: ${expires.toISOString()}`,
    'Preferred-Languages: tr, en',
    `Canonical: ${env.siteUrl}/.well-known/security.txt`,
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
};
