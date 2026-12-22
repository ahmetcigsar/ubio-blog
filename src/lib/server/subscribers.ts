// E-bülten aboneleri: çift onaylı abonelik, çıkış, tercihler, gönderilmeyecek adresler, geri dönen e-postalar,
// içe ve dışa aktarma, sayaçlar. Onay e-postaları kalıcı bir kuyruktan gider: `confirmSentAt` boş olan onaysız kayıt sıradadır.
import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { pt } from '../pt';
import { db, schema } from '../../db';
import { contains } from '../../db/contains';
import { defaultLocale, isLocale, language, t, type Locale } from '../i18n';
import { zoned, zonedDay } from '../time';
import { setSetting } from './content';
import { sendEmail } from './email';
import { env } from './env';
import { shuttingDown } from './lifecycle';
import { cleanEmail, FREQUENCIES, liveLocale, manageUrl, NewsletterError, newsletterMode, newsletterOn, newsletterSettings, validEmail, type Frequency } from './newsletter-config';
import { senderOptions, welcomeMail } from './newsletter-mail';
import { emit } from './outbox';
import { listPostCategories } from './post-categories';
import { decryptSecret, encryptSecret } from './providers';
import { hmacWith, rateLimit } from './security';
import { getSetting } from './site-settings';

const { subscribers, newsletterSuppressions: suppressions, newsletterStats: stats, newsletterIssues: issues, newsletterDeliveries: deliveries } = schema;
export type Subscriber = typeof subscribers.$inferSelect;

const DAY = 86_400_000;
const RESEND_GAP_MS = 60 * 60_000;
/** Onaylanmayan abonelik isteği bu süreden sonra silinir. */
const UNCONFIRMED_KEEP_MS = 7 * DAY;
/** Onay e-postası en çok bu kadar denenir; adres kalıcı olarak reddederse hemen bırakılır. */
const MAX_CONFIRM_TRIES = 50;
const CONFIRM_BATCH = 200;
/** İki e-posta arasındaki bekleme: sağlayıcının hız sınırına takılmamak için. */
export const SEND_GAP_MS = 150;
/** Bu kadar ayrı gönderimi kalıcı olarak reddeden adrese gönderim durur. */
const MAX_BOUNCES = 2;
/** Tek seferde içe aktarılan en çok satır; fazlası sayılıp bildirilir. */
const IMPORT_LIMIT = 50_000;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newToken = () => randomBytes(24).toString('base64url');
const site = () => new URL(env.siteUrl).hostname;
/** SQL'in değişken sınırı için dilimler. */
const chunks = <T>(list: T[], size = 90) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// --- Kaynak ve sayaçlar ---

/** Formun sitedeki yeri (Subscribe.astro → id) → kayıtta tutulan kaynak. */
const FORM_SOURCES: Record<string, string> = { sayfa: 'page', yazi: 'post', alt: 'footer', baglantilar: 'links', arsiv: 'archive' };
export const formSource = (id: unknown) => (typeof id === 'string' && Object.hasOwn(FORM_SOURCES, id) ? FORM_SOURCES[id]! : 'page');
const SOURCE_LABEL: Record<string, () => string> = {
  page: () => pt('Subscription page'), post: () => pt('End of a post'), footer: () => pt('Site footer'), links: () => pt('Links page'), archive: () => pt('Newsletter archive'),
  import: () => pt('Import ##noun'), api: () => 'API',
};
export const sourceLabel = (s: string | null | undefined) => (s ? SOURCE_LABEL[s]?.() ?? s : pt('Not recorded'));
export const SOURCES = Object.keys(SOURCE_LABEL);

type StatKind = (typeof stats.$inferSelect)['kind'];
/** Hareketi güne ve kaynağa göre sayar; kim olduğu yazılmaz. */
function count(kind: StatKind, source: string | null | undefined, n = 1) {
  if (n < 1) return;
  db.insert(stats).values({ day: zonedDay(), kind, source: source ?? '', n }).onConflictDoUpdate({ target: [stats.day, stats.kind, stats.source], set: { n: sql`${stats.n} + ${n}` } }).run();
}

export interface Growth {
  /** En eskiden bugüne: dilim başına yeni ve ayrılan. */
  bars: { from: string; added: number; left: number }[];
  added: number;
  left: number;
  stopped: number;
  signups: number;
  /** Formdan gelen isteklerin yüzde kaçı onaylandı; istek yoksa null. */
  confirmRate: number | null;
  sources: { source: string; n: number }[];
}
/** Son `days` günün özeti, `bars` eşit dilimle. Elle eklenenler onay oranına girmez. */
export function growth(days = 90, parts = 13): Growth {
  const step = Math.ceil(days / parts);
  const start = (i: number) => zonedDay(new Date(Date.now() - (step * (parts - i) - 1) * DAY));
  const from = start(0);
  const rows = db.select().from(stats).where(gte(stats.day, from)).all();
  const sum = (kinds: StatKind[], pick: (r: (typeof rows)[number]) => boolean = () => true) => rows.filter((r) => kinds.includes(r.kind) && pick(r)).reduce((a, r) => a + r.n, 0);
  const starts = Array.from({ length: parts }, (_, i) => start(i));
  const signups = sum(['signup']);
  const sources = new Map<string, number>();
  for (const r of rows) if (r.kind === 'confirm' || r.kind === 'import') sources.set(r.source, (sources.get(r.source) ?? 0) + r.n);
  return {
    bars: starts.map((day, i) => {
      const inside = (r: { day: string }) => r.day >= day && (i === parts - 1 || r.day < starts[i + 1]!);
      return { from: day, added: sum(['confirm', 'import'], inside), left: sum(['leave', 'stop'], inside) };
    }),
    added: sum(['confirm', 'import']),
    left: sum(['leave']),
    stopped: sum(['stop']),
    signups,
    confirmRate: signups ? Math.min(100, Math.round((sum(['confirm']) / signups) * 100)) : null,
    sources: [...sources].map(([source, n]) => ({ source, n })).sort((a, b) => b.n - a.n),
  };
}

// --- Gönderilmeyecek adresler ---

type StopReason = (typeof suppressions.$inferSelect)['reason'];
/** Özetlerin anahtarı APP_SECRET değil, siteye özgü rastgele bir değerdir (ayarlarda şifreli): özet geri çevrilemediği
 *  için APP_SECRET değişince listeden çıkanlar tanınmaz olurdu. Şifresi, diğer ayarlar gibi yeni anahtara taşınır. */
const HASH_KEY = 'newsletterStopKey';
let hashKey: { stored: string; key: string } | undefined;
function stopKey() {
  const stored = getSetting(HASH_KEY);
  if (stored && hashKey?.stored === stored) return hashKey.key;
  let key = decryptSecret(stored);
  if (key) hashKey = { stored: stored!, key };
  else {
    key = randomBytes(32).toString('base64url');
    const sealed = encryptSecret(key);
    setSetting(HASH_KEY, sealed);
    hashKey = { stored: sealed, key };
  }
  return key;
}
const hashOf = (email: string) => hmacWith(stopKey(), cleanEmail(email));
export const suppress = (email: string, reason: StopReason = 'unsubscribed') =>
  void db.insert(suppressions).values({ hash: hashOf(email), reason }).onConflictDoUpdate({ target: suppressions.hash, set: { reason, createdAt: new Date() } }).run();
export const suppressionOf = (email: string) => db.select().from(suppressions).where(eq(suppressions.hash, hashOf(email))).get()?.reason ?? null;
const unsuppress = (email: string) => void db.delete(suppressions).where(eq(suppressions.hash, hashOf(email))).run();
export const suppressionCount = () => db.select({ n: sql<number>`count(*)` }).from(suppressions).get()?.n ?? 0;
/** Yedekten dönünce: yedek alındıktan sonra çıkan kişiler listede yeniden belirmesin. */
export function dropSuppressedSubscribers() {
  const blocked = new Set(db.select({ hash: suppressions.hash }).from(suppressions).all().map((r) => r.hash));
  if (!blocked.size) return 0;
  const gone = db.select({ id: subscribers.id, email: subscribers.email }).from(subscribers).where(isNull(subscribers.stoppedAt)).all().filter((r) => blocked.has(hashOf(r.email)));
  for (const part of chunks(gone.map((r) => r.id))) db.delete(subscribers).where(inArray(subscribers.id, part)).run();
  return gone.length;
}

// --- Abonelik ve onay ---

async function sendConfirmation(s: Subscriber) {
  const m = t(liveLocale(s.locale)).mail;
  // Deneme önce yazılır: sunucu gönderirken durursa sayılmış olur.
  db.update(subscribers).set({ confirmTries: sql`${subscribers.confirmTries} + 1` }).where(eq(subscribers.id, s.id)).run();
  await sendEmail({ to: s.email, subject: m.confirmSubject({ site: site() }), text: m.confirmText({ site: site(), url: manageUrl(s.locale, 'onay', s.token) }), ...senderOptions() });
  db.update(subscribers).set({ confirmSentAt: new Date() }).where(eq(subscribers.id, s.id)).run();
}

/** Onaylanmamış eski istekleri siler: onay e-postası gittikten (hiç gidemediyse istekten) yedi gün sonra. */
export function purgeUnconfirmed() {
  const old = new Date(Date.now() - UNCONFIRMED_KEEP_MS);
  db.delete(subscribers).where(and(isNull(subscribers.confirmedAt), lt(sql`coalesce(${subscribers.confirmSentAt}, ${subscribers.createdAt})`, Math.floor(old.getTime() / 1000)))).run();
}

export interface SignupOptions { source?: string; frequency?: Frequency; categories?: number[] }

/** Abonelik isteği. Adresin kayıtlı olup olmadığı dışarıya belli edilmez: her durumda aynı yanıt verilir. Onay e-postası
 *  gönderilemezse hata fırlatılır; kayıt kuyrukta kalır, kişi hemen yeniden de deneyebilir. */
export async function subscribe(rawEmail: string, locale: Locale, opts: SignupOptions = {}) {
  const email = cleanEmail(rawEmail);
  if (!validEmail(email)) return false;
  purgeUnconfirmed();
  const existing = db.select().from(subscribers).where(eq(subscribers.email, email)).get();
  if (existing?.confirmedAt && !existing.stoppedAt) return true;
  if (existing) {
    // Onay bekleyen adrese kısa aralıklarla yeniden e-posta gönderilmez (başkasını rahatsız etmek için kullanılamasın).
    if (existing.confirmSentAt && Date.now() - existing.confirmSentAt.getTime() < RESEND_GAP_MS) return true;
    db.update(subscribers).set({ locale, createdAt: new Date(), confirmSentAt: null, confirmTries: 0 }).where(eq(subscribers.id, existing.id)).run();
    await sendConfirmation({ ...existing, locale });
    return true;
  }
  const source = opts.source ?? 'page';
  const row = db.insert(subscribers).values({ email, locale, token: newToken(), source, frequency: opts.frequency ?? 'default', categories: cleanCategories(opts.categories) }).returning().get();
  count('signup', source);
  await sendConfirmation(row);
  return true;
}

export const subscriberByToken = (token: string) => (token ? db.select().from(subscribers).where(eq(subscribers.token, token.slice(0, 80))).get() ?? null : null);
const byEmailToken = (token: string) => (token ? db.select().from(subscribers).where(eq(subscribers.emailToken, token.slice(0, 80))).get() ?? null : null);
/** Aboneliği etkin mi: onaylanmış ve gönderimi durdurulmamış. */
export const isActive = (s: Pick<Subscriber, 'confirmedAt' | 'stoppedAt'>) => Boolean(s.confirmedAt) && !s.stoppedAt;
/** Site kapalıyken de açılması gereken adres mi: belirteç gerçek bir abonenin (bkz. gate). */
export const isManageLink = (q: URLSearchParams) => Boolean(subscriberByToken(q.get('cik') ?? '') ?? subscriberByToken(q.get('onay') ?? '') ?? subscriberByToken(q.get('tercih') ?? '') ?? byEmailToken(q.get('adres') ?? ''));

export function confirmSubscription(token: string) {
  const s = subscriberByToken(token);
  if (!s) return false;
  if (!isActive(s)) {
    db.update(subscribers).set({ confirmedAt: new Date(), stoppedAt: null, stopReason: null, bounces: 0 }).where(eq(subscribers.id, s.id)).run();
    unsuppress(s.email);
    count('confirm', s.source);
    emit('subscriber.confirmed', { email: s.email, locale: s.locale });
    // Beklenmez: onay sayfası e-posta sağlayıcısına takılmasın.
    void sendWelcome(s).catch((err) => console.error('[newsletter] welcome email could not be sent:', err));
  }
  return true;
}

async function sendWelcome(s: { email: string; locale: Locale; token: string }) {
  if (!newsletterOn() || newsletterSettings().welcome !== true) return;
  await sendEmail({ to: s.email, ...welcomeMail(s.locale, s.token), ...senderOptions() });
}
/** Örneği yalnızca yöneticiye gönderir. */
export async function sendTestWelcome(locale: Locale) {
  if (!env.adminEmail) throw new NewsletterError(pt('ADMIN_EMAIL is not set.'));
  const mail = welcomeMail(locale, 'ornek');
  await sendEmail({ to: env.adminEmail, ...mail, ...senderOptions(), subject: `${pt('[Test]')} ${mail.subject}` });
  return env.adminEmail;
}

/** Abonelikten çıkış: kayıt silinir, adresin özeti gönderilmeyecekler listesine girer. `issueId`: bağlantının bulunduğu gönderim. */
export function unsubscribe(token: string, issueId = 0) {
  const s = subscriberByToken(token);
  if (!s) return false;
  leave(s, issueId);
  return true;
}
function leave(s: Subscriber, issueId = 0) {
  if (issueId && db.select({ id: deliveries.issueId }).from(deliveries).where(and(eq(deliveries.issueId, issueId), eq(deliveries.subscriberId, s.id))).get())
    db.update(issues).set({ leftCount: sql`${issues.leftCount} + 1` }).where(eq(issues.id, issueId)).run();
  db.delete(subscribers).where(eq(subscribers.id, s.id)).run();
  suppress(s.email);
  if (!s.confirmedAt) return;
  count('leave', s.source);
  emit('subscriber.unsubscribed', { email: s.email, locale: s.locale, reason: 'unsubscribed' });
}
/** Adresle çıkış (API, kişisel veri silme). */
export function unsubscribeEmail(email: string) {
  const s = db.select().from(subscribers).where(eq(subscribers.email, cleanEmail(email))).get();
  if (s) leave(s);
  return Boolean(s);
}
export const subscriberByEmail = (email: string) => db.select().from(subscribers).where(eq(subscribers.email, cleanEmail(email))).get() ?? null;

/** Bekleyen onay e-postaları: içe aktarılanlar, yeniden istenenler ve ilk denemede gidemeyenler. */
let confirming = false;
export async function sendPendingConfirmations() {
  if (confirming || !newsletterOn()) return 0;
  confirming = true;
  let n = 0;
  try {
    const waiting = db
      .select()
      .from(subscribers)
      .where(and(isNull(subscribers.confirmedAt), isNull(subscribers.confirmSentAt), lt(subscribers.confirmTries, MAX_CONFIRM_TRIES), gt(subscribers.createdAt, new Date(Date.now() - UNCONFIRMED_KEEP_MS))))
      .orderBy(asc(subscribers.confirmTries), asc(subscribers.id))
      .limit(CONFIRM_BATCH)
      .all();
    let failures = 0;
    for (const s of waiting) {
      if (shuttingDown() || !newsletterOn()) break;
      // Bu arada silinmiş, onaylanmış ya da form üzerinden gönderilmiş olabilir.
      const now = db.select().from(subscribers).where(eq(subscribers.id, s.id)).get();
      if (!now || now.confirmedAt || now.confirmSentAt) continue;
      try {
        await sendConfirmation(now);
        n++;
        failures = 0;
      } catch (err) {
        console.error('[newsletter] confirmation email could not be sent:', err);
        if (sendErrorKind(err) === 'address') db.update(subscribers).set({ confirmTries: MAX_CONFIRM_TRIES }).where(eq(subscribers.id, s.id)).run();
        // Art arda hata: sorun adreslerde değil sağlayıcıdadır, sonraki turda sürer.
        else if (++failures >= 3) break;
      }
      await sleep(SEND_GAP_MS);
    }
  } finally {
    confirming = false;
  }
  return n;
}

// --- Geri dönen e-postalar ---

/** Gönderim hatası adresin kendisiyle mi ilgili (kalıcı: kullanıcı yok, kutu kapalı), yoksa başka bir şeyle mi (sağlayıcı,
 *  kimlik, sınır, içerik). Emin olunamayan hata "başka" sayılır: aboneyi yanlışlıkla durdurmaktansa yeniden denenir. */
export function sendErrorKind(err: unknown): 'address' | 'other' {
  const e = err as { responseCode?: unknown; response?: unknown; message?: unknown } | null;
  const text = `${String(e?.response ?? '')} ${String(e?.message ?? '')}`;
  const code = Number(e?.responseCode) || Number(text.match(/\b(5\d\d)[ -]/)?.[1]) || 0;
  if (code < 500) return 'other';
  const [, group, detail] = text.match(/\b5\.(\d{1,3})\.(\d{1,3})\b/) ?? [];
  // 5.7.x ilke ve kimlik; 5.1.7 ve 5.1.8 gönderenin adresiyle ilgilidir.
  if (group === '7' || (group === '1' && (detail === '7' || detail === '8'))) return 'other';
  if (group === '1' || (group === '2' && detail === '1')) return 'address';
  return [550, 551, 553].includes(code) && /(user|recipient|mailbox|address|account)[^.]{0,40}(unknown|not found|not exist|does ?n.t exist|unavailable|disabled|invalid|rejected)|no such (user|recipient|mailbox|address)|(unknown|invalid) (user|recipient|mailbox|address)/i.test(text) ? 'address' : 'other';
}

/** Aboneye gönderimi durdurur; kayıt panelde görünür kalır, yönetici yeniden başlatabilir. */
export function stopSubscriber(s: Subscriber, reason: 'bounced' | 'complaint') {
  if (s.stoppedAt) return;
  db.update(subscribers).set({ stoppedAt: new Date(), stopReason: reason }).where(eq(subscribers.id, s.id)).run();
  suppress(s.email, reason);
  if (!s.confirmedAt) return;
  count('stop', s.source);
  emit('subscriber.unsubscribed', { email: s.email, locale: s.locale, reason });
}
/** Adres bir gönderimi kalıcı olarak reddetti. */
export function noteBounce(id: number) {
  const s = db.update(subscribers).set({ bounces: sql`${subscribers.bounces} + 1` }).where(eq(subscribers.id, id)).returning().get();
  if (s && s.bounces >= MAX_BOUNCES) stopSubscriber(s, 'bounced');
}
export const clearBounces = (id: number) => void db.update(subscribers).set({ bounces: 0 }).where(and(eq(subscribers.id, id), gt(subscribers.bounces, 0))).run();

// --- Tercihler ---

export const cleanCategories = (ids: unknown): number[] => {
  const known = new Set(listPostCategories().map((c) => c.id));
  const out = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((id) => known.has(id)))];
  // Hepsi seçiliyse süzgeç yok demektir: sonradan eklenen kategori de gelir.
  return out.length === known.size ? [] : out;
};
export const cleanFrequency = (v: unknown): Frequency => (FREQUENCIES.includes(v as Frequency) ? (v as Frequency) : 'default');

export function savePreferences(token: string, input: { frequency: unknown; categories: unknown; locale: unknown }) {
  const s = subscriberByToken(token);
  if (!s) return null;
  const locale = typeof input.locale === 'string' && isLocale(input.locale) ? input.locale : s.locale;
  const frequency = cleanFrequency(input.frequency);
  // Sitenin bugünkü düzenini seçen, düzen değişirse onunla birlikte değişir.
  return db.update(subscribers).set({ frequency: frequency === newsletterMode() ? 'default' : frequency, categories: cleanCategories(input.categories), locale }).where(eq(subscribers.id, s.id)).returning().get();
}

/** Adres değişikliği: yeni adrese onay bağlantısı gider, eski adres onaya kadar geçerlidir. */
export async function requestEmailChange(token: string, raw: string): Promise<'same' | 'sent' | 'invalid' | 'limited' | 'missing'> {
  const s = subscriberByToken(token);
  if (!s) return 'missing';
  const email = cleanEmail(raw);
  if (!validEmail(email)) return 'invalid';
  if (email === s.email) return 'same';
  if (!rateLimit(`abone-adres:${s.id}`, 3, 60 * 60_000)) return 'limited';
  const emailToken = newToken();
  db.update(subscribers).set({ pendingEmail: email, emailToken }).where(eq(subscribers.id, s.id)).run();
  const m = t(liveLocale(s.locale)).mail;
  await sendEmail({ to: email, subject: m.changeSubject({ site: site() }), text: m.changeText({ site: site(), url: manageUrl(s.locale, 'adres', emailToken) }), ...senderOptions() });
  return 'sent';
}
export const pendingEmailChange = (token: string) => byEmailToken(token)?.pendingEmail ?? null;
/** Yeni adresin sahibi onayladı. Adres ayrıca aboneyse o kayıt bununla birleşir: iki e-posta gitmesin. */
export function confirmEmailChange(token: string) {
  const s = byEmailToken(token);
  if (!s?.pendingEmail) return false;
  const email = s.pendingEmail;
  db.transaction((tx) => {
    tx.delete(subscribers).where(and(eq(subscribers.email, email), sql`${subscribers.id} <> ${s.id}`)).run();
    tx.update(subscribers).set({ email, pendingEmail: null, emailToken: null, bounces: 0, stoppedAt: null, stopReason: null, confirmedAt: s.confirmedAt ?? new Date() }).where(eq(subscribers.id, s.id)).run();
  });
  unsuppress(email);
  return true;
}

// --- Panel: liste ---

export type SubscriberStatus = 'confirmed' | 'pending' | 'stopped';
export const statusOfSubscriber = (s: Pick<Subscriber, 'confirmedAt' | 'stoppedAt'>): SubscriberStatus => (s.stoppedAt ? 'stopped' : s.confirmedAt ? 'confirmed' : 'pending');
export interface SubscriberFilter { q?: string; status?: string; locale?: string; source?: string; /** Kayıt günü aralığı (YYYY-MM-DD, iki uç dahil). */ from?: string; to?: string }
/** Adresteki süzgeç (liste sayfası ve CSV aynı adları kullanır). */
export function filterOf(q: URLSearchParams): SubscriberFilter {
  const get = (k: string, max = 20) => (q.get(k) ?? '').trim().slice(0, max);
  return { q: get('q', 100), status: get('state'), locale: get('lang', 30), source: get('source'), from: get('from'), to: get('until') };
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const active = and(isNotNull(subscribers.confirmedAt), isNull(subscribers.stoppedAt))!;
function whereOf(f: SubscriberFilter): SQL | undefined {
  const q = f.q?.trim().toLowerCase().slice(0, 100);
  return and(
    q ? contains(subscribers.email, q) : undefined,
    f.status === 'confirmed' ? active : f.status === 'pending' ? and(isNull(subscribers.confirmedAt), isNull(subscribers.stoppedAt)) : f.status === 'stopped' ? isNotNull(subscribers.stoppedAt) : undefined,
    f.locale ? eq(subscribers.locale, f.locale) : undefined,
    f.source ? eq(subscribers.source, f.source) : undefined,
    f.from && DAY_RE.test(f.from) ? gte(subscribers.createdAt, zoned(`${f.from}T00:00:00`)) : undefined,
    f.to && DAY_RE.test(f.to) ? lt(subscribers.createdAt, new Date(zoned(`${f.to}T00:00:00`).getTime() + DAY)) : undefined,
  );
}

export const SUBSCRIBERS_PER_PAGE = 50;
/** Süzülmüş liste, en yeni önce, sayfa sayfa. */
export function findSubscribers(f: SubscriberFilter = {}, page = 1, per = SUBSCRIBERS_PER_PAGE) {
  const where = whereOf(f);
  const total = db.select({ n: sql<number>`count(*)` }).from(subscribers).where(where).get()?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / per));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const rows = db.select().from(subscribers).where(where).orderBy(desc(subscribers.createdAt), desc(subscribers.id)).limit(per).offset((at - 1) * per).all();
  return { rows, total, pages, page: at };
}
/** Aboneler, en yeni önce; `q` adreste geçen bir parça. */
export const listSubscribers = (q = '') => db.select().from(subscribers).where(whereOf({ q })).orderBy(desc(subscribers.createdAt), desc(subscribers.id)).all();

export function subscriberCounts() {
  const r = db
    .select({ all: sql<number>`count(*)`, confirmed: sql<number>`coalesce(sum(${subscribers.confirmedAt} is not null and ${subscribers.stoppedAt} is null), 0)`, stopped: sql<number>`coalesce(sum(${subscribers.stoppedAt} is not null), 0)` })
    .from(subscribers)
    .get()!;
  return { all: r.all, confirmed: r.confirmed, stopped: r.stopped, pending: r.all - r.confirmed - r.stopped };
}
export const activeSubscribers = (audience = 'all') => db.select().from(subscribers).where(audience === 'all' ? active : and(active, eq(subscribers.locale, audience))).all();
export const audienceCount = (audience = 'all') => db.select({ n: sql<number>`count(*)` }).from(subscribers).where(audience === 'all' ? active : and(active, eq(subscribers.locale, audience))).get()?.n ?? 0;
/** Etkin abone sayısı, dil başına. */
export const audienceByLocale = () => new Map(db.select({ locale: subscribers.locale, n: sql<number>`count(*)` }).from(subscribers).where(active).groupBy(subscribers.locale).all().map((r) => [r.locale, r.n]));

const idsOf = (ids: unknown[]) => [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(0, 1000);
/** Seçilen aboneleri siler; silinenleri döndürür. */
export const deleteSubscribers = (ids: unknown[]) => chunks(idsOf(ids)).flatMap((part) => db.delete(subscribers).where(inArray(subscribers.id, part)).returning().all());
export const deleteSubscriber = (id: number) => deleteSubscribers([id])[0] ?? null;
/** Onay bekleyenlere onay e-postasını yeniden gönderir (kuyruğa alır). Bir saat içinde gönderilmiş olana yinelenmez. */
export function resendConfirmations(ids: unknown[]) {
  const old = Math.floor((Date.now() - RESEND_GAP_MS) / 1000);
  const n = chunks(idsOf(ids)).reduce(
    (a, part) => a + db.update(subscribers).set({ confirmSentAt: null, confirmTries: 0, createdAt: new Date() }).where(and(inArray(subscribers.id, part), isNull(subscribers.confirmedAt), or(isNull(subscribers.confirmSentAt), lt(subscribers.confirmSentAt, new Date(old * 1000))))).returning({ id: subscribers.id }).all().length,
    0,
  );
  if (n) void sendPendingConfirmations();
  return n;
}
/** Durdurulan abonelere gönderimi yeniden başlatır (adres düzelmiş ya da yanlışlıkla durmuş). Şikâyet eden başlatılmaz. */
export function resumeSubscribers(ids: unknown[]) {
  const back = chunks(idsOf(ids)).flatMap((part) =>
    db.update(subscribers).set({ stoppedAt: null, stopReason: null, bounces: 0 }).where(and(inArray(subscribers.id, part), eq(subscribers.stopReason, 'bounced'))).returning({ email: subscribers.email }).all());
  for (const { email } of back) unsuppress(email);
  return back.length;
}

/** Abone listesi CSV olarak (süzgeç verilirse yalnızca ona uyanlar). */
export function subscribersCsv(f: SubscriberFilter = {}) {
  // Tablo programının formül sanacağı hücre (=, +, -, @ ile başlayan adres) tırnakla etkisizleştirilir.
  const cell = (v: string) => {
    const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const rows = db.select().from(subscribers).where(whereOf(f)).orderBy(desc(subscribers.createdAt), desc(subscribers.id)).all()
    .map((r) => [r.email, r.locale, statusOfSubscriber(r), r.createdAt.toISOString(), r.confirmedAt?.toISOString() ?? '', r.source ?? '', r.frequency].map(cell).join(','));
  return ['email,language,status,requested,confirmed,source,frequency', ...rows].join('\n') + '\n';
}

// --- İçe aktarma ---

export interface ImportResult {
  added: number;
  /** Zaten kayıtlı. */
  existing: number;
  invalid: number;
  /** Onay e-postası gidecekler (`added` içinde). */
  confirmations: number;
  /** Listenin kendisinde çıkmış, geri dönmüş ya da silinmiş görünen. */
  unsubscribed: number;
  /** Bu siteden daha önce çıkmış ya da adresi reddetmiş. */
  suppressed: number;
  duplicate: number;
  /** Sınırı aştığı için işlenmeyen satır. */
  skipped: number;
}

interface ImportRow { email: string; locale: string | null; status: 'ok' | 'pending' | 'out'; frequency: Frequency }

/** Tırnaklı hücreleri ve içlerindeki satır sonlarını bilen CSV ayrıştırma. */
function records(text: string, delimiters: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  const end = () => (row.push(cur.trim()), (cur = ''));
  const line = () => (end(), row.some(Boolean) && out.push(row), (row = []));
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cur += c;
      else if (text[i + 1] === '"') (cur += '"'), i++;
      else quoted = false;
    } else if (c === '"' && !cur.trim()) (quoted = true), (cur = '');
    else if (c === '\n') line();
    else if (delimiters.includes(c)) end();
    else if (c !== '\r') cur += c;
  }
  line();
  return out;
}

const OUT = /^(unsub|opt(ed)?[ _-]?out|remov|delet|cancel|clean|bounc|complain|spam|suppress|inactive|stopped|blocked|abonelikten|çıkt|ayrıl|iptal|pasif)/i;
const WAITING = /^(pending|unconfirm|unverif|not[ _-]?confirm|waiting|bekl|onaysız|onay bek)/i;
const statusOf = (v: string): ImportRow['status'] => (OUT.test(v) ? 'out' : WAITING.test(v) ? 'pending' : 'ok');

/** Listeyi okur: başlık satırı varsa e-posta, dil ve durum sütunları adından bulunur; yoksa hücrelerin içeriğinden. */
function parseList(text: string): { rows: ImportRow[]; invalid: number; skipped: number } {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const main = [',', ';', '\t'].map((d) => ({ d, n: firstLine.split(d).length })).sort((a, b) => b.n - a.n)[0]!;
  let list = records(clean, main.n > 1 ? main.d : ',;\t');
  // Ayracı başlıktakinden farklı olan satırlar (elle birleştirilmiş listeler).
  list = list.map((r) => (r.length === 1 && /[,;\t]/.test(r[0]!) ? records(r[0]!, ',;\t')[0] ?? r : r));
  const head = list[0] && !list[0].some((c) => c.includes('@')) && list[0].some((c) => /^(e-?mail|e-?posta|adres|mail|subscriber)/i.test(c)) ? list.shift()!.map((c) => c.toLowerCase()) : null;
  const column = (re: RegExp) => head?.findIndex((c) => re.test(c)) ?? -1;
  const at = { email: column(/e-?mail|e-?posta|^mail$|^adres/), locale: column(/^(lang|language|locale|dil)$/), status: column(/^(status|state|durum|subscription[ _]?status|subscriber[ _]?status)$/), out: column(/^(unsub|cancel|clean|bounc).*(time|date|[ _]at|[ _]on)$/), frequency: column(/^frequency$/) };
  const total = list.length;
  list = list.slice(0, IMPORT_LIMIT);
  let invalid = 0;
  const rows: ImportRow[] = [];
  for (const cells of list) {
    const raw = (at.email >= 0 && cells[at.email]?.includes('@') ? cells[at.email]! : cells.find((c) => c.includes('@')) ?? '').replace(/^'/, '');
    // "Ad Soyad <adres>" biçimi
    const email = cleanEmail(raw.match(/<([^>]+)>/)?.[1] ?? raw);
    if (!validEmail(email)) {
      invalid++;
      continue;
    }
    const code = at.locale >= 0 ? cells[at.locale] : cells.find((c) => c !== raw && language(c));
    const word = at.status >= 0 ? cells[at.status] ?? '' : head ? '' : cells.find((c) => /^(unsubscribed|pending|unconfirmed|cleaned|stopped|bounced)$/i.test(c)) ?? '';
    rows.push({ email, locale: code && language(code) ? code : null, status: at.out >= 0 && /[1-9]/.test(cells[at.out] ?? '') ? 'out' : statusOf(word), frequency: cleanFrequency(at.frequency >= 0 ? cells[at.frequency] : '') });
  }
  return { rows, invalid, skipped: Math.max(0, total - IMPORT_LIMIT) };
}

/** CSV ya da satır satır adres listesini içe aktarır. `consent`: kişilerin izni zaten alınmış (başka bir servisten
 *  taşınıyor); adresler onaylı eklenir. Değilse her adrese onay e-postası gider ve abonelik onaylanınca başlar. Listede
 *  çıkmış görünenler eklenmez ve gönderilmeyecekler listesine girer; onay bekleyenler her durumda onay bekler. Kayıtlı
 *  adreslere dokunulmaz. `preview`: hiçbir şey yazılmaz, yalnızca ne olacağı sayılır. */
export function importSubscribers(text: string, opts: { consent: boolean; locale: Locale; preview?: boolean; source?: string }): ImportResult {
  const { rows, invalid, skipped } = parseList(text);
  const out: ImportResult = { added: 0, existing: 0, invalid, confirmations: 0, unsubscribed: 0, suppressed: 0, duplicate: 0, skipped };
  const fallback = language(opts.locale) ? opts.locale : defaultLocale();
  const source = opts.source ?? 'import';
  const known = new Set(db.select({ email: subscribers.email }).from(subscribers).all().map((r) => r.email));
  const blocked = new Set(db.select({ hash: suppressions.hash }).from(suppressions).all().map((r) => r.hash));
  const seen = new Set<string>();
  const fresh: (typeof subscribers.$inferInsert)[] = [];
  const left: string[] = [];
  for (const r of rows) {
    if (seen.has(r.email)) {
      out.duplicate++;
      continue;
    }
    seen.add(r.email);
    if (known.has(r.email)) out.existing++;
    else if (r.status === 'out') {
      out.unsubscribed++;
      left.push(r.email);
    } else if (blocked.size && blocked.has(hashOf(r.email))) out.suppressed++;
    else {
      const confirmed = opts.consent && r.status === 'ok';
      if (!confirmed) out.confirmations++;
      out.added++;
      fresh.push({ email: r.email, locale: r.locale ?? fallback, token: newToken(), source, frequency: r.frequency, confirmedAt: confirmed ? new Date() : null });
    }
  }
  if (opts.preview) return out;
  for (const part of chunks(fresh, 500)) db.transaction((tx) => part.forEach((v) => tx.insert(subscribers).values(v).onConflictDoNothing().run()));
  for (const part of chunks(left, 500)) db.transaction(() => part.forEach((email) => suppress(email)));
  count('import', source, out.added - out.confirmations);
  count('signup', source, out.confirmations);
  if (out.confirmations) void sendPendingConfirmations();
  return out;
}
