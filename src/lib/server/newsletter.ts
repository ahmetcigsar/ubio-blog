// Yeni yazı bildirimi: çift onaylı e-posta aboneliği. Abone yalnızca kendi onayladığı adrese,
// yalnızca yeni yazı yayımlandığında e-posta alır; her e-postada tek tıkla çıkış bağlantısı bulunur.
import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull, lt, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path, type Locale } from '../i18n';
import { getSettings, siteIdentity } from './content';
import { sendEmail } from './email';
import { env } from './env';
import { plainExcerpt } from './markdown';
import { audit } from './audit';

const { subscribers, posts, postTranslations } = schema;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_GAP_MS = 60 * 60_000;
const ANNOUNCE_WINDOW_MS = 7 * 86_400_000;
/** Onaylanmayan abonelik isteği bu süreden sonra silinir. */
const UNCONFIRMED_KEEP_MS = 7 * 86_400_000;
/** Yazı son kaydedildikten bu kadar sonra duyurulur: yayımladıktan hemen sonra fark edilen bir hata
 *  düzeltilebilsin ya da yazı geri çekilebilsin diye. Gönderilen e-posta geri alınamaz. */
export const ANNOUNCE_GRACE_MS = 10 * 60_000;

export const validEmail = (email: string) => EMAIL.test(email.trim().toLowerCase());

/** Abonelik açık mı: Site ayarlarında kapatılmamış ve e-posta gönderimi kurulu (geliştirmede günlüğe yazılır). */
export const newsletterOn = () => getSettings().newsletter !== 'off' && (Boolean(env.email.token && env.email.from) || env.dev);

const site = () => new URL(env.siteUrl).hostname;
const manageUrl = (locale: Locale, key: 'onay' | 'cik', token: string) => `${env.siteUrl}${path(locale, 'subscribe')}?${key}=${token}`;

async function sendConfirmation(email: string, locale: Locale, token: string) {
  const url = manageUrl(locale, 'onay', token);
  await sendEmail({
    to: email,
    subject: locale === 'tr' ? `Aboneliğinizi onaylayın · ${site()}` : `Confirm your subscription · ${site()}`,
    text:
      locale === 'tr'
        ? `Merhaba,\n\n${site()} sitesinin yeni yazı bildirimlerine abone olmak için aşağıdaki bağlantıya tıklayın:\n${url}\n\nBu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; onaylanmayan adrese e-posta gönderilmez.`
        : `Hi,\n\nClick the link below to subscribe to new posts from ${site()}:\n${url}\n\nIf you did not ask for this, ignore this email; unconfirmed addresses never receive anything.`,
  });
}

/** Abonelik isteği. Adresin kayıtlı olup olmadığı dışarıya belli edilmez: her durumda aynı yanıt verilir. */
export async function subscribe(rawEmail: string, locale: Locale) {
  const email = rawEmail.trim().toLowerCase().slice(0, 200);
  if (!EMAIL.test(email)) return false;
  db.delete(subscribers).where(and(isNull(subscribers.confirmedAt), lt(subscribers.createdAt, new Date(Date.now() - UNCONFIRMED_KEEP_MS)))).run();
  const existing = db.select().from(subscribers).where(eq(subscribers.email, email)).get();
  if (existing?.confirmedAt) return true;
  if (existing) {
    // Onay bekleyen adrese kısa aralıklarla yeniden e-posta gönderilmez (başkasını rahatsız etmek için kullanılamasın).
    if (Date.now() - existing.createdAt.getTime() < RESEND_GAP_MS) return true;
    db.update(subscribers).set({ createdAt: new Date(), locale }).where(eq(subscribers.id, existing.id)).run();
    await sendConfirmation(email, locale, existing.token);
    return true;
  }
  const token = randomBytes(24).toString('base64url');
  db.insert(subscribers).values({ email, locale, token }).run();
  await sendConfirmation(email, locale, token);
  return true;
}

export const subscriberByToken = (token: string) => (token ? db.select().from(subscribers).where(eq(subscribers.token, token.slice(0, 80))).get() ?? null : null);

export function confirmSubscription(token: string) {
  const s = subscriberByToken(token);
  if (!s) return false;
  if (!s.confirmedAt) db.update(subscribers).set({ confirmedAt: new Date() }).where(eq(subscribers.id, s.id)).run();
  return true;
}

export function unsubscribe(token: string) {
  const s = subscriberByToken(token);
  if (!s) return false;
  db.delete(subscribers).where(eq(subscribers.id, s.id)).run();
  return true;
}

export const listSubscribers = () => db.select().from(subscribers).orderBy(desc(subscribers.createdAt)).all();
export function deleteSubscriber(id: number) {
  const s = db.select().from(subscribers).where(eq(subscribers.id, id)).get();
  if (s) db.delete(subscribers).where(eq(subscribers.id, id)).run();
  return s ?? null;
}

let announcing = false;
/** Yayımlanmış ama henüz duyurulmamış yazıları onaylı abonelere gönderir. Her yazı bir kez duyurulur.
 *  Yazı son kayıttan ANNOUNCE_GRACE_MS sonra, beş dakikalık turlardan birinde gider; bu süre içinde
 *  taslağa alınan yazı duyurulmaz. Zamanlanmış yazılar yayın saati gelince bir sonraki turda gönderilir. */
export async function announceNewPosts() {
  if (announcing) return;
  announcing = true;
  try {
    const due = db
      .select()
      .from(posts)
      // Duyurusu kapatılan yazı işaretlenmeden atlanır: anahtar sonradan açılırsa (süre dolmadıysa) duyurulur.
      .where(and(eq(posts.status, 'published'), eq(posts.announce, true), lte(posts.publishedAt, new Date()), lte(posts.updatedAt, new Date(Date.now() - ANNOUNCE_GRACE_MS)), isNull(posts.notifiedAt)))
      .all();
    for (const post of due) {
      // Önce işaretlenir: gönderim sırasında sunucu yeniden başlasa da aynı yazı iki kez gitmez.
      db.update(posts).set({ notifiedAt: new Date() }).where(eq(posts.id, post.id)).run();
      // Abonelik kapalıyken ya da geçmiş tarihle yayımlanan yazılar sonradan duyurulmaz.
      if (!newsletterOn() || !post.publishedAt || Date.now() - post.publishedAt.getTime() > ANNOUNCE_WINDOW_MS) continue;
      const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, post.id)).all();
      const subs = db.select().from(subscribers).where(isNotNull(subscribers.confirmedAt)).all();
      let sent = 0;
      for (const sub of subs) {
        // Abonenin dilinde çeviri yoksa yazının bulunduğu dil gönderilir.
        const tr = trs.find((t) => t.locale === sub.locale) ?? trs[0];
        if (!tr) continue;
        const l = tr.locale;
        const url = env.siteUrl + path(l, 'posts', tr.slug);
        const out = manageUrl(sub.locale, 'cik', sub.token);
        const name = siteIdentity(l).name;
        const excerpt = tr.excerpt || plainExcerpt(tr.body, 280);
        try {
          await sendEmail({
            to: sub.email,
            subject: tr.title,
            text:
              l === 'tr'
                ? `${name} yeni bir yazı yayımladı:\n\n${tr.title}\n\n${excerpt}\n\nOkumak için: ${url}\n\n—\nBu e-postayı ${site()} yeni yazı bildirimlerine abone olduğunuz için aldınız.\nAbonelikten çıkmak için: ${out}`
                : `${name} published a new post:\n\n${tr.title}\n\n${excerpt}\n\nRead it here: ${url}\n\n—\nYou received this because you subscribed to new posts from ${site()}.\nUnsubscribe: ${out}`,
            headers: { 'List-Unsubscribe': `<${out}>` },
          });
          sent++;
        } catch (err) {
          console.error('[abonelik] duyuru gönderilemedi:', err);
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      if (sent) audit('duyuru', `${trs[0]?.title ?? `#${post.id}`} · ${sent} abone`);
    }
  } catch (err) {
    console.error('[abonelik]', err);
  } finally {
    announcing = false;
  }
}

/** Beş dakikada bir duyurulacak yazı var mı diye bakar (zamanlanmış yazılar için). */
export function startNewsletterSchedule() {
  const g = globalThis as { __newsletterTimer?: ReturnType<typeof setInterval> };
  if (g.__newsletterTimer) return;
  g.__newsletterTimer = setInterval(() => void announceNewPosts(), 5 * 60_000);
  g.__newsletterTimer.unref?.();
  setTimeout(() => void announceNewPosts(), 30_000).unref?.();
}
