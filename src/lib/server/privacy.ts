// Gizlilik ve KVKK aydınlatma metni. Panelden (Sayfalar → Gizlilik) düzenlenirse o metin kullanılır;
// düzenlenmemişse sitenin gerçek ayarlarına göre (Turnstile, analitik, yedek) aşağıdaki taslak üretilir.
import { createHash } from 'node:crypto';
import { BUILTIN_LOCALES, DEFAULT_LOCALE, path, settingKey, type Locale } from '../i18n';
import { getPage, getSettings } from './content';
import { env } from './env';
import { moduleOn } from './modules';
import { captchaConfig, mailFrom, mailReady } from './providers';

const contactEmail = () => mailFrom()?.match(/<([^>]+)>/)?.[1] ?? mailFrom() ?? null;

export function defaultPrivacy(locale: Locale) {
  const name = getSettings().name || 'Ahmet';
  const site = new URL(env.siteUrl).hostname;
  const mail = contactEmail();
  const contact = path(locale, 'contact');
  const analytics = Boolean(env.analyticsToken);
  const turnstile = captchaConfig().mode === 'on';
  const newsletter = moduleOn('newsletter') && mailReady();

  // Taslak yalnızca Türkçe ve İngilizce yazılıdır: diğer diller panelden kendi metnini girene kadar İngilizcesini görür.
  if (locale !== DEFAULT_LOCALE) {
    return `This notice explains what personal data ${site} processes, why, and what your rights are. It is written in line with the Turkish Personal Data Protection Law No. 6698 (KVKK).

## Data controller

${name}, the owner of ${site}. You can reach me through the [contact form](${contact})${mail ? ` or at ${mail}` : ''}.

## What is collected and why

- **Comments:** your name and comment are published. Your email address is optional, never published and never shared; it is used only to reply to you if needed and, if you tick the box, to tell you once when your comment is published.
- **Contact form:** your name, email address and message are kept only to reply to you.${newsletter ? `\n- **Email subscription:** if you subscribe, your email address and language are kept only to send you new posts and the occasional newsletter. The subscription starts after you confirm it from your inbox, and every email has a one-click unsubscribe link that deletes your address. Links in these emails pass through the site so that clicks can be counted; only the total per link is stored, never who clicked. No tracking pixel is used, so opening an email is not recorded.` : ''}
- **Visit counts:** the site counts how many times each page is opened per day. Only the page address and the day are stored (and, if you arrived from an AI assistant such as ChatGPT or Perplexity, only that assistant's name); no IP address, cookie or visitor identifier is kept, and nothing is sent if your browser asks not to be tracked.
- **Abuse prevention:** your IP address is not stored as is; only a one-way, keyed hash of it is kept with comments to fight spam. Requests are rate-limited in memory for a few minutes.
- **Page counters:** the site itself counts page views, link clicks and page speed (how fast a page loaded and responded) without cookies. Only the address and the day are stored (for speed, only the values and whether the screen is narrow or wide), nothing that identifies you. Nothing is sent if your browser asks not to be tracked (Do Not Track or Global Privacy Control).${turnstile ? `\n- **Bot protection:** comment and contact forms use Cloudflare Turnstile, which checks whether the visitor is human.` : ''}${analytics ? `\n- **Visitor statistics:** Cloudflare Web Analytics counts page views without cookies and without identifying you.` : ''}
- The site sets **no advertising or tracking cookies**. The only cookie is the site owner's sign-in cookie for the admin panel. If you switch between the light and dark theme, that choice is remembered only in your own browser.

## Legal basis

Comments and messages are processed because you send them and to respond to your request (KVKK art. 5/2-c and 5/2-f, legitimate interest). Notification emails are sent only with your explicit consent (the checkbox), which you can withdraw at any time. Abuse prevention relies on legitimate interest (art. 5/2-f).

## Where the data is kept and who receives it

The site runs on a server operated by the site owner. Images, database backups${turnstile ? ', bot checks' : ''}${analytics ? ', statistics' : ''} and outgoing emails are handled by Cloudflare, Inc., whose servers may be outside Turkey (KVKK art. 9). No data is sold or shared for marketing.

## How long it is kept

Published comments stay as long as they are on the site; rejected comments are deleted, and comments marked as spam are deleted automatically after 30 days. The IP hashes kept with comments are deleted after one year. Contact messages are deleted once they are no longer needed. Daily database backups are kept for 30 days.

## Your rights

Under KVKK art. 11 you can ask whether your data is processed, request information, correction or deletion, object to processing and claim compensation for unlawful processing. Write through the [contact form](${contact})${mail ? ` or to ${mail}` : ''}; I will reply within 30 days at the latest.`;
  }

  return `Bu metin, ${site} sitesinin hangi kişisel verileri, hangi amaçla işlediğini ve haklarınızı açıklar. 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) 10. maddesi uyarınca hazırlanmıştır.

## Veri sorumlusu

${site} sitesinin sahibi ${name}. [İletişim formundan](${contact})${mail ? ` ya da ${mail} adresinden` : ''} ulaşabilirsiniz.

## Hangi veriler, hangi amaçla işlenir

- **Yorumlar:** adınız ve yorumunuz herkese açık yayımlanır. E-posta adresi isteğe bağlıdır, yayımlanmaz ve kimseyle paylaşılmaz; yalnızca gerektiğinde size yanıt vermek ve kutuyu işaretlerseniz yorumunuz yayımlandığında size bir kez haber vermek için kullanılır.
- **İletişim formu:** adınız, e-posta adresiniz ve mesajınız yalnızca size yanıt vermek için saklanır.${newsletter ? `\n- **E-posta aboneliği:** abone olursanız e-posta adresiniz ve diliniz yalnızca size yeni yazıları ve ara sıra yazdığım bültenleri göndermek için saklanır. Abonelik, gelen kutunuzdaki bağlantıyla onayladığınızda başlar; her e-postada adresinizi silen tek tıkla çıkış bağlantısı bulunur. E-postalardaki bağlantılar tıklamaların sayılabilmesi için siteden geçer; yalnızca bağlantı başına toplam sayı tutulur, kimin tıkladığı tutulmaz. İzleme pikseli kullanılmaz; e-postayı açıp açmadığınız kaydedilmez.` : ''}
- **Ziyaret sayıları:** her sayfanın günde kaç kez açıldığı sayılır. Yalnızca sayfanın adresi ve gün saklanır; IP adresi, çerez ya da ziyaretçi kimliği tutulmaz. Tarayıcınız izlenmek istemediğini bildiriyorsa hiçbir şey gönderilmez.
- **Kötüye kullanımın önlenmesi:** IP adresiniz olduğu gibi saklanmaz; istenmeyen yorumlarla mücadele için yorumla birlikte yalnızca geri çevrilemeyen, anahtarlı bir özeti tutulur. Hız sınırı için istekler birkaç dakikalığına bellekte sayılır.
- **Sayfa sayaçları:** site, sayfa görüntülemelerini, bağlantı tıklamalarını ve sayfa hızını (sayfanın ne kadar sürede yüklenip tepki verdiğini) çerez kullanmadan kendisi sayar. Yalnızca adres ve gün saklanır (ChatGPT, Perplexity gibi bir yapay zekâ asistanından geldiyseniz yalnızca asistanın adı; hız için yalnızca ölçülen değerler ve ekranın dar mı geniş mi olduğu); sizi tanımlayan hiçbir bilgi tutulmaz. Tarayıcınız izlenmemeyi istiyorsa (Do Not Track ya da Global Privacy Control) hiçbir şey gönderilmez.${turnstile ? `\n- **Bot koruması:** yorum ve iletişim formlarında ziyaretçinin insan olduğunu doğrulamak için Cloudflare Turnstile kullanılır.` : ''}${analytics ? `\n- **Ziyaretçi istatistiği:** Cloudflare Web Analytics sayfa görüntülemelerini çerez kullanmadan ve sizi tanımlamadan sayar.` : ''}
- Sitede **reklam ya da izleme çerezi yoktur**. Tek çerez, yönetim paneline giriş yapan site sahibinin oturum çerezidir. Açık ya da koyu temayı elle seçerseniz bu tercih yalnızca kendi tarayıcınızda saklanır.

## Hukuki sebep

Yorum ve mesajlar, bunları sizin göndermeniz ve talebinize yanıt verilmesi amacıyla işlenir (KVKK m. 5/2-c ve 5/2-f, meşru menfaat). Bildirim e-postası yalnızca açık rızanızla (onay kutusu) gönderilir; rızanızı dilediğiniz zaman geri alabilirsiniz. Kötüye kullanımın önlenmesi meşru menfaate dayanır (m. 5/2-f).

## Verilerin saklandığı yer ve aktarıldığı taraflar

Site, sahibinin yönettiği bir sunucuda çalışır. Görseller, veritabanı yedekleri${turnstile ? ', bot doğrulaması' : ''}${analytics ? ', istatistikler' : ''} ve giden e-postalar Cloudflare, Inc. hizmetleri üzerinden işlenir; bu hizmetlerin sunucuları yurt dışında bulunabilir (KVKK m. 9). Veriler satılmaz, pazarlama amacıyla paylaşılmaz.

## Saklama süresi

Yayımlanan yorumlar sitede kaldıkça saklanır; reddedilen yorumlar silinir, istenmeyen (spam) olarak ayrılanlar 30 gün sonra kendiliğinden silinir. Yorumlarla tutulan IP özetleri bir yıl sonra silinir. İletişim mesajları gereği kalmayınca silinir. Günlük veritabanı yedekleri 30 gün tutulur.

## Haklarınız

KVKK 11. madde uyarınca verilerinizin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltilmesini ya da silinmesini isteme, işlemeye itiraz etme ve hukuka aykırı işleme nedeniyle zararın giderilmesini talep etme haklarına sahipsiniz. Taleplerinizi [iletişim formundan](${contact})${mail ? ` ya da ${mail} adresine` : ''} iletebilirsiniz; en geç 30 gün içinde yanıtlanır.`;
}

/** Panelde düzenlenmiş metin varsa o, yoksa taslak. */
export function privacyText(locale: Locale) {
  const page = getPage('privacy', locale);
  return { title: page?.page.title || null, body: page?.page.body || defaultPrivacy(locale), updatedAt: page?.page.updatedAt ?? null };
}

export const draftFingerprint = (draft: string) => createHash('sha256').update(draft).digest('base64url').slice(0, 16);

/** Panelde düzenlenmiş metin, kaydedildiği andaki taslaktan farklı bir taslağa göre mi yazılmış: site ayarları
 *  (analitik, bot koruması, abonelik) değişince elle yazılan metin eskiyebilir. Kayıt anındaki taslak bilinmiyorsa false. */
export function privacyStale(locale: Locale) {
  const page = getPage('privacy', locale);
  const saved = getSettings()[settingKey('privacyDraft', locale)];
  if (!page?.page.body || !saved) return false;
  return draftFingerprint(BUILTIN_LOCALES.includes(locale) ? defaultPrivacy(locale) : defaultPrivacy('en')) !== saved;
}
