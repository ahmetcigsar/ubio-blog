// Gizlilik ve KVKK aydınlatma metni. Panelden (Sayfalar → Gizlilik) düzenlenirse o metin kullanılır;
// düzenlenmemişse sitenin gerçek ayarlarına göre (Turnstile, analitik, yedek) aşağıdaki taslak üretilir.
import { createHash } from 'node:crypto';
import { BUILTIN_LOCALES, defaultLocale, path, settingKey, type Locale } from '../i18n';
import { backupKeep, backupReady } from './backup';
import { getPage, getSettings, siteName } from './content';
import { env } from './env';
import { keyOf } from './keys';
import { moduleOn, moduleState } from './modules';
import { captchaConfig, mailFrom, mailReady } from './providers';
import { keepDays } from './site-settings';

const contactEmail = () => mailFrom()?.match(/<([^>]+)>/)?.[1] ?? mailFrom() ?? null;

export function defaultPrivacy(locale: Locale) {
  const name = siteName();
  const site = new URL(env.siteUrl).hostname;
  const mail = contactEmail();
  const contact = path(locale, 'contact');
  const analytics = Boolean(keyOf('CF_ANALYTICS_TOKEN'));
  const turnstile = captchaConfig().mode === 'on';
  const newsletter = moduleOn('newsletter') && mailReady();
  const comments = moduleOn('comments');
  // Okuyucu puanı (Reviews modülü): ziyaretçinin puanı IP özetiyle tutulur.
  const ratings = moduleOn('reviews') && moduleState('reviews').settings.readers === true;
  // Saklama süreleri Sistem → Veri saklama'dan; yedek sayısı günde bir yedek alındığı için gün sayısıdır.
  const keep = { spam: keepDays('spam'), ip: keepDays('ipHash'), counters: keepDays('counters'), deliveries: keepDays('deliveries') };
  const backups = backupReady() ? backupKeep() : null;

  // Taslak yalnızca Türkçe ve İngilizce yazılıdır: diğer diller panelden kendi metnini girene kadar İngilizcesini görür.
  if (locale !== 'tr') {
    return `This notice explains what personal data ${site} processes, why, and what your rights are. It is written in line with the Turkish Personal Data Protection Law No. 6698 (KVKK).

## Data controller

${name}, the owner of ${site}. You can reach me through the [contact form](${contact})${mail ? ` or at ${mail}` : ''}.

## What is collected and why

${comments ? `- **Comments:** your name and comment are published. Your email address is optional, never published and never shared; it is used only to reply to you if needed and, if you tick the box, to tell you once when your comment is published.\n` : ''}- **Contact form:** your name, email address and message are kept only to reply to you.${newsletter ? `\n- **Email subscription:** if you subscribe, your email address and language are kept only to send you new posts and the occasional newsletter. The subscription starts after you confirm it from your inbox, and every email has a one-click unsubscribe link that deletes your address; only an irreversible hash of it is kept, so that you are not added again by mistake. If you choose how often or on which topics you get emails, that choice is kept with your address. Links in these emails pass through the site so that clicks can be counted; only the total per link is stored, never who clicked. No tracking pixel is used, so opening an email is not recorded.` : ''}
- **Visit counts:** the site counts how many times each page is opened per day. Only the page address and the day are stored (and, if you came from another site, that site's domain, without the page you came from); no IP address, cookie or visitor identifier is kept, and nothing is sent if your browser asks not to be tracked.
- **Searches on the site:** the words searched for are counted per day, so I can see what is missing. Who searched is not stored.
${ratings ? `- **Review ratings:** if you rate a review, your rating is stored with a one-way, keyed hash of your IP address so that each visitor counts once and can change their rating; your browser also remembers the rating you gave.\n` : ''}- **Abuse prevention:** your IP address is not stored as is; only a one-way, keyed hash of it is kept with ${comments ? 'comments and contact messages' : 'contact messages'} to fight spam. Requests are rate-limited in memory for a few minutes.
- **Visitors on the site right now:** while a page is open, the site knows that someone is on it, so I can see how many people are here at the moment. To count you once, a one-way hash of your IP address and browser is kept in memory only; it is never written to disk and is deleted within a few minutes after you leave. Nothing is sent if your browser asks not to be tracked.
- **Page counters:** the site itself counts page views, link clicks and page speed (how fast a page loaded and responded) without cookies. Only the address and the day are stored (for speed, only the values and whether the screen is narrow or wide), nothing that identifies you. Nothing is sent if your browser asks not to be tracked (Do Not Track or Global Privacy Control).${turnstile ? `\n- **Bot protection:** comment and contact forms use Cloudflare Turnstile, which checks whether the visitor is human.` : ''}${analytics ? `\n- **Visitor statistics:** Cloudflare Web Analytics counts page views without cookies and without identifying you.` : ''}
- The site sets **no advertising or tracking cookies**. The only cookie is the site owner's sign-in cookie for the admin panel. If you switch between the light and dark theme, that choice is remembered only in your own browser.

## Legal basis

Comments and messages are processed because you send them and to respond to your request (KVKK art. 5/2-c and 5/2-f, legitimate interest). Notification emails are sent only with your explicit consent (the checkbox), which you can withdraw at any time. Abuse prevention relies on legitimate interest (art. 5/2-f).

## Where the data is kept and who receives it

The site runs on a server operated by the site owner. Images, database backups${turnstile ? ', bot checks' : ''}${analytics ? ', statistics' : ''} and outgoing emails are handled by Cloudflare, Inc., whose servers may be outside Turkey (KVKK art. 9). No data is sold or shared for marketing.

## How long it is kept

${comments ? `Published comments stay as long as they are on the site; rejected comments are deleted, and comments marked as spam are deleted automatically after ${keep.spam} days. The IP hashes kept with comments are deleted after ${keep.ip} days. ` : ''}Contact messages are deleted once they are no longer needed; those marked as spam are deleted automatically after ${keep.spam} days, and the IP hashes kept with them after ${keep.ip} days.${newsletter ? ` The record of which newsletter was sent to which address is deleted after ${keep.deliveries} days.` : ''} ${ratings ? `The IP hashes kept with review ratings are deleted after ${keep.ip} days; the ratings stay. ` : ''}Daily counts are deleted after ${keep.counters} days.${backups ? ` Daily database backups are kept for ${backups} days.` : ''}

## Your rights

Under KVKK art. 11 you can ask whether your data is processed, request information, correction or deletion, object to processing and claim compensation for unlawful processing. Write through the [contact form](${contact})${mail ? ` or to ${mail}` : ''}; I will reply within 30 days at the latest.`;
  }

  return `Bu metin, ${site} sitesinin hangi kişisel verileri, hangi amaçla işlediğini ve haklarınızı açıklar. 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) 10. maddesi uyarınca hazırlanmıştır.

## Veri sorumlusu

${site} sitesinin sahibi ${name}. [İletişim formundan](${contact})${mail ? ` ya da ${mail} adresinden` : ''} ulaşabilirsiniz.

## Hangi veriler, hangi amaçla işlenir

${comments ? `- **Yorumlar:** adınız ve yorumunuz herkese açık yayımlanır. E-posta adresi isteğe bağlıdır, yayımlanmaz ve kimseyle paylaşılmaz; yalnızca gerektiğinde size yanıt vermek ve kutuyu işaretlerseniz yorumunuz yayımlandığında size bir kez haber vermek için kullanılır.\n` : ''}- **İletişim formu:** adınız, e-posta adresiniz ve mesajınız yalnızca size yanıt vermek için saklanır.${newsletter ? `\n- **E-posta aboneliği:** abone olursanız e-posta adresiniz ve diliniz yalnızca size yeni yazıları ve ara sıra yazdığım bültenleri göndermek için saklanır. Abonelik, gelen kutunuzdaki bağlantıyla onayladığınızda başlar; her e-postada adresinizi silen tek tıkla çıkış bağlantısı bulunur; geriye yalnızca adresin geri döndürülemeyen özeti kalır, böylece yanlışlıkla yeniden eklenmezsiniz. Ne sıklıkla ya da hangi konularda e-posta alacağınızı seçerseniz bu seçim adresinizle birlikte saklanır. E-postalardaki bağlantılar tıklamaların sayılabilmesi için siteden geçer; yalnızca bağlantı başına toplam sayı tutulur, kimin tıkladığı tutulmaz. İzleme pikseli kullanılmaz; e-postayı açıp açmadığınız kaydedilmez.` : ''}
- **Ziyaret sayıları:** her sayfanın günde kaç kez açıldığı sayılır. Yalnızca sayfanın adresi ve gün saklanır (başka bir siteden geldiyseniz o sitenin alan adı da; hangi sayfadan geldiğiniz saklanmaz); IP adresi, çerez ya da ziyaretçi kimliği tutulmaz. Tarayıcınız izlenmek istemediğini bildiriyorsa hiçbir şey gönderilmez.
- **Site içi aramalar:** neyin eksik olduğunu görebilmem için aranan sözcükler gün başına sayılır. Kimin aradığı saklanmaz.
${ratings ? `- **İnceleme puanları:** bir incelemeye puan verirseniz puanınız, her ziyaretçinin bir kez sayılması ve puanını değiştirebilmesi için IP adresinizin geri çevrilemeyen, anahtarlı bir özetiyle saklanır; verdiğiniz puan tarayıcınızda da hatırlanır.\n` : ''}- **Kötüye kullanımın önlenmesi:** IP adresiniz olduğu gibi saklanmaz; istenmeyen gönderilerle mücadele için ${comments ? 'yorum ve iletişim mesajlarıyla' : 'iletişim mesajlarıyla'} birlikte yalnızca geri çevrilemeyen, anahtarlı bir özeti tutulur. Hız sınırı için istekler birkaç dakikalığına bellekte sayılır.
- **Şu anda sitede olanlar:** bir sayfa açık olduğu sürece site o sayfada birinin olduğunu bilir; böylece o an kaç kişinin burada olduğunu görebilirim. Sizi bir kez saymak için IP adresinizin ve tarayıcınızın geri çevrilemeyen bir özeti yalnızca bellekte tutulur; diske hiç yazılmaz ve siz ayrıldıktan sonra birkaç dakika içinde silinir. Tarayıcınız izlenmemeyi istiyorsa hiçbir şey gönderilmez.
- **Sayfa sayaçları:** site, sayfa görüntülemelerini, bağlantı tıklamalarını ve sayfa hızını (sayfanın ne kadar sürede yüklenip tepki verdiğini) çerez kullanmadan kendisi sayar. Yalnızca adres ve gün saklanır (ChatGPT, Perplexity gibi bir yapay zekâ asistanından geldiyseniz yalnızca asistanın adı; hız için yalnızca ölçülen değerler ve ekranın dar mı geniş mi olduğu); sizi tanımlayan hiçbir bilgi tutulmaz. Tarayıcınız izlenmemeyi istiyorsa (Do Not Track ya da Global Privacy Control) hiçbir şey gönderilmez.${turnstile ? `\n- **Bot koruması:** yorum ve iletişim formlarında ziyaretçinin insan olduğunu doğrulamak için Cloudflare Turnstile kullanılır.` : ''}${analytics ? `\n- **Ziyaretçi istatistiği:** Cloudflare Web Analytics sayfa görüntülemelerini çerez kullanmadan ve sizi tanımlamadan sayar.` : ''}
- Sitede **reklam ya da izleme çerezi yoktur**. Tek çerez, yönetim paneline giriş yapan site sahibinin oturum çerezidir. Açık ya da koyu temayı elle seçerseniz bu tercih yalnızca kendi tarayıcınızda saklanır.

## Hukuki sebep

Yorum ve mesajlar, bunları sizin göndermeniz ve talebinize yanıt verilmesi amacıyla işlenir (KVKK m. 5/2-c ve 5/2-f, meşru menfaat). Bildirim e-postası yalnızca açık rızanızla (onay kutusu) gönderilir; rızanızı dilediğiniz zaman geri alabilirsiniz. Kötüye kullanımın önlenmesi meşru menfaate dayanır (m. 5/2-f).

## Verilerin saklandığı yer ve aktarıldığı taraflar

Site, sahibinin yönettiği bir sunucuda çalışır. Görseller, veritabanı yedekleri${turnstile ? ', bot doğrulaması' : ''}${analytics ? ', istatistikler' : ''} ve giden e-postalar Cloudflare, Inc. hizmetleri üzerinden işlenir; bu hizmetlerin sunucuları yurt dışında bulunabilir (KVKK m. 9). Veriler satılmaz, pazarlama amacıyla paylaşılmaz.

## Saklama süresi

${comments ? `Yayımlanan yorumlar sitede kaldıkça saklanır; reddedilen yorumlar silinir, istenmeyen (spam) olarak ayrılanlar ${keep.spam} gün sonra kendiliğinden silinir. Yorumlarla tutulan IP özetleri ${keep.ip} gün sonra silinir. ` : ''}İletişim mesajları gereği kalmayınca silinir; istenmeyen (spam) olarak ayrılanlar ${keep.spam} gün, onlarla tutulan IP özetleri ${keep.ip} gün sonra kendiliğinden silinir.${newsletter ? ` Hangi bültenin hangi adrese gittiğinin kaydı ${keep.deliveries} gün sonra silinir.` : ''} ${ratings ? `İnceleme puanlarıyla tutulan IP özetleri ${keep.ip} gün sonra silinir; puanlar kalır. ` : ''}Günlük sayılar ${keep.counters} gün sonra silinir.${backups ? ` Günlük veritabanı yedekleri ${backups} gün tutulur.` : ''}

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
