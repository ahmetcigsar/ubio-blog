// Kartvizit dosyası (vCard): Bağlantılar sayfasındaki "Kişilere ekle" düğmesi. Yalnızca sitede zaten görünen bilgiler
// yazılır: ad, tanıtım, site adresi ve Bağlantılar sayfasındaki hesaplar (e-posta, telefon, sosyal profiller).
// Panel → Bağlantılar'da açılmadıysa adres yoktur.
import type { APIRoute } from 'astro';
import { path, t } from '../lib/i18n';
import { slugify } from '../lib/format';
import { describeLink, isSocial } from '../lib/social';
import { getAvatar, listLinks, siteIdentity } from '../lib/server/content';
import { env } from '../lib/server/env';
import { imageUrl } from '../lib/server/images';
import { linkPageOptions } from '../lib/server/links';

/** vCard metni: ters eğik çizgi, virgül, noktalı virgül ve satır sonu kaçırılır. */
const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);
const abs = (url: string) => (url.startsWith('/') ? env.siteUrl + url : url);

export const GET: APIRoute = ({ locals }) => {
  if (!linkPageOptions().vcard) return new Response(null, { status: 404 });
  const locale = locals.locale;
  const id = siteIdentity(locale);
  const avatar = getAvatar();
  const links = listLinks('links').map((l) => describeLink(l, locale, t(locale).emailLabel)).filter(isSocial);
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${esc(id.name)}`,
    `N:${esc(id.name)};;;;`,
    ...(id.job ? [`TITLE:${esc(id.job)}`] : []),
    ...(id.tagline ? [`NOTE:${esc(id.tagline)}`] : []),
    `URL:${esc(env.siteUrl + path(locale, 'home'))}`,
    ...(avatar ? [`PHOTO;VALUE=URI:${esc(abs(imageUrl(avatar, 960)))}`] : []),
    ...links.map((s) =>
      s.platform === 'mail' ? `EMAIL;TYPE=INTERNET:${esc(s.handle ?? '')}`
      : s.platform === 'phone' || s.platform === 'sms' ? `TEL;TYPE=CELL:${esc(s.handle ?? '')}`
      : `X-SOCIALPROFILE;TYPE=${s.platform.replace(/[^a-z0-9]/g, '')}:${esc(s.url)}`),
    'END:VCARD',
  ];
  // Aynı numara hem telefon hem kısa mesaj olarak eklenmişse bir kez yazılır.
  const body = [...new Set(lines)].join('\r\n') + '\r\n';
  return new Response(body, {
    headers: {
      'Content-Type': 'text/vcard; charset=utf-8',
      'Content-Disposition': `attachment; filename="${slugify(id.name, 60) || 'contact'}.vcf"`,
      'Cache-Control': 'public, max-age=0, s-maxage=300',
    },
  });
};
