// Webmention alıcısı (https://www.w3.org/TR/webmention/): başka bir site yazımıza bağlantı verdiğini bildirir;
// kaynak sayfa okunur, gerçekten bağlantı varsa bahsetme bir yorum olarak onaya düşer (Gelen kutusu). Kaynak sayfa
// sonradan bağlantıyı kaldırır ya da silinirse yeniden bildirildiğinde bahsetme de silinir.
//
// Güvenlik: kaynak adresi ziyaretçiden gelir; iç ağa istek atılmaz (safe-fetch), boyut ve süre sınırlıdır, istekler
// kaynak başına ve günlük toplamda sınırlanır. Bahsetmenin metni düz metne çevrilir; HTML saklanmaz.
import { pt } from '../pt';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, isLocale, resolveLocalePath, t, type Locale } from '../i18n';
import { getPostBySlug } from './content';
import { env } from './env';
import { moduleOn } from './modules';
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
  const row = getPostBySlug(route.locale, decodeURIComponent(m[1]!));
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
  const linked = !gone && [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)].some((m) => {
    try {
      return targets.has(new URL(m[1]!.replace(/&amp;/g, '&'), source).toString());
    } catch {
      return false;
    }
  });
  if (!linked) {
    if (existing) db.delete(comments).where(eq(comments.id, existing.id)).run();
    return;
  }
  const d = t(isLocale(post.locale) ? post.locale : defaultLocale());
  const author = /class\s*=\s*["'][^"']*\bp-author\b[\s\S]{0,400}?class\s*=\s*["'][^"']*\bp-name\b[^"']*["'][^>]*>([^<]{1,80})</i.exec(html)?.[1]
    ?? /class\s*=\s*["'][^"']*\bp-name\b[^"']*["'][^>]*>([^<]{1,80})</i.exec(html)?.[1]
    ?? /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,80})["']/i.exec(html)?.[1]
    ?? new URL(source).hostname;
  const title = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1];
  const summary = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,500})["']/i.exec(html)?.[1]
    ?? /class\s*=\s*["'][^"']*\be-content\b[^"']*["'][^>]*>([\s\S]{1,4000}?)<\/(?:div|article|section)>/i.exec(html)?.[1];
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
