// Webmention alıcısı (https://www.w3.org/TR/webmention/): başka bir site yazımıza bağlantı verdiğini bildirir;
// kaynak sayfa okunur, gerçekten bağlantı varsa bahsetme bir yorum olarak onaya düşer (Gelen kutusu). Kaynak sayfa
// sonradan bağlantıyı kaldırır ya da silinirse yeniden bildirildiğinde bahsetme de silinir.
//
// Güvenlik: kaynak adresi ziyaretçiden gelir; iç ağa istek atılmaz (safe-fetch), boyut ve süre sınırlıdır, istekler
// kaynak başına ve günlük toplamda sınırlanır. Bahsetmenin metni düz metne çevrilir; HTML saklanmaz.
import { pt } from '../pt';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { decodeSegment, defaultLocale, isLocale, resolveLocalePath, t, type Locale } from '../i18n';
import { getPostBySlug } from './content';
import { env } from './env';
import { moduleOn } from './modules';
import { htmlTags } from './html-tags';
import { emit } from './outbox';
import { safeGet } from './safe-fetch';
import { hashIp, limitIp, rateLimit } from './security';
import { spamReason } from './spam';

const { comments } = schema;

/** Bahsetmeler yorum olarak saklanır: yorumlar kapalıyken alınmaz. */
export const webmentionOn = () => moduleOn('webmention') && moduleOn('comments');
export const WEBMENTION_PATH = '/api/webmention';

export type Accept = { ok: true } | { ok: false; status: number; error: string };

const plain = (html: string) =>
  html
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Hedef adres sitedeki yayımlanmış bir yazıya mı ait: yazı ve dili. */
export function targetPost(target: string): { postId: number; locale: Locale } | null {
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return null;
  }
  if (u.origin !== new URL(env.siteUrl).origin) return null;
  const pathname = u.pathname.replace(/(.)\/$/, '$1');
  const route = resolveLocalePath(pathname);
  const local = route.internal === undefined ? pathname : route.internal;
  if (!local) return null;
  // İç adres her dilde sayfa dosyasınınkidir (/posts/x; bkz. site-paths).
  const m = /^\/posts\/([^/]+)$/.exec(local);
  if (!m) return null;
  const row = getPostBySlug(route.locale, decodeSegment(m[1]!));
  return row ? { postId: row.post.id, locale: route.locale } : null;
}

/** Bildirimi kabul eder ya da reddeder; kabul edilen bildirim arka planda doğrulanır (202). */
export function acceptWebmention(source: string, target: string, ip: string): Accept {
  if (!webmentionOn()) return { ok: false, status: 404, error: pt('Webmention is off.') };
  let s: URL;
  try {
    s = new URL(source);
  } catch {
    return { ok: false, status: 400, error: pt('source is not a valid address.') };
  }
  if (!/^https?:$/.test(s.protocol) || source.length > 2000) return { ok: false, status: 400, error: pt('source must be http(s).') };
  if (source === target) return { ok: false, status: 400, error: pt('source and target cannot be the same.') };
  const post = targetPost(target);
  if (!post) return { ok: false, status: 400, error: pt('target is not a published post on this site.') };
  if (!limitIp('webmention', ip, 10, 3600_000) || !rateLimit('webmention', 200, 86_400_000)) return { ok: false, status: 429, error: pt('Too many requests.') };
  setTimeout(() => void verify(source, target, post, ip).catch((err) => console.warn('[webmention] could not be verified:', (err as Error).message)), 0).unref?.();
  return { ok: true };
}

/** Kaynak sayfadan okunanlar: hedeflerden birine bağlantı var mı, yazan, başlık ve özet (düz metne çevrilmemiş). Sayfa bir
 *  kez baştan sona okunur; boyutu ne olursa olsun süre onunla doğru orantılıdır (bkz. html-tags). */
export function readSource(html: string, targets: ReadonlySet<string>, source: string) {
  let linked = false;
  let person: string | undefined, name: string | undefined, siteName: string | undefined;
  let title: string | undefined, description: string | undefined, content: string | undefined;
  /** Son p-author ve okunmakta olan e-content etiketinin sonu. */
  let authorEnd = -1, contentStart = -1;
  /** Etiketten sonraki metin, bir sonraki etikete kadar; uzunsa ya da boşsa sayılmaz. */
  const textAt = (from: number, max: number) => {
    const text = html.slice(from, from + max + 1);
    const end = text.indexOf('<');
    return end > 0 ? text.slice(0, end) : undefined;
  };
  const short = (v: string | undefined, max: number) => (v && v.length <= max ? v : undefined);
  for (const tag of htmlTags(html)) {
    if (tag.close) {
      if (contentStart >= 0 && /^(?:div|article|section)$/.test(tag.name)) {
        if (tag.start > contentStart && tag.start - contentStart <= 4000) content ??= html.slice(contentStart, tag.start);
        contentStart = -1;
      }
      continue;
    }
    const href = tag.name === 'a' && !linked ? tag.attrs.get('href') : undefined;
    if (href) {
      try {
        linked = targets.has(new URL(href.replace(/&amp;/g, '&'), source).toString());
      } catch {
        // geçersiz adres: hedef olamaz
      }
    }
    if (tag.name === 'title') title ??= textAt(tag.end, 200);
    if (tag.name === 'meta') {
      if (tag.attrs.get('property')?.toLowerCase() === 'og:site_name') siteName ??= short(tag.attrs.get('content'), 80);
      if (tag.attrs.get('name')?.toLowerCase() === 'description') description ??= short(tag.attrs.get('content'), 500);
    }
    const classes = tag.attrs.get('class')?.split(/\s+/);
    if (!classes) continue;
    if (classes.includes('p-name')) {
      const text = textAt(tag.end, 80);
      name ??= text;
      if (authorEnd >= 0 && tag.start - authorEnd <= 400) person ??= text;
    }
    if (classes.includes('p-author')) authorEnd = tag.end;
    if (classes.includes('e-content') && contentStart < 0) contentStart = tag.end;
  }
  return { linked, author: person ?? name ?? siteName, title, summary: description ?? content };
}

/** Kaynak sayfayı okur; hedefe bağlantı varsa bahsetmeyi kaydeder (onay bekler), yoksa eskisini siler. */
export async function verify(source: string, target: string, post: { postId: number; locale: Locale }, ip: string) {
  const existing = db.select().from(comments).where(and(eq(comments.postId, post.postId), eq(comments.source, source))).get();
  let html = '';
  let gone = false;
  try {
    const res = await safeGet(source, { maxBytes: 1_000_000, timeoutMs: 12_000, userAgent: 'Mozilla/5.0 (compatible; site-webmention)' });
    if (res.status === 410 || res.status === 404) gone = true;
    else if (res.status >= 200 && res.status < 300 && /html/i.test(res.contentType || 'text/html')) html = res.body;
    else return;
  } catch (err) {
    console.warn('[webmention] source could not be read:', source, (err as Error).message);
    return;
  }
  const targets = new Set([target, target.replace(/\/$/, ''), `${target.replace(/\/$/, '')}/`]);
  const page = readSource(html, targets, source);
  const linked = !gone && page.linked;
  if (!linked) {
    if (existing) db.delete(comments).where(eq(comments.id, existing.id)).run();
    return;
  }
  const d = t(isLocale(post.locale) ? post.locale : defaultLocale());
  const { title, summary } = page;
  const author = page.author ?? new URL(source).hostname;
  const body = plain([title ? `${plain(title)} —` : '', plain(summary ?? '')].join(' ')).slice(0, 600) || d.mentionedYou;
  const name = plain(author).slice(0, 60) || new URL(source).hostname;
  const ipHash = hashIp(ip);
  const spam = spamReason(`${name} ${body} ${source}`, ipHash);
  if (existing) {
    // Değişen metin yeniden onay bekler: onaylanmış bir bahsetme sonradan başka bir metne dönüşüp yayında kalmasın.
    if (existing.name === name && existing.body === body) return;
    db.update(comments).set({ name, body, status: spam || existing.status === 'spam' ? 'spam' : 'pending' }).where(eq(comments.id, existing.id)).run();
    return;
  }
  db.insert(comments).values({ postId: post.postId, name, body, locale: post.locale, status: spam ? 'spam' : 'pending', spamReason: spam, source, ipHash }).run();
  if (!spam) emit('comment.created', { name, body, status: 'pending', source, post: { id: post.postId, url: target } });
}

/** Sayfaların <head>'ine yazılan webmention adresi. */
export const webmentionEndpoint = () => env.siteUrl + WEBMENTION_PATH;
