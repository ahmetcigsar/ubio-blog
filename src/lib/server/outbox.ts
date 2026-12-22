// Dışarıya giden bildirimler: webhook'lar, Bluesky ve Mastodon paylaşımı, bağlantı verilen sitelere webmention, anlık
// bildirimler ve gelen kutusunun e-postaları (bkz. inbox-mail).
// Her bildirim önce `outbox` tablosuna yazılır, sonra gönderilir: site o sırada kapansa da kaybolmaz, ulaşılamayan adres
// artan aralıklarla yeniden denenir. Sık çalışan bir zamanlanmış iş kuyruğu boşaltır (bkz. schedule); kayıttan hemen sonra
// kickOutbox ile beklemeden de çalıştırılır.
//
// Yazının yayımlanması kayıtta değil burada fark edilir (`liveAt` boş ve yayın zamanı gelmiş): zamanlanmış, listeden toplu
// yayımlanan ve API'den eklenen yazılar da aynı yoldan geçer. Paylaşım ve webmention on dakika bekler; yazı bu arada
// taslağa alınırsa gitmez.
import { pt } from '../pt';
import { and, asc, eq, gte, inArray, isNull, lt, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, isLocale, path } from '../i18n';
import { effectiveDescription } from '../seo-analysis';
import { env } from './env';
import { moduleOn, moduleState } from './modules';
import { safeGet, safePost } from './safe-fetch';
import { NETWORK_LABEL, NETWORKS, networkReady, readyNetworks, share, type Network } from './syndicate';
import { deliver, listWebhooks, type WebhookEvent } from './webhooks';
import { deliverPush, pushSubscriptions, type PushMessage } from './push';
import { inboxMailFailed, sendInboxMail, type InboxMail } from './inbox-mail';

const { outbox, posts, postTranslations } = schema;
type Row = typeof outbox.$inferSelect;
type PostRow = typeof posts.$inferSelect;

const MIN = 60_000;
/** Yayımdan sonra paylaşım ve webmention için bekleme. */
export const SHARE_GRACE_MS = 10 * MIN;
/** Başarısız denemeden sonra bekleme; liste bitince bildirim başarısız sayılır. */
const RETRY_MS = [5 * MIN, 30 * MIN, 2 * 60 * MIN, 6 * 60 * MIN];
const KEEP_MS = 30 * 86_400_000;
const MAX_MENTIONS = 30;

const add = (kind: Row['kind'], payload: Record<string, unknown>, dueAt = new Date()) => db.insert(outbox).values({ kind, payload, dueAt }).run();

/** Olayı dinleyen webhook'lara yazar ve göndermeyi başlatır. */
export function emit(event: WebhookEvent, data: Record<string, unknown>) {
  const hooks = listWebhooks().filter((w) => w.events.includes(event));
  for (const w of hooks) add('webhook', { hook: w.id, event, at: new Date().toISOString(), data });
  if (hooks.length) kickOutbox();
}

/** Yeni yorum ve mesaj için anlık bildirim: bildirim açılan her cihaza ayrı bir kayıt (biri ulaşmasa da ötekiler gider). */
export function queuePush(msg: PushMessage) {
  const subs = pushSubscriptions();
  for (const s of subs) add('push', { sub: s.id, ...msg });
  if (subs.length) kickOutbox();
}

/** Gelen kutusunun e-postası. Aynısı zaten bekliyorsa ikinci kez yazılmaz, zamanı ve deneme hakkı yenilenir.
 *  `delayMs`: "Geri al" için bekleme; geri alınan işin e-postası gönderim anında zaten elenir. */
export function queueMail(mail: InboxMail, delayMs = 0) {
  const dueAt = new Date(Date.now() + delayMs);
  const same = 'id' in mail
    ? db.select().from(outbox).where(and(eq(outbox.kind, 'email'), eq(outbox.status, 'pending'))).all().find((r) => r.payload.mail === mail.mail && r.payload.id === mail.id)
    : undefined;
  if (same) db.update(outbox).set({ dueAt, attempts: 0, error: null, payload: { ...mail } }).where(eq(outbox.id, same.id)).run();
  else add('email', { ...mail }, dueAt);
  if (!delayMs) kickOutbox();
}

const isLive = (p: PostRow | undefined): p is PostRow => Boolean(p && p.status === 'published' && !p.deletedAt && p.publishedAt && p.publishedAt.getTime() <= Date.now());
const postOf = (id: unknown) => db.select().from(posts).where(eq(posts.id, Number(id))).get();
/** Yazının sitede açılan dillerdeki metinleri, varsayılan dil başta. */
const textsOf = (postId: number) =>
  db.select().from(postTranslations).where(eq(postTranslations.postId, postId)).all()
    .filter((t) => isLocale(t.locale) && t.title)
    .sort((a, b) => Number(b.locale === defaultLocale()) - Number(a.locale === defaultLocale()));
const urlOf = (t: { locale: string; slug: string }) => env.siteUrl + path(t.locale, 'posts', t.slug);

/** Yerel adreste çalışan sitenin bağlantıları dışarıdan açılmaz: paylaşılmaz. */
const reachable = () => !/^(localhost|127\.|\[::1\]|.*\.(local|localhost|test|internal)$)/i.test(new URL(env.siteUrl).hostname);

const pendingOf = (postId: number) => db.select().from(outbox).where(inArray(outbox.kind, NETWORKS)).orderBy(asc(outbox.id)).all().filter((r) => r.payload.postId === postId);

/** Yazıyı hazır olan ağlarda paylaşım kuyruğuna koyar; paylaşılmış ya da bekleyen ağ atlanır. */
export function enqueueShares(postId: number) {
  const post = postOf(postId);
  if (!post || !reachable()) return;
  const waiting = new Set(pendingOf(postId).filter((r) => r.status === 'pending').map((r) => r.kind));
  for (const n of readyNetworks()) if (!post.syndicated?.[n] && !waiting.has(n)) add(n, { postId }, new Date(Date.now() + SHARE_GRACE_MS));
}

export interface Share { network: string; url: string | null; state: 'done' | 'pending' | 'failed'; error: string | null }
/** Düzenleyicide gösterilen paylaşım durumu. */
export function sharesOf(post: PostRow): Share[] {
  const rows = pendingOf(post.id);
  return NETWORKS.flatMap((n): Share[] => {
    const url = post.syndicated?.[n];
    if (url) return [{ network: NETWORK_LABEL[n], url, state: 'done', error: null }];
    const last = rows.filter((r) => r.kind === n).at(-1);
    return last && last.status !== 'done' ? [{ network: NETWORK_LABEL[n], url: null, state: last.status, error: last.error }] : [];
  });
}

/** Metindeki başka sitelere giden bağlantılar (Markdown ve yalın adres). */
export function outgoingLinks(body: string) {
  const own = new URL(env.siteUrl).host;
  const out = new Set<string>();
  for (const m of body.replace(/```[\s\S]*?```|`[^`\n]*`/g, ' ').matchAll(/https?:\/\/[^\s<>"'\]]+/g)) {
    let raw = m[0].replace(/[.,;:!?*_]+$/, '');
    // [metin](adres): kapanan parantez adresin parçası değildir; adresin içindeki eşleşmiş parantez kalır.
    while (raw.endsWith(')') && raw.split(')').length > raw.split('(').length) raw = raw.slice(0, -1).replace(/[.,;:!?*_]+$/, '');
    try {
      const u = new URL(raw);
      if (u.host !== own) out.add(u.href);
    } catch {
      // Adres değil: atlanır.
    }
  }
  return [...out].slice(0, MAX_MENTIONS);
}

/** Yayın zamanı gelen yazıların olayları: her yazı için bir kez. */
export function detectPublished(now = new Date()) {
  const due = db.select().from(posts).where(and(eq(posts.status, 'published'), isNull(posts.deletedAt), isNull(posts.liveAt), lte(posts.publishedAt, now))).all();
  for (const p of due) {
    db.update(posts).set({ liveAt: now }).where(eq(posts.id, p.id)).run();
    const texts = textsOf(p.id);
    const main = texts[0];
    if (!main) continue;
    emit('post.published', {
      id: p.id, title: main.title, excerpt: effectiveDescription({ ...main, excerpt: main.excerpt ?? '', seoDescription: main.seoDescription ?? '' }).text, url: urlOf(main), locale: main.locale, tags: main.tags,
      publishedAt: p.publishedAt!.toISOString(), translations: Object.fromEntries(texts.slice(1).map((t) => [t.locale, { title: t.title, url: urlOf(t) }])),
    });
    if (p.syndicate) enqueueShares(p.id);
    if (reachable() && moduleOn('webmention') && moduleState('webmention').settings.send !== false) {
      for (const t of texts) for (const target of outgoingLinks(t.body)) add('webmention', { postId: p.id, locale: t.locale, target }, new Date(now.getTime() + SHARE_GRACE_MS));
    }
  }
  return due.map((p) => p.id);
}

/** Sayfanın webmention adresi: önce Link başlığı, sonra sayfadaki ilk <link> ya da <a>. Yoksa null. */
export function webmentionEndpointOf(res: { url: string; link: string | null; body: string }): string | null {
  const isRel = (v: string | undefined) => (v ?? '').toLowerCase().split(/\s+/).includes('webmention');
  const at = (href: string) => {
    try {
      return new URL(href.replace(/&amp;/g, '&'), res.url).href;
    } catch {
      return null;
    }
  };
  for (const part of (res.link ?? '').split(/,(?=\s*<)/)) {
    const m = /<([^>]*)>(.*)/.exec(part);
    if (m && isRel(/;\s*rel\s*=\s*"?([^";]*)"?/i.exec(m[2]!)?.[1])) return at(m[1]!);
  }
  const html = res.body.replace(/<!--[\s\S]*?-->/g, '');
  for (const [tag] of html.matchAll(/<(?:link|a)\b[^>]*>/gi)) {
    const attr = (name: string) => {
      const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
      return m ? (m[1] ?? m[2] ?? m[3] ?? '') : undefined;
    };
    const href = attr('href');
    if (href !== undefined && isRel(attr('rel'))) return at(href);
  }
  return null;
}

/** Tek bildirimi gönderir. Gönderilecek bir şey kalmadıysa (yazı yayından kalktı, webhook silindi) sessizce biter. */
async function send(row: Row) {
  const p = row.payload;
  if (row.kind === 'webhook') {
    const hook = listWebhooks().find((w) => w.id === p.hook);
    if (hook) await deliver(hook, String(p.event), JSON.stringify({ event: p.event, createdAt: p.at, data: p.data }));
    return;
  }
  if (row.kind === 'push') {
    const sub = pushSubscriptions().find((s) => s.id === p.sub);
    if (sub) await deliverPush(sub, { title: String(p.title), body: String(p.body), url: String(p.url), tag: typeof p.tag === 'string' ? p.tag : undefined });
    return;
  }
  if (row.kind === 'email') return sendInboxMail(p);
  const post = postOf(p.postId);
  if (!isLive(post)) return;
  if (row.kind === 'webmention') {
    const text = textsOf(post.id).find((t) => t.locale === p.locale);
    const target = String(p.target);
    if (!text || !outgoingLinks(text.body).includes(target)) return;
    const agent = { userAgent: 'Mozilla/5.0 (compatible; site-webmention)', timeoutMs: 12_000 };
    const page = await safeGet(target, agent);
    const endpoint = webmentionEndpointOf(page);
    if (!endpoint) return;
    const status = await safePost(endpoint, { source: urlOf(text), target }, agent);
    if (status >= 500 || status === 429) throw new Error(pt('The address answered with {status}.', { status }));
    return;
  }
  const network: Network = row.kind;
  if (!post.syndicate || post.syndicated?.[network] || !networkReady(network)) return;
  const main = textsOf(post.id)[0];
  if (!main) return;
  const excerpt = effectiveDescription({ ...main, excerpt: main.excerpt ?? '', seoDescription: main.seoDescription ?? '' }).text;
  const url = await share(network, { title: main.title, excerpt, url: urlOf(main), locale: main.locale, key: `post-${post.id}-${row.id}` });
  // Gönderim sürerken yazı kaydedilmiş olabilir: yalnızca bu alan, son hâlinin üzerine yazılır.
  db.update(posts).set({ syndicated: { ...postOf(post.id)?.syndicated, [network]: url } }).where(eq(posts.id, post.id)).run();
}

/** Biten webhook'un gövdesi (ad, yorum, e-posta adresi) saklanmaz; hangi adrese hangi olayın gittiği kalır. */
const trimmed = (row: Row) => (row.kind === 'webhook' ? { hook: row.payload.hook, event: row.payload.event } : row.kind === 'push' ? { sub: row.payload.sub } : row.payload);

async function drain() {
  detectPublished();
  for (;;) {
    const row = db.select().from(outbox).where(and(eq(outbox.status, 'pending'), lte(outbox.dueAt, new Date()))).orderBy(asc(outbox.dueAt), asc(outbox.id)).get();
    if (!row) break;
    // Deneme önce yazılır: gönderim sırasında site kapanırsa aynı bildirim hemen ve sonsuza dek yinelenmez.
    const wait = RETRY_MS[row.attempts];
    db.update(outbox).set({ attempts: row.attempts + 1, dueAt: new Date(Date.now() + (wait ?? RETRY_MS.at(-1)!)) }).where(eq(outbox.id, row.id)).run();
    try {
      await send(row);
      db.update(outbox).set({ status: 'done', error: null, payload: trimmed(row) }).where(eq(outbox.id, row.id)).run();
    } catch (err) {
      const error = (err as Error).message?.slice(0, 300) || pt('Error');
      console.warn(`[outbox] ${row.kind} could not be sent:`, error);
      if (row.kind === 'email') inboxMailFailed(row.payload, error, wait === undefined);
      db.update(outbox).set(wait === undefined ? { status: 'failed', error, payload: trimmed(row) } : { error }).where(eq(outbox.id, row.id)).run();
    }
  }
  db.delete(outbox).where(and(inArray(outbox.status, ['done', 'failed']), lt(outbox.createdAt, new Date(Date.now() - KEEP_MS)))).run();
}

let running: Promise<void> | null = null;
let again = false;
/** Kuyruğu boşaltır; çalışıyorsa bitince bir kez daha bakılır. */
export function outboxTick(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await drain();
    } while (again);
  })().finally(() => (running = null));
  return running;
}
/** Beklemeden çalıştırır: isteğin yanıtı gönderimi beklemez. */
export function kickOutbox() {
  setTimeout(() => void outboxTick().catch((err) => console.error('[outbox]', err)), 0).unref?.();
}

/** Bir webhook'un son gönderimi. */
export function lastDelivery(hook: string) {
  const row = db.select().from(outbox).where(eq(outbox.kind, 'webhook')).all().filter((r) => r.payload.hook === hook).at(-1);
  return row ? { at: row.createdAt, status: row.status, error: row.error, event: String(row.payload.event) } : null;
}
/** Son bir haftada gönderilemeyen webhook ve paylaşımlar (üst çubuktaki uyarı). */
export const failedSends = () => db.select({ kind: outbox.kind }).from(outbox).where(and(eq(outbox.status, 'failed'), inArray(outbox.kind, ['webhook', ...NETWORKS]), gte(outbox.createdAt, new Date(Date.now() - 7 * 86_400_000)))).all().length;
