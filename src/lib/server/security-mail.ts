// Girişi ya da sitenin anahtarlarını etkileyen her değişiklik yöneticiye e-postayla bildirilir: oturumu ele geçiren biri
// sessizce kalıcı bir yol açamasın.
import { panelTag, pt } from '../pt';
import { adm } from '../admin-path';
import { countryLabel, deviceInfo } from '../device';
import { timeZone } from '../time';
import type { AuditCtx } from './audit';
import { sendEmail } from './email';
import { env, siteHost } from './env';
import { mailReady, type MailConfig } from './providers';

/** `what`: ne değişti. `via`: e-posta sunucusu değiştiyse önceki ayar; haber oradan gider. Gönderim beklenmez. */
export function notifySecurityChange(what: string, ctx: AuditCtx, via?: MailConfig | null) {
  if (!env.adminEmail || !(via || mailReady() || env.dev)) return;
  const when = new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date());
  void sendEmail(
    {
      to: env.adminEmail,
      subject: pt('{siteHost}: security setting changed', { siteHost }),
      text: [
        what,
        '',
        ...(ctx.userAgent ? [pt('Device: {name}', { name: deviceInfo(ctx.userAgent).name })] : []),
        ...(ctx.country ? [pt('Location: {country}', { country: countryLabel(ctx.country) })] : []),
        pt('Time: {when}', { when }),
        '',
        pt('If this was not you, open {url} and use “Someone got in”.', { url: `${env.siteUrl}${adm('/security')}#kilit` }),
      ].join('\n'),
    },
    via,
  ).catch((err) => console.error('[security] change email could not be sent:', err));
}
