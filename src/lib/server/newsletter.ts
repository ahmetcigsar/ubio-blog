// E-bülten gönderimi: yeni yazı duyuruları (tek tek, haftalık ya da aylık özet), panelden yazılan bültenler, kuyruk ve arşiv.
// Aboneler subscribers.ts'te, e-posta şablonu newsletter-mail.ts'te, ayarlar ve özet takvimi newsletter-config.ts'tedir.
//
// Her e-posta bir "gönderim"dir (newsletter_issues). Gönderim başlarken alıcılar için birer teslim kaydı açılır
// (newsletter_deliveries); kuyruk bu kayıtları sırayla işler. Sunucu gönderimin ortasında yeniden başlarsa kuyruk kaldığı
// yerden sürer; başarısız teslimler sonraki turlarda MAX_ATTEMPTS kez denenir. Adresi kalıcı olarak reddeden alıcı
// yeniden denenmez; art arda gelen sağlayıcı hatasında gönderim kendiliğinden duraklar ve bir süre sonra yeniden denenir.
import { pt } from '../pt';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { LetterText } from '../../db/schema';
import { allLanguages, defaultLocale, fallbacks, isLocale, language, type Locale } from '../i18n';
import { audit } from './audit';
import { sendEmail } from './email';
import { env } from './env';
import { onShutdown, shuttingDown } from './lifecycle';
import { moduleOn } from './modules';
import {
  cadenceLabel, cleanEmail, liveLocale, NewsletterError, newsletterMode, newsletterOn, newsletterSettings, nextSlot, validEmail,
} from './newsletter-config';
import {
  buildDigestMail, buildLetterMail, buildPostMail, plainLink, sampleUrls, senderOptions, subscriberUrls, type ImageRow, type LetterContent, type Link, type Mail, type MailPost, type Urls,
} from './newsletter-mail';
import { runWelcomeSteps } from './newsletter-steps';
import { hmac, limitIp, rateLimit, safeEqual } from './security';
import { activeSubscribers, audienceCount, clearBounces, noteBounce, purgeUnconfirmed, SEND_GAP_MS, sendErrorKind, sendPendingConfirmations, sleep, type Subscriber } from './subscribers';

export * from './newsletter-config';
export { buildDigestMail, buildLetterMail, buildPostMail, letterForWeb, letterHtml, welcomeMail } from './newsletter-mail';
export * from './subscribers';

const { subscribers, posts, postTranslations, images, newsletterIssues: issues, newsletterDeliveries: deliveries, newsletterLinks: links } = schema;
export type Issue = typeof issues.$inferSelect;
type Translation = typeof postTranslations.$inferSelect;

/** Bu süreden eski bir tarihle yayımlanan yazı duyurulmaz. */
const ANNOUNCE_WINDOW_MS = 7 * 86_400_000;
/** Yazı son kaydedildikten bu kadar sonra duyurulur: yayımladıktan hemen sonra fark edilen bir hata
 *  düzeltilebilsin ya da yazı geri çekilebilsin diye. Gönderilen e-posta geri alınamaz. */
export const ANNOUNCE_GRACE_MS = 10 * 60_000;
/** Başarısız teslim bu kadar denenir (turlar beş dakika arayla). */
export const MAX_ATTEMPTS = 3;
/** Art arda bu kadar sağlayıcı hatasında gönderim kendiliğinden duraklar… */
const BREAK_AFTER = 5;
/** …bu kadar sonra yeniden denenir… */
const RESUME_AFTER_MS = 30 * 60_000;
/** …ve başlangıcından bu kadar sonra artık kendiliğinden sürmez. */
const RESUME_WINDOW_MS = 48 * 3600_000;

// --- Gönderimlerin içeriği ---

/** Abonenin diline en uygun çeviri: sırayla yedek diller, o da yoksa yazının bulunduğu dil. Kapalı dil seçilmez. */
function pickTranslation(trs: Translation[], locale: Locale) {
  const open = trs.filter((x) => isLocale(x.locale));
  return fallbacks(locale).map((l) => open.find((x) => x.locale === l)).find(Boolean) ?? open[0] ?? null;
}

/** Gönderilebilir yazılar (yayında, çöpte değil) çevirileri ve kapaklarıyla. */
function loadPosts(ids: number[]) {
  if (!ids.length) return [];
  const rows = db.select().from(posts).where(and(inArray(posts.id, ids), eq(posts.status, 'published'), isNull(posts.deletedAt))).all();
  return ids
    .map((id) => rows.find((r) => r.id === id))
    .filter((p): p is typeof posts.$inferSelect => Boolean(p))
    .map((p) => ({
      post: p,
      trs: db.select().from(postTranslations).where(eq(postTranslations.postId, p.id)).all(),
      cover: p.coverImageId ? db.select().from(images).where(eq(images.id, p.coverImageId)).get() ?? null : null,
    }));
}
const asMail = (tr: Translation, cover: ImageRow | null): MailPost => ({ ...tr, cover });

/** Alıcı: dili ve istediği kategoriler (boşsa hepsi). */
type Recipient = Pick<Subscriber, 'locale' | 'categories'>;
const wants = (who: Pick<Subscriber, 'categories'>, categoryId: number | null) => !who.categories.length || (categoryId !== null && who.categories.includes(categoryId));

/** Bültenin bir abonenin dilindeki metni: sırayla yedek diller, hiçbiri yoksa bültenin ana dili. */
export function letterFor(issue: Pick<Issue, 'subject' | 'preheader' | 'body' | 'locale' | 'translations'>, locale: Locale): LetterContent {
  const own = { subject: issue.subject, preheader: issue.preheader, body: issue.body, locale: issue.locale };
  for (const l of fallbacks(locale)) {
    if (l === issue.locale) return own;
    const tr = issue.translations[l];
    if (tr?.subject?.trim() && tr.body?.trim() && isLocale(l)) return { subject: tr.subject, preheader: tr.preheader ?? '', body: tr.body, locale: l };
  }
  return own;
}
/** Özetin başındaki notun bir dildeki metni. */
const digestNote = (issue: Issue, locale: Locale) => fallbacks(locale).map((l) => (l === issue.locale ? issue.body : issue.translations[l]?.body)).find((x) => x?.trim()) ?? '';

/** Gönderimin bir abone için e-postasını kuran işlev; içerik kalmadıysa null. */
function builderFor(issue: Issue, link: Link): (who: Recipient, urls: Urls) => Mail | null {
  if (issue.kind === 'letter') return (who, urls) => buildLetterMail(letterFor(issue, who.locale), urls, link);
  const items = loadPosts(issue.postIds);
  if (issue.kind === 'post')
    return (who, urls) => {
      const it = items[0];
      const tr = it && pickTranslation(it.trs, who.locale);
      return tr ? buildPostMail(asMail(tr, it.cover), urls, link) : null;
    };
  return (who, urls) => {
    const list = items.filter((it) => wants(who, it.post.categoryId)).map((it) => ({ tr: pickTranslation(it.trs, who.locale), cover: it.cover })).filter((x) => x.tr).map((x) => asMail(x.tr!, x.cover));
    return list.length ? buildDigestMail(who.locale, list, urls, link, { cadence: issue.cadence, note: digestNote(issue, who.locale) }) : null;
  };
}

/** Bağlantılar her gönderim için bir kez kaydedilir; e-postada /api/eb/<kimlik> sayaç adresi kullanılır. */
function tracker(issueId: number): Link {
  const memo = new Map<string, string>();
  return (url) => {
    if (!/^https?:\/\//i.test(url)) return url;
    let out = memo.get(url);
    if (!out) {
      const u = url.slice(0, 2000);
      db.insert(links).values({ issueId, url: u }).onConflictDoNothing().run();
      const row = db.select({ id: links.id }).from(links).where(and(eq(links.issueId, issueId), eq(links.url, u))).get()!;
      out = `${env.siteUrl}/api/eb/${row.id}`;
      memo.set(url, out);
    }
    return out;
  };
}

/** Sayaç adresinin hedefi; tıklama sayılır (kimin tıkladığı tutulmaz). `ip`: aynı ağdan aynı bağlantıya günde bir, bütün bağlantılara
 *  saatte 60 tıklama sayılır (sıralı kimliklerle sayaç şişirilemesin); adres yalnızca bellekteki sınırda durur. Yönlendirme her durumda yapılır. */
export function followLink(id: number, ip = '') {
  const row = db.select().from(links).where(eq(links.id, id)).get();
  if (!row) return null;
  if (limitIp('eb', ip, 60, 3600_000) && limitIp(`eb:${id}`, ip, 1, 86_400_000)) {
    db.update(links).set({ clicks: sql`${links.clicks} + 1` }).where(eq(links.id, id)).run();
  }
  return row.url;
}

// --- Tarayıcıda görüntüleme ---
// Bültenlerin ve özetlerin altındaki bağlantı: imzalı olduğu için yalnızca e-postayı alan (ya da kendisine iletilen) açar.

const viewKey = (id: number, locale: Locale) => hmac(`bulten-goster:${id}:${locale}`).slice(0, 32);
export const viewUrl = (id: number, locale: Locale) => `${env.siteUrl}/api/eb/view/${id}-${locale}-${viewKey(id, locale)}`;
/** Adresteki anahtar → e-postanın kişiye özel bağlantı taşımayan HTML'i. */
export function onlineView(raw: string) {
  const [, id, locale, key] = raw.match(/^(\d{1,9})-([A-Za-z0-9-]{2,30})-([0-9a-f]{32})$/) ?? [];
  if (!id || !locale || !key || !safeEqual(key, viewKey(Number(id), locale))) return null;
  const issue = getIssue(Number(id));
  if (!issue || issue.status === 'draft') return null;
  return builderFor(issue, plainLink)({ locale, categories: [] }, { out: '' })?.html ?? null;
}

// --- Kuyruk ---

const getIssue = (id: number) => db.select().from(issues).where(eq(issues.id, id)).get() ?? null;

/** Gönderimin alıcıları: bültende seçilen kitle; duyuru ve özette sıklığı ve kategorileri uyan aboneler. */
function recipientsOf(issue: Issue) {
  if (issue.kind === 'letter') return activeSubscribers(issue.audience);
  const categories = db.select({ id: posts.categoryId }).from(posts).where(inArray(posts.id, issue.postIds.length ? issue.postIds : [0])).all().map((r) => r.id);
  const mode = newsletterMode();
  const rhythm = (s: Subscriber) =>
    issue.kind === 'post' ? (s.frequency === 'default' ? mode : s.frequency) === 'each' : s.frequency === issue.cadence || (issue.includesDefault && s.frequency === 'default');
  return activeSubscribers().filter((s) => rhythm(s) && categories.some((c) => wants(s, c)));
}
export const digestAudience = (id: number) => {
  const issue = getIssue(id);
  return issue ? recipientsOf(issue).length : 0;
};

/** Gönderimi başlatır: o anki alıcılar için teslim kayıtları açılır; kuyruk sonraki turda gönderir. */
function startIssue(id: number) {
  const issue = getIssue(id);
  if (!issue || issue.status !== 'draft') return 0;
  const subs = recipientsOf(issue);
  db.transaction((tx) => {
    for (const s of subs) tx.insert(deliveries).values({ issueId: id, subscriberId: s.id }).onConflictDoNothing().run();
    tx.update(issues).set({ status: subs.length ? 'sending' : 'sent', recipients: subs.length, startedAt: new Date(), updatedAt: new Date(), finishedAt: subs.length ? null : new Date() }).where(eq(issues.id, id)).run();
  });
  return subs.length;
}

/** Yazıların "kaç aboneye duyuruldu" sayısı gönderimle birlikte ilerler. Yazı hem tek başına hem özetlerle gitmiş olabilir. */
function syncPostCounts(issue: Issue) {
  if (issue.kind === 'letter') return;
  for (const id of issue.postIds) {
    const n = db.select({ n: sql<number>`coalesce(sum(${issues.sentCount}), 0)` }).from(issues).where(and(ne(issues.kind, 'letter'), sql`exists (select 1 from json_each(${issues.postIds}) where value = ${id})`)).get()?.n ?? 0;
    db.update(posts).set({ notifiedCount: n }).where(eq(posts.id, id)).run();
  }
}

function finishIfDone(id: number) {
  const left = db.select({ n: sql<number>`count(*)` }).from(deliveries).where(and(eq(deliveries.issueId, id), inArray(deliveries.status, ['pending', 'sending']))).get()?.n ?? 0;
  return !left && Boolean(db.update(issues).set({ status: 'sent', finishedAt: new Date(), updatedAt: new Date() }).where(and(eq(issues.id, id), eq(issues.status, 'sending'))).returning({ id: issues.id }).get());
}

let running: Promise<void> | null = null;
let again = false;
// Kapanırken süren tur beklenir; tur her e-postadan önce kapanmaya bakıp durur.
onShutdown(() => running);
/** Bir teslimin sahiplenilmesinden bu kadar sonra hâlâ "gönderiliyor"daysa süreç yarıda kalmıştır. */
const CLAIM_LEASE_MS = 15 * 60_000;
/** Gönderilmekte olan bültenlerin bekleyen teslimlerini işler. Modül pasifken ya da e-posta kurulu değilken bekler.
 *  Kuyruk çalışırken yeni bir gönderim başlarsa o da aynı turda, sıradakilerden sonra işlenir. */
export function processQueue(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await drain();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

const bumpFailed = (id: number, by = 1) => void db.update(issues).set({ failedCount: sql`max(0, ${issues.failedCount} + ${by})` }).where(eq(issues.id, id)).run();

/** Yarıda kalan sahiplenmeler (gönderim sırasında süreç durdu): e-posta gitmiş olabileceği için yeniden
 *  denenmez, başarısız sayılır ve gerekçesi yazılır. */
function releaseStaleClaims() {
  const stale = db
    .update(deliveries)
    .set({ status: 'failed', attempts: MAX_ATTEMPTS, error: pt('The server stopped while sending; not tried again so that it is not sent twice.') })
    .where(and(eq(deliveries.status, 'sending'), lt(deliveries.claimedAt, new Date(Date.now() - CLAIM_LEASE_MS))))
    .returning({ issueId: deliveries.issueId })
    .all();
  for (const { issueId } of stale) bumpFailed(issueId);
}

/** Hata yüzünden kendiliğinden duraklayan gönderimler bir süre sonra yeniden denenir. */
function resumeBroken() {
  db.update(issues)
    .set({ status: 'sending', pauseReason: null, updatedAt: new Date() })
    .where(and(eq(issues.status, 'paused'), isNotNull(issues.pauseReason), lte(issues.updatedAt, new Date(Date.now() - RESUME_AFTER_MS)), gt(issues.startedAt, new Date(Date.now() - RESUME_WINDOW_MS))))
    .run();
}

/** Bir gönderimin bekleyen teslimleri. `false`: bütün kuyruk dursun (modül kapandı, sunucu kapanıyor, sağlayıcı yanıt vermiyor). */
async function drainIssue(issue: Issue): Promise<boolean> {
  const build = builderFor(issue, tracker(issue.id));
  const online = issue.kind !== 'post';
  const pending = db
    .select({ sub: subscribers, attempts: deliveries.attempts })
    .from(deliveries)
    .innerJoin(subscribers, eq(subscribers.id, deliveries.subscriberId))
    .where(and(eq(deliveries.issueId, issue.id), eq(deliveries.status, 'pending')))
    .all();
  const keyOf = (id: number) => and(eq(deliveries.issueId, issue.id), eq(deliveries.subscriberId, id));
  /** Art arda sağlayıcı hatası alan teslimler ve önceki deneme sayıları. */
  const streak: { id: number; attempts: number; failed: boolean }[] = [];
  for (const { sub: listed, attempts } of pending) {
    if (!newsletterOn() || shuttingDown()) return false;
    // Panelden duraklatılmış ya da iptal edilmiş olabilir.
    if (getIssue(issue.id)?.status !== 'sending') return true;
    // Uzun süren gönderimde abone bu arada dilini ya da adresini değiştirmiş, çıkmış olabilir.
    const sub = db.select().from(subscribers).where(eq(subscribers.id, listed.id)).get();
    if (!sub) continue;
    const key = keyOf(sub.id);
    if (sub.stoppedAt) {
      db.update(deliveries).set({ status: 'failed', attempts: MAX_ATTEMPTS, error: pt('Sending to this address was stopped.') }).where(key).run();
      bumpFailed(issue.id);
      continue;
    }
    // Önce sahiplenilir: aynı veritabanını kullanan ikinci bir süreç (örtüşen dağıtım) aynı aboneye göndermez.
    const claimed = db.update(deliveries).set({ status: 'sending', claimedAt: new Date() }).where(and(key, eq(deliveries.status, 'pending'))).returning({ id: deliveries.subscriberId }).get();
    if (!claimed) continue;
    const urls = subscriberUrls(sub, issue.id);
    const mail = build(sub, online ? { ...urls, view: viewUrl(issue.id, liveLocale(sub.locale)) } : urls);
    if (!mail) {
      // Yazı yayından kalkmış ya da silinmiş: yeniden denemek bir şey değiştirmez.
      db.update(deliveries).set({ status: 'failed', attempts: MAX_ATTEMPTS, error: pt('The content is no longer published.') }).where(key).run();
      bumpFailed(issue.id);
      continue;
    }
    try {
      await sendEmail({ to: sub.email, ...mail, ...senderOptions(), headers: { 'List-Unsubscribe': `<${urls.out}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
      db.update(deliveries).set({ status: 'sent', sentAt: new Date(), attempts: attempts + 1, error: null }).where(key).run();
      db.update(issues).set({ sentCount: sql`${issues.sentCount} + 1`, updatedAt: new Date() }).where(eq(issues.id, issue.id)).run();
      clearBounces(sub.id);
      streak.length = 0;
    } catch (err) {
      const message = String((err as Error)?.message ?? err).slice(0, 300);
      const gone = sendErrorKind(err) === 'address';
      const failed = gone || attempts + 1 >= MAX_ATTEMPTS;
      console.error('[newsletter] could not be sent:', err);
      db.update(deliveries).set({ status: failed ? 'failed' : 'pending', attempts: gone ? MAX_ATTEMPTS : attempts + 1, error: message }).where(key).run();
      if (failed) bumpFailed(issue.id);
      if (gone) {
        noteBounce(sub.id);
        streak.length = 0;
      } else {
        streak.push({ id: sub.id, attempts, failed });
        if (streak.length >= BREAK_AFTER) {
          // Sorun alıcılarda değil: bu denemeler sayılmaz, gönderim duraklar.
          for (const x of streak) db.update(deliveries).set({ status: 'pending', attempts: x.attempts }).where(keyOf(x.id)).run();
          bumpFailed(issue.id, -streak.filter((x) => x.failed).length);
          db.update(issues).set({ status: 'paused', pauseReason: message, updatedAt: new Date() }).where(and(eq(issues.id, issue.id), eq(issues.status, 'sending'))).run();
          return false;
        }
      }
    }
    await sleep(SEND_GAP_MS);
  }
  return true;
}

async function drain() {
  try {
    releaseStaleClaims();
    resumeBroken();
    for (const { id } of db.select({ id: issues.id }).from(issues).where(eq(issues.status, 'sending')).orderBy(issues.id).all()) {
      if (!newsletterOn()) return;
      const issue = getIssue(id);
      if (issue?.status !== 'sending') continue;
      const go = await drainIssue(issue);
      const after = getIssue(id);
      if (!after) continue;
      syncPostCounts(after);
      if (!go) return;
      if (finishIfDone(id) && after.sentCount) audit(after.kind === 'letter' ? 'bulten-gitti' : 'duyuru', pt('{title} · {n} {n|subscriber|subscribers}', { title: issueTitle(after), n: after.sentCount }));
    }
  } catch (err) {
    console.error('[newsletter]', err);
  }
}

/** Süren gönderimi durdurur; kalan teslimler bekler. */
export function pauseIssue(id: number) {
  if (!db.update(issues).set({ status: 'paused', pauseReason: null, updatedAt: new Date() }).where(and(eq(issues.id, id), eq(issues.status, 'sending'))).returning({ id: issues.id }).get()) throw new NewsletterError(pt('This delivery is not in progress.'));
}
export function resumeIssue(id: number) {
  if (!db.update(issues).set({ status: 'sending', pauseReason: null, updatedAt: new Date() }).where(and(eq(issues.id, id), eq(issues.status, 'paused'))).returning({ id: issues.id }).get()) throw new NewsletterError(pt('This delivery is not paused.'));
  void processQueue();
}
/** Gönderimi bitirir: henüz gitmemiş olanlara gönderilmez. Gitmiş e-postalar geri alınamaz. */
export function cancelIssue(id: number) {
  const hit = db.update(issues).set({ status: 'cancelled', pauseReason: null, finishedAt: new Date(), updatedAt: new Date() }).where(and(eq(issues.id, id), inArray(issues.status, ['sending', 'paused']))).returning().get();
  if (!hit) throw new NewsletterError(pt('This delivery is not in progress.'));
  db.delete(deliveries).where(and(eq(deliveries.issueId, id), eq(deliveries.status, 'pending'))).run();
  return hit;
}
/** Sağlayıcı hatası yüzünden duraklamış gönderimler (Özet'teki uyarı için). */
export const brokenIssues = () => db.select().from(issues).where(and(eq(issues.status, 'paused'), isNotNull(issues.pauseReason))).all();

// --- Yeni yazıların duyurusu ---

const digestDrafts = () => db.select().from(issues).where(and(eq(issues.kind, 'digest'), eq(issues.status, 'draft'))).orderBy(issues.id).all();
/** Sitenin düzenine göre biriken özet (en fazla bir tane). Yalnızca kendisi özet seçmiş abonelere gidecek olanlar sayılmaz. */
export const pendingDigest = () => digestDrafts().find((d) => d.includesDefault) ?? null;
/** Özette sırada bekleyen yazılar: duyuru işareti konmuştur ama e-posta henüz gitmemiştir. */
export const queuedPostIds = () => new Set(pendingDigest()?.postIds ?? []);

/** Yazı özete eklendiğinde ya da eklenecekken özetin gideceği an. */
export function digestSlotFor(ready: Date) {
  const draft = pendingDigest();
  const mode = newsletterMode();
  const cadence = draft?.cadence ?? (mode === 'monthly' ? 'monthly' : 'weekly');
  const slot = draft ? nextSlot(cadence, draft.createdAt) : null;
  return slot && slot > ready ? slot : nextSlot(cadence, ready);
}

/** Duyurusu gelen yazılar: yayında, duyuru açık, henüz işlenmemiş ve son kayıttan bu yana bekleme süresi dolmuş. */
const duePosts = () =>
  db
    .select()
    .from(posts)
    // Duyurusu kapatılan yazı işaretlenmeden atlanır: anahtar sonradan açılırsa (süre dolmadıysa) duyurulur.
    .where(and(eq(posts.status, 'published'), eq(posts.announce, true), isNull(posts.deletedAt), lte(posts.publishedAt, new Date()), lte(posts.updatedAt, new Date(Date.now() - ANNOUNCE_GRACE_MS)), isNull(posts.notifiedAt)))
    .all();

const titleOfPost = (id: number) => {
  const trs = db.select({ locale: postTranslations.locale, title: postTranslations.title }).from(postTranslations).where(eq(postTranslations.postId, id)).all();
  return (trs.find((x) => x.locale === defaultLocale()) ?? trs[0])?.title ?? `#${id}`;
};

/** Duyurusu gelen yazıları gönderime dönüştürür. Sitenin düzeni ne olursa olsun abone başka bir sıklık seçmiş olabilir:
 *  yazı hem tek başına ("her yazı" isteyenlere) gider hem de isteyeni olan özetlere eklenir. Zamanı gelmiş özet de burada
 *  başlatılır. Her yazı bir kez işlenir; geçmiş tarihle yayımlananlar duyurulmaz. */
export function queueDuePosts() {
  const mode = newsletterMode();
  // Sitenin düzeni değiştiyse eski düzenin biriktirdiği özet hemen gider: yeni yazılar başka alıcılarla karışmasın.
  if (newsletterOn()) for (const d of digestDrafts()) if (d.includesDefault !== (mode === d.cadence)) startDigest(d.id);
  const chosen = new Set(db.selectDistinct({ f: subscribers.frequency }).from(subscribers).where(and(isNotNull(subscribers.confirmedAt), isNull(subscribers.stoppedAt))).all().map((r) => r.f));
  for (const post of duePosts()) {
    // İşaretleme ve kuyruğa alma tek işlemdir: arada süreç durursa yazı ne iki kez duyurulur ne de duyurusuz kalır.
    // (Zamanlanmış yazının arama motorlarına bildirimi posts.ts'teki yayın turundadır.)
    db.transaction(() => {
      db.update(posts).set({ notifiedAt: new Date(), notifiedCount: 0 }).where(eq(posts.id, post.id)).run();
      if (!newsletterOn() || !post.publishedAt || Date.now() - post.publishedAt.getTime() > ANNOUNCE_WINDOW_MS) return;
      for (const cadence of ['weekly', 'monthly'] as const) {
        if (mode !== cadence && !chosen.has(cadence)) continue;
        const draft = digestDrafts().find((d) => d.cadence === cadence);
        if (draft) db.update(issues).set({ postIds: [...draft.postIds, post.id], updatedAt: new Date() }).where(eq(issues.id, draft.id)).run();
        else db.insert(issues).values({ kind: 'digest', cadence, includesDefault: mode === cadence, locale: defaultLocale(), subject: cadenceLabel(cadence), postIds: [post.id] }).run();
      }
      if (mode === 'each' || chosen.has('each')) {
        const id = db.insert(issues).values({ kind: 'post', subject: titleOfPost(post.id), postIds: [post.id] }).returning({ id: issues.id }).get().id;
        startIssue(id);
      }
    });
  }
  // Zamanı gelen özetler.
  if (newsletterOn()) for (const d of digestDrafts()) if (Date.now() >= nextSlot(d.cadence, d.createdAt).getTime()) startDigest(d.id);
}

/** Özeti hemen başlatır; bu arada yayından kalkan ya da duyurusu kapatılan yazılar çıkarılır. */
export function startDigest(id: number) {
  const draft = getIssue(id);
  if (!draft || draft.kind !== 'digest' || draft.status !== 'draft') return 0;
  const live = loadPosts(draft.postIds).filter((x) => x.post.announce).map((x) => x.post.id);
  if (!live.length) {
    db.delete(issues).where(eq(issues.id, id)).run();
    return 0;
  }
  db.update(issues).set({ postIds: live, subject: live.map(titleOfPost).join(' · ').slice(0, 200) }).where(eq(issues.id, id)).run();
  return startIssue(id);
}

/** Özetlerde bekleyen yazıyı çıkarır (duyuru iptali). Sitenin özetinde bekliyorsa `true`. */
export function removeFromDigest(postId: number) {
  let main = false;
  for (const draft of digestDrafts()) {
    if (!draft.postIds.includes(postId)) continue;
    main ||= draft.includesDefault;
    const rest = draft.postIds.filter((x) => x !== postId);
    if (rest.length) db.update(issues).set({ postIds: rest, updatedAt: new Date() }).where(eq(issues.id, draft.id)).run();
    else db.delete(issues).where(eq(issues.id, draft.id)).run();
  }
  return main;
}

/** Özetin başına konacak not, dil başına. */
export function saveDigestNote(id: number, notes: Record<Locale, string>) {
  const issue = getIssue(id);
  if (!issue || issue.kind !== 'digest' || issue.status !== 'draft') throw new NewsletterError(pt('Only the note of a digest that has not been sent can be changed.'));
  const main = defaultLocale();
  const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, 5000) : '');
  const translations = Object.fromEntries(allLanguages().filter((l) => l.code !== main && clean(notes[l.code])).map((l) => [l.code, { body: clean(notes[l.code]) }]));
  // `updatedAt` değişmez: özetin takvimi açıldığı andan işler, bu yalnızca metindir.
  db.update(issues).set({ locale: main, body: clean(notes[main]), translations }).where(eq(issues.id, id)).run();
}

/** Zamanı gelen bülten taslaklarını gönderir. Gönderilemeyen (konu boş, alıcı yok) taslağın zamanlaması kalkar
 *  ve hata hareket kaydına yazılır; taslak silinmez. */
export function sendScheduled(now = new Date()) {
  if (!newsletterOn()) return 0;
  const due = db.select().from(issues).where(and(eq(issues.kind, 'letter'), eq(issues.status, 'draft'), isNotNull(issues.sendAt), lte(issues.sendAt, now))).all();
  let started = 0;
  for (const issue of due) {
    db.update(issues).set({ sendAt: null }).where(eq(issues.id, issue.id)).run();
    try {
      const n = sendIssueNow(issue.id);
      audit('bulten-gonder', pt('{v1} · {n} {n|subscriber|subscribers} (scheduled)', { v1: issue.subject.slice(0, 80), n }));
      started++;
    } catch (err) {
      audit('bulten-gonder', pt('The scheduled newsletter could not be sent: {message}', { message: (err as Error).message }).slice(0, 300));
    }
  }
  return started;
}

/** Bülten taslağını ileri bir zamana kurar (`null`: zamanlamayı kaldırır). */
export function scheduleLetter(id: number, at: Date | null) {
  const issue = getIssue(id);
  if (!issue || issue.kind !== 'letter' || issue.status !== 'draft') throw new NewsletterError(pt('Only newsletter drafts can be scheduled.'));
  if (at) {
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) throw new NewsletterError(pt('The sending time must be at least one minute from now.'));
    assertLetter(issue);
  }
  db.update(issues).set({ sendAt: at, updatedAt: new Date() }).where(eq(issues.id, id)).run();
}
function assertLetter(issue: Issue) {
  if (!issue.subject.trim()) throw new NewsletterError(pt('Enter the subject of the newsletter.'));
  if (!issue.body.trim()) throw new NewsletterError(pt('The newsletter has no text.'));
}

/** Beş dakikalık tur: onay e-postaları, duyurusu gelen yazılar, zamanı gelen bültenler, hoş geldin dizisi ve kuyruk. */
export async function newsletterTick() {
  try {
    purgeUnconfirmed();
    queueDuePosts();
    sendScheduled();
    await sendPendingConfirmations();
  } catch (err) {
    console.error('[newsletter]', err);
  }
  await processQueue();
  await runWelcomeSteps().catch((err) => console.error('[newsletter]', err));
}
/** Eski adıyla: yayımlanmış yazıları duyurur ve kuyruğu işler. */
export const announceNewPosts = newsletterTick;

// --- Panelden yazılan bültenler ---

const cleanAudience = (v: unknown) => (typeof v === 'string' && v !== 'all' && allLanguages().some((l) => l.code === v) ? v : 'all');
const cleanLocale = (v: unknown) => (typeof v === 'string' && allLanguages().some((l) => l.code === v) ? v : defaultLocale());

export interface LetterInput { subject?: unknown; preheader?: unknown; body?: unknown; locale?: unknown; audience?: unknown; /** Diğer dillerdeki metinler: dil kodu → { subject, preheader, body }. */ translations?: unknown }

const letterFields = (v: LetterText | LetterInput) => ({
  subject: String(v.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
  preheader: String(v.preheader ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
  body: String(v.body ?? '').replace(/\r\n?/g, '\n').slice(0, 100_000),
});
/** Formdan ya da düzenleyiciden gelen bülten: temizlenmiş alanlar. */
export function cleanLetter(input: LetterInput) {
  const locale = cleanLocale(input.locale);
  const raw = input.translations && typeof input.translations === 'object' ? (input.translations as Record<string, LetterText>) : {};
  const translations: Record<Locale, LetterText> = {};
  for (const [code, v] of Object.entries(raw)) {
    if (code === locale || !language(code) || !v || typeof v !== 'object') continue;
    const f = letterFields(v);
    if (f.subject || f.preheader || f.body.trim()) translations[code] = f;
  }
  return { ...letterFields(input), locale, audience: cleanAudience(input.audience), translations };
}

/** Bülten taslağını kaydeder (yeni ya da var olan); gönderilmiş bülten değiştirilemez. */
export function saveLetter(id: number | null, input: LetterInput) {
  const values = { ...cleanLetter(input), updatedAt: new Date() };
  if (id === null) return db.insert(issues).values({ kind: 'letter', ...values }).returning({ id: issues.id }).get().id;
  const issue = getIssue(id);
  if (!issue || issue.kind !== 'letter') throw new NewsletterError(pt('Newsletter not found.'));
  if (issue.status !== 'draft') throw new NewsletterError(pt('A newsletter that was sent cannot be changed.'));
  db.update(issues).set(values).where(eq(issues.id, id)).run();
  return id;
}

/** Gönderilmiş ya da taslak bir bültenin metniyle yeni bir taslak açar. */
export function duplicateLetter(id: number) {
  const from = getIssue(id);
  if (!from || from.kind !== 'letter') throw new NewsletterError(pt('Newsletter not found.'));
  return saveLetter(null, from);
}

export function deleteDraft(id: number) {
  const issue = getIssue(id);
  if (!issue || issue.status !== 'draft') throw new NewsletterError(pt('Only drafts can be deleted.'));
  if (issue.kind === 'digest' && issue.includesDefault) {
    // Özetteki yazılar duyurulmamış sayılır: tekrar kuyruğa girmezler, duyuruları iptal edilmiş olur.
    db.update(posts).set({ announce: false }).where(inArray(posts.id, issue.postIds)).run();
  }
  db.delete(issues).where(eq(issues.id, id)).run();
  return issue;
}

/** Bülteni ya da biriken özeti şimdi gönderir. Alıcı sayısını döndürür. */
export function sendIssueNow(id: number) {
  const issue = getIssue(id);
  if (!issue || issue.status !== 'draft') throw new NewsletterError(pt('This delivery has already started.'));
  if (!newsletterOn()) throw new NewsletterError(pt('The newsletter module is off or email sending is not set up.'));
  if (issue.kind === 'letter') {
    assertLetter(issue);
    if (!audienceCount(issue.audience)) throw new NewsletterError(pt('None of these recipients is a confirmed subscriber.'));
  }
  const n = issue.kind === 'digest' ? startDigest(id) : startIssue(id);
  void processQueue();
  return n;
}

/** Başarısız teslimleri yeniden kuyruğa alır; gönderimi durdurulmuş abonelerinki kalır. */
export function retryFailed(id: number) {
  const issue = getIssue(id);
  if (!issue) throw new NewsletterError(pt('Delivery not found.'));
  if (issue.status === 'cancelled') throw new NewsletterError(pt('This delivery was cancelled.'));
  const n = db.update(deliveries).set({ status: 'pending', attempts: 0, error: null })
    .where(and(eq(deliveries.issueId, id), eq(deliveries.status, 'failed'), sql`${deliveries.subscriberId} in (select ${subscribers.id} from ${subscribers} where ${subscribers.stoppedAt} is null)`)).returning().all().length;
  if (!n) return 0;
  db.update(issues).set({ status: 'sending', pauseReason: null, failedCount: Math.max(0, issue.failedCount - n), finishedAt: null, updatedAt: new Date() }).where(eq(issues.id, id)).run();
  void processQueue();
  return n;
}

/** Bir gönderimin önizlemesi (bağlantılar sayaçtan geçmez); `locale` abonenin dili. */
export function issuePreview(id: number, locale?: Locale) {
  const issue = getIssue(id);
  if (!issue) return null;
  const l = locale ?? (issue.kind === 'letter' ? issue.locale : defaultLocale());
  return builderFor(issue, plainLink)({ locale: l, categories: [] }, sampleUrls(l));
}
/** Düzenleyicideki, henüz kaydedilmemiş olabilecek bültenin bir dildeki e-postası. */
export function draftPreview(input: LetterInput, locale: Locale) {
  const draft = cleanLetter(input);
  return buildLetterMail(letterFor(draft, locale), sampleUrls(locale));
}

/** Deneme e-postalarının adresi: verilmezse yönetici. Başkasına toplu gönderim için kullanılamasın diye saatte sınırlıdır. */
function testAddress(to?: string) {
  const email = to?.trim() ? cleanEmail(to) : env.adminEmail;
  if (!email) throw new NewsletterError(pt('ADMIN_EMAIL is not set.'));
  if (!validEmail(email)) throw new NewsletterError(pt('Enter a valid email address.'));
  if (!rateLimit('bulten-deneme', 30, 3600_000)) throw new NewsletterError(pt('Too many test emails in the last hour. Try again later.'));
  return email;
}
/** Düzenleyicideki bültenin bir örneğini (kaydedilmemiş olsa da) yalnızca verilen adrese gönderir. */
export async function sendTestDraft(input: LetterInput, locale: Locale, to?: string) {
  const draft = cleanLetter(input);
  if (!draft.subject) throw new NewsletterError(pt('Enter the subject of the newsletter.'));
  if (!draft.body.trim()) throw new NewsletterError(pt('The newsletter has no text.'));
  const email = testAddress(to);
  const mail = draftPreview(draft, locale);
  await sendEmail({ to: email, ...mail, ...senderOptions(), subject: `${pt('[Test]')} ${mail.subject}` });
  return email;
}

/** Gönderimin bir örneğini yalnızca verilen adrese (yoksa yöneticiye) gönderir. */
export async function sendTestIssue(id: number, to?: string, locale?: Locale) {
  const mail = issuePreview(id, locale);
  if (!mail) throw new NewsletterError(pt('There is nothing to send.'));
  const email = testAddress(to);
  await sendEmail({ to: email, subject: `${pt('[Test]')} ${mail.subject}`, text: mail.text, html: mail.html, ...senderOptions() });
  return email;
}

/** Bir yazının bir dildeki kaydedilmiş hâliyle duyuru e-postası; düzenleyicide önizleme ve deneme gönderimi için. */
export function announcementFor(postId: number, locale: Locale) {
  const tr = db.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
  if (!tr) return null;
  const post = db.select().from(posts).where(eq(posts.id, postId)).get();
  const cover = post?.coverImageId ? db.select().from(images).where(eq(images.id, post.coverImageId)).get() ?? null : null;
  return buildPostMail(asMail(tr, cover), sampleUrls(locale));
}

/** Duyuru e-postasını yalnızca yöneticinin adresine gönderir; abonelere bir şey gitmez. */
export async function sendTestAnnouncement(postId: number, locale: Locale) {
  if (!env.adminEmail) throw new Error(pt('ADMIN_EMAIL is not set.'));
  const mail = announcementFor(postId, locale);
  if (!mail) throw new Error(pt('There is no saved text in this language. Save the post first.'));
  await sendEmail({ to: env.adminEmail, subject: `${pt('[Test]')} ${mail.subject}`, text: mail.text, html: mail.html, ...senderOptions() });
  return env.adminEmail;
}

// --- Sitedeki bülten arşivi (E-bülten → "Gönderilen bültenleri sitede yayımla") ---

export const archiveOn = () => moduleOn('newsletter') && newsletterSettings().archive === true;

/** Sitede okunabilen bültenler: gönderilmiş, panelden yazılmış (letter) ve bu dilde metni olanlar. */
export function listArchive(locale: Locale) {
  if (!archiveOn()) return [];
  return db
    .select()
    .from(issues)
    .where(and(eq(issues.kind, 'letter'), eq(issues.status, 'sent')))
    .orderBy(desc(issues.startedAt), desc(issues.id))
    .all()
    .flatMap((r) => {
      const text = r.locale === locale ? { subject: r.subject, body: r.body } : r.translations[locale];
      return text?.subject?.trim() && text.body?.trim()
        ? [{ id: r.id, subject: text.subject, body: text.body, locale, /** Bu bültenin okunabildiği bütün diller. */ locales: [r.locale, ...Object.keys(r.translations).filter((l) => r.translations[l]?.subject?.trim() && r.translations[l]?.body?.trim())], sentAt: r.startedAt ?? r.finishedAt ?? new Date(0) }]
        : [];
    });
}

export const archiveIssue = (id: number, locale: Locale) => listArchive(locale).find((x) => x.id === id) ?? null;

// --- Panel ---

export const kindLabel = (issue: Pick<Issue, 'kind' | 'cadence'>) => (issue.kind === 'post' ? pt('Post announcement') : issue.kind === 'digest' ? cadenceLabel(issue.cadence) : pt('Newsletter ##issue'));
export function issueTitle(issue: Issue) {
  if (issue.kind === 'letter') return issue.subject || pt('Unnamed newsletter');
  if (issue.kind === 'post') return issue.postIds[0] ? titleOfPost(issue.postIds[0]) : issue.subject;
  return issue.postIds.length ? issue.postIds.map(titleOfPost).join(' · ') : cadenceLabel(issue.cadence);
}

const clicksOf = (ids: number[]) => {
  const out = new Map<number, number>();
  if (!ids.length) return out;
  for (const r of db.select({ issueId: links.issueId, n: sql<number>`sum(${links.clicks})` }).from(links).where(inArray(links.issueId, ids)).groupBy(links.issueId).all()) out.set(r.issueId, r.n ?? 0);
  return out;
};
export const totalClicks = () => db.select({ n: sql<number>`coalesce(sum(${links.clicks}), 0)` }).from(links).get()?.n ?? 0;

export interface LogRow { id: number | null; kind: Issue['kind']; label: string; title: string; status: Issue['status']; at: Date; recipients: number; sent: number; failed: number; left: number; clicks: number; postId: number | null }

/** Gönderim geçmişi (en yeni önce), sayfa sayfa. Bu düzenden önce duyurulan yazılar da yazı bağlantısıyla yer alır. */
export function sendLogPage(page = 1, per = 30) {
  const all = db.select({ id: issues.id, status: issues.status, ids: issues.postIds, startedAt: issues.startedAt, createdAt: issues.createdAt }).from(issues).all();
  const covered = new Set(all.flatMap((r) => r.ids));
  const entries = [
    ...all.filter((r) => r.status !== 'draft').map((r) => ({ id: r.id as number | null, postId: null as number | null, at: r.startedAt ?? r.createdAt })),
    ...db.select({ id: posts.id, at: posts.notifiedAt }).from(posts).where(isNotNull(posts.notifiedAt)).all().filter((p) => !covered.has(p.id)).map((p) => ({ id: null, postId: p.id, at: p.at! })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime() || (b.id ?? 0) - (a.id ?? 0));
  const pages = Math.max(1, Math.ceil(entries.length / per));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const slice = entries.slice((at - 1) * per, at * per);
  const clicks = clicksOf(slice.flatMap((e) => (e.id ? [e.id] : [])));
  const rows = slice.map((e): LogRow => {
    if (e.id) {
      const r = getIssue(e.id)!;
      return { id: r.id, kind: r.kind, label: kindLabel(r), title: issueTitle(r), status: r.status, at: e.at, recipients: r.recipients, sent: r.sentCount, failed: r.failedCount, left: r.leftCount, clicks: clicks.get(r.id) ?? 0, postId: r.kind === 'post' ? r.postIds[0] ?? null : null };
    }
    const n = db.select({ n: posts.notifiedCount }).from(posts).where(eq(posts.id, e.postId!)).get()?.n ?? 0;
    return { id: null, kind: 'post', label: pt('Post announcement'), title: titleOfPost(e.postId!), status: 'sent', at: e.at, recipients: n, sent: n, failed: 0, left: 0, clicks: 0, postId: e.postId };
  });
  return { rows, total: entries.length, pages, page: at };
}
export const sendLog = (limit = 30) => sendLogPage(1, limit).rows;

/** Sırada bekleyenler: duyurusu gelecek yazılar, biriken özetler ve bülten taslakları (önce zamanlanmış olanlar). */
export function queueOverview() {
  const digest = newsletterMode() !== 'each';
  const waiting = db
    .select()
    .from(posts)
    .where(and(eq(posts.status, 'published'), eq(posts.announce, true), isNull(posts.deletedAt), isNull(posts.notifiedAt), gt(posts.publishedAt, new Date(Date.now() - ANNOUNCE_WINDOW_MS))))
    .orderBy(posts.publishedAt)
    .all()
    .map((p) => {
      const ready = new Date(Math.max(p.publishedAt!.getTime(), p.updatedAt.getTime() + ANNOUNCE_GRACE_MS));
      return { id: p.id, title: titleOfPost(p.id), publishedAt: p.publishedAt!, sendsAt: digest ? digestSlotFor(ready) : ready };
    });
  const drafts = db.select().from(issues).where(and(eq(issues.kind, 'letter'), eq(issues.status, 'draft'))).orderBy(desc(issues.updatedAt)).all();
  return {
    waiting,
    digests: digestDrafts().map((d) => ({ id: d.id, label: cadenceLabel(d.cadence), chosen: !d.includesDefault, posts: d.postIds.map((id) => ({ id, title: titleOfPost(id) })), sendsAt: nextSlot(d.cadence, d.createdAt) })),
    drafts: drafts
      .map((d) => ({ id: d.id, title: d.subject || pt('Unnamed newsletter'), updatedAt: d.updatedAt, audience: d.audience, sendAt: d.sendAt }))
      .sort((a, b) => (a.sendAt?.getTime() ?? Infinity) - (b.sendAt?.getTime() ?? Infinity) || 0),
  };
}

/** Gönderimin ayrıntısı: durum, sayılar, bağlantı tıklamaları ve başarısız teslimlerin nedeni. */
export function issueDetail(id: number) {
  const issue = getIssue(id);
  if (!issue) return null;
  const linkRows = db.select().from(links).where(eq(links.issueId, id)).orderBy(desc(links.clicks), links.id).all();
  const errors = db
    .select({ error: deliveries.error, n: sql<number>`count(*)` })
    .from(deliveries)
    .where(and(eq(deliveries.issueId, id), eq(deliveries.status, 'failed')))
    .groupBy(deliveries.error)
    .all();
  const pending = db.select({ n: sql<number>`count(*)` }).from(deliveries).where(and(eq(deliveries.issueId, id), eq(deliveries.status, 'pending'))).get()?.n ?? 0;
  return {
    issue,
    title: issueTitle(issue),
    posts: issue.postIds.map((pid) => ({ id: pid, title: titleOfPost(pid) })),
    links: linkRows.map((l) => ({ url: l.url, clicks: l.clicks })),
    clicks: linkRows.reduce((a, l) => a + l.clicks, 0),
    errors: errors.map((e) => ({ error: e.error ?? pt('Unknown error'), n: e.n })),
    pending,
    sendsAt: issue.kind === 'digest' && issue.status === 'draft' ? nextSlot(issue.cadence, issue.createdAt) : null,
  };
}
