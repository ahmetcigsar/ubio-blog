// E-bülten: çift onaylı e-posta aboneliği, yeni yazı duyuruları (tek tek ya da haftalık özet), panelden yazılan
// bültenler ve bunların gönderimi. Abone yalnızca kendi onayladığı adrese e-posta alır; her e-postada tek tıkla
// çıkış bağlantısı bulunur.
//
// Gönderim: her e-posta bir "gönderim"dir (newsletter_issues). Gönderim başlarken o anki onaylı aboneler için
// birer teslim kaydı açılır (newsletter_deliveries); kuyruk bu kayıtları sırayla işler. Sunucu gönderimin ortasında
// yeniden başlarsa kuyruk kaldığı yerden sürer; başarısız teslimler sonraki turlarda MAX_ATTEMPTS kez denenir.
import { pt } from '../pt';
import { UserError } from './http';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { db, schema } from '../../db';
import type { ImageVariant } from '../../db/schema';
import { allLanguages, defaultLocale, dirOf, fallbacks, isLocale, language, localSetting, path, t, type Locale } from '../i18n';
import { emit } from './outbox';
import { getSettings, siteIdentity } from './content';
import { moduleOn, moduleState } from './modules';
import { sendEmail } from './email';
import { env } from './env';
import { plainExcerpt } from './markdown';
import { imageIdsIn, imagesById, imageUrl } from './images';
import { publicUrl } from './storage';
import { zoned, zonedParts } from '../time';
import { mailReady as providerMailReady } from './providers';
import { audit } from './audit';
import { onShutdown, shuttingDown } from './lifecycle';
import { rateLimit } from './security';

const { subscribers, posts, postTranslations, images, newsletterIssues: issues, newsletterDeliveries: deliveries, newsletterLinks: links } = schema;
type Issue = typeof issues.$inferSelect;
type Translation = typeof postTranslations.$inferSelect;
type ImageRow = typeof images.$inferSelect;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_GAP_MS = 60 * 60_000;
/** Bu süreden eski bir tarihle yayımlanan yazı duyurulmaz. */
const ANNOUNCE_WINDOW_MS = 7 * 86_400_000;
/** Onaylanmayan abonelik isteği bu süreden sonra silinir. */
const UNCONFIRMED_KEEP_MS = 7 * 86_400_000;
/** Yazı son kaydedildikten bu kadar sonra duyurulur: yayımladıktan hemen sonra fark edilen bir hata
 *  düzeltilebilsin ya da yazı geri çekilebilsin diye. Gönderilen e-posta geri alınamaz. */
export const ANNOUNCE_GRACE_MS = 10 * 60_000;
/** Başarısız teslim bu kadar denenir (turlar beş dakika arayla). */
export const MAX_ATTEMPTS = 3;
/** İki e-posta arasındaki bekleme: sağlayıcının hız sınırına takılmamak için. */
const SEND_GAP_MS = 150;
/** İçe aktarmada en fazla bu kadar satır işlenir. */
const IMPORT_LIMIT = 5000;

export const validEmail = (email: string) => EMAIL.test(email.trim().toLowerCase());
const mailReady = () => providerMailReady();

/** Abonelik açık mı: E-bülten modülü etkin ve e-posta gönderimi kurulu (geliştirmede günlüğe yazılır). */
export const newsletterOn = () => moduleOn('newsletter') && (mailReady() || env.dev);

// --- Haftalık özet takvimi ---

/** Yeni yazılar nasıl duyurulur: her yazı ayrı ya da haftalık özetle. */
export const newsletterMode = (): 'each' | 'weekly' => (moduleState('newsletter').settings.frequency === 'weekly' ? 'weekly' : 'each');
const digestDay = () => Number(moduleState('newsletter').settings.digestDay ?? 1) % 7;
const dayNames = () => [pt('Sunday'), pt('Monday'), pt('Tuesday'), pt('Wednesday'), pt('Thursday'), pt('Friday'), pt('Saturday')];
const DIGEST_HOUR = 9;

/** `after`dan sonraki ilk özet anı (seçili gün, sitenin saat dilimiyle 09.00). Gün takvimde ilerletilir, sonra
 *  o günün 09.00'u ana çevrilir: yaz saatine geçilen haftada da özet yerel 09.00'da gider. */
export function nextDigestAt(after: Date, day = digestDay()): Date {
  const p = zonedParts(after);
  const today = Date.UTC(p.year, p.month - 1, p.day);
  const slotAt = (plus: number) => zoned(`${new Date(today + plus * 86_400_000).toISOString().slice(0, 10)}T0${DIGEST_HOUR}:00`);
  const ahead = (day - new Date(today).getUTCDay() + 7) % 7;
  const slot = slotAt(ahead);
  return slot.getTime() <= after.getTime() ? slotAt(ahead + 7) : slot;
}
/** "Pazartesi 09.00" */
export const digestLabel = () => `${dayNames()[digestDay()]} 0${DIGEST_HOUR}.00`;

// --- Abonelik ---

const site = () => new URL(env.siteUrl).hostname;
/** Abonenin dili sonradan kapatılmış olabilir: bağlantılar ve metinler açık bir dile düşer. */
const liveLocale = (locale: Locale) => fallbacks(locale).find((l) => isLocale(l)) ?? defaultLocale();
const manageUrl = (locale: Locale, key: 'onay' | 'cik', token: string) => `${env.siteUrl}${path(liveLocale(locale), 'subscribe')}?${key}=${token}`;

async function sendConfirmation(email: string, locale: Locale, token: string) {
  const url = manageUrl(locale, 'onay', token);
  const m = t(liveLocale(locale)).mail;
  await sendEmail({ to: email, subject: m.confirmSubject({ site: site() }), text: m.confirmText({ site: site(), url }) });
}

const newToken = () => randomBytes(24).toString('base64url');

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
  const token = newToken();
  db.insert(subscribers).values({ email, locale, token }).run();
  await sendConfirmation(email, locale, token);
  return true;
}

export const subscriberByToken = (token: string) => (token ? db.select().from(subscribers).where(eq(subscribers.token, token.slice(0, 80))).get() ?? null : null);

export function confirmSubscription(token: string) {
  const s = subscriberByToken(token);
  if (!s) return false;
  if (!s.confirmedAt) {
    db.update(subscribers).set({ confirmedAt: new Date() }).where(eq(subscribers.id, s.id)).run();
    emit('subscriber.confirmed', { email: s.email, locale: s.locale });
    // Beklenmez: onay sayfası e-posta sağlayıcısına takılmasın.
    void sendWelcome(s).catch((err) => console.error('[newsletter] welcome email could not be sent:', err));
  }
  return true;
}

/** Hoş geldin e-postası (Modüller → E-bülten): metni dile göre panelden yazılır, boşsa hazır metin gider. */
export function welcomeMail(locale: Locale, token: string) {
  const l = liveLocale(locale);
  const m = t(l).mail;
  const s = getSettings();
  return buildLetterMail({ subject: localSetting(s, 'welcomeSubject', l) || m.welcomeSubject, body: localSetting(s, 'welcomeText', l) || m.welcomeText, locale: l }, manageUrl(l, 'cik', token));
}
async function sendWelcome(s: { email: string; locale: Locale; token: string }) {
  if (!newsletterOn() || moduleState('newsletter').settings.welcome !== true) return;
  await sendEmail({ to: s.email, ...welcomeMail(s.locale, s.token) });
}
/** Örneği yalnızca yöneticiye gönderir. */
export async function sendTestWelcome(locale: Locale) {
  if (!env.adminEmail) throw new NewsletterError(pt('ADMIN_EMAIL is not set.'));
  const mail = welcomeMail(locale, 'ornek');
  await sendEmail({ to: env.adminEmail, ...mail, subject: `${pt('[Test]')} ${mail.subject}` });
  return env.adminEmail;
}

export function unsubscribe(token: string) {
  const s = subscriberByToken(token);
  if (!s) return false;
  db.delete(subscribers).where(eq(subscribers.id, s.id)).run();
  return true;
}

/** Aboneler, en yeni önce; `q` adreste geçen bir parça. */
export function listSubscribers(q = '') {
  const needle = q.trim().toLowerCase().slice(0, 100);
  const rows = db.select().from(subscribers).orderBy(desc(subscribers.createdAt)).all();
  return needle ? rows.filter((r) => r.email.includes(needle)) : rows;
}
export function deleteSubscriber(id: number) {
  const s = db.select().from(subscribers).where(eq(subscribers.id, id)).get();
  if (s) db.delete(subscribers).where(eq(subscribers.id, id)).run();
  return s ?? null;
}

const confirmedSubscribers = (audience = 'all') =>
  db
    .select()
    .from(subscribers)
    .where(audience === 'all' ? isNotNull(subscribers.confirmedAt) : and(isNotNull(subscribers.confirmedAt), eq(subscribers.locale, audience)))
    .all();
export const audienceCount = (audience = 'all') => confirmedSubscribers(audience).length;

/** Abone listesi CSV olarak (e-posta, dil, durum, istek ve onay tarihi). */
export function subscribersCsv() {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = listSubscribers().map((r) => [r.email, r.locale, r.confirmedAt ? 'confirmed' : 'pending', r.createdAt.toISOString(), r.confirmedAt?.toISOString() ?? ''].map(cell).join(','));
  return ['email,language,status,requested,confirmed', ...rows].join('\n') + '\n';
}

export interface ImportResult { added: number; existing: number; invalid: number; confirmations: number }

/** CSV ya da satır satır adres listesini içe aktarır: her satırda bir e-posta, isteğe bağlı olarak yanında dil kodu.
 *  `consent`: kişilerin izni zaten alınmış (başka bir servisten taşınıyor); adresler onaylı eklenir. Değilse her
 *  adrese onay e-postası gider ve abonelik onaylanınca başlar. Kayıtlı adreslere dokunulmaz. */
export function importSubscribers(text: string, opts: { consent: boolean; locale: Locale }): ImportResult {
  const out: ImportResult = { added: 0, existing: 0, invalid: 0, confirmations: 0 };
  const fallback = language(opts.locale) ? opts.locale : defaultLocale();
  const seen = new Set<string>();
  const toConfirm: { email: string; locale: Locale; token: string }[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, IMPORT_LIMIT);
  for (const line of lines) {
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const email = cells.find((c) => c.includes('@'))?.toLowerCase().slice(0, 200);
    // Başlık satırı (email,dil…) sayılmaz.
    if (!email) {
      if (!/^e-?mail|^e-?posta|^adres/i.test(cells[0] ?? '')) out.invalid++;
      continue;
    }
    if (!EMAIL.test(email)) {
      out.invalid++;
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    if (db.select({ id: subscribers.id }).from(subscribers).where(eq(subscribers.email, email)).get()) {
      out.existing++;
      continue;
    }
    const code = cells.find((c) => c !== email && language(c));
    const locale = code ?? fallback;
    const token = newToken();
    db.insert(subscribers).values({ email, locale, token, confirmedAt: opts.consent ? new Date() : null }).run();
    out.added++;
    if (!opts.consent) toConfirm.push({ email, locale, token });
  }
  out.confirmations = toConfirm.length;
  // Onay e-postaları arka planda, aralıklarla gider: istek beklemez.
  if (toConfirm.length)
    void (async () => {
      for (const c of toConfirm) {
        await sendConfirmation(c.email, c.locale, c.token).catch((err) => console.error('[newsletter] confirmation email could not be sent:', err));
        await sleep(SEND_GAP_MS);
      }
    })();
  return out;
}

// --- E-posta şablonu ---

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const C = { bg: '#eceef3', ink: '#0c0f16', body: '#50566a', muted: '#666c7f', accent: '#3654f5', line: '#e3e6ee', soft: '#f5f6f9' };
const cell = (html: string, pad = '0 32px 24px', style = '') => `<tr><td style="padding:${pad};font-family:${FONT};${style}">${html}</td></tr>`;
const absolute = (u: string) => {
  try {
    return new URL(u, env.siteUrl).toString();
  } catch {
    return u;
  }
};

/** E-postada gösterilecek görsel: e-posta istemcileri AVIF'i, bazıları WebP'yi açamaz; önce JPEG seçilir. */
function emailImage(img: ImageRow | null | undefined, maxWidth = 1120) {
  if (!img) return null;
  const pick = (format: ImageVariant['format']) => img.variants.filter((v) => v.format === format && v.w <= maxWidth).at(-1);
  const v = pick('jpeg') ?? pick('webp');
  return { src: absolute(publicUrl(v ? v.key : img.originalKey)), alt: img.alt ?? '' };
}

/** Bağlantı izleyicisi: gerçek gönderimde e-postadaki bağlantılar sayaç adresinden geçer; önizlemede olduğu gibi kalır. */
type Link = (url: string) => string;
const plain: Link = (u) => u;

/** Bütün e-postaların ortak çerçevesi: kart, içerik satırları ve alt bilgi (neden aldınız, çıkış). */
function frame(o: { locale: Locale; title: string; preheader: string; rows: string; out: string }) {
  const l = liveLocale(o.locale);
  const m = t(l).mail;
  return `<!doctype html>
<html lang="${l}" dir="${dirOf(l)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(o.title)}</title>
</head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;">${esc(o.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;">
<tr><td style="height:8px;font-size:0;line-height:0;">&nbsp;</td></tr>
${o.rows}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="padding:20px 32px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${C.muted};">${esc(m.announceWhy({ site: site() }))}<br><a href="${esc(o.out)}" style="color:${C.muted};text-decoration:underline;">${esc(m.announceLeave)}</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
const textFooter = (locale: Locale, out: string) => {
  const m = t(liveLocale(locale)).mail;
  return `\n\n—\n${m.announceWhy({ site: site() })}\n${m.announceTextLeave}: ${out}`;
};

const leadRow = (text: string) => cell(esc(text), '24px 32px 8px', `font-size:13px;line-height:1.5;color:${C.muted};`);
const noteRow = (note: string) =>
  cell(
    `<div style="border-left:3px solid ${C.accent};padding:2px 0 2px 14px;font-size:15px;line-height:1.6;color:${C.ink};">${esc(note).replace(/\n/g, '<br>')}</div>`,
    '8px 32px 20px',
  );
const imageRow = (img: { src: string; alt: string }, href: string) =>
  cell(`<a href="${esc(href)}"><img src="${esc(img.src)}" alt="${esc(img.alt)}" width="496" style="display:block;width:100%;max-width:496px;height:auto;border:0;border-radius:12px;"></a>`, '8px 32px 20px');
const buttonRow = (href: string, label: string) =>
  cell(`<a href="${esc(href)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:${C.accent};color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">${esc(label)}</a>`, '0 32px 32px');

export interface MailPost { locale: Locale; title: string; slug: string; excerpt: string | null; body: string; newsletterNote?: string | null; cover?: ImageRow | null }
const postUrl = (p: MailPost) => env.siteUrl + path(p.locale, 'posts', p.slug);
const excerptOf = (p: MailPost, n = 280) => p.excerpt || plainExcerpt(p.body, n);

/** Tek yazının duyurusu: isteğe bağlı kişisel not, kapak görseli, başlık, özet ve "Yazıyı oku". */
export function buildPostMail(p: MailPost, out: string, link: Link = plain) {
  const l = p.locale;
  const m = t(l).mail;
  const url = link(postUrl(p));
  const excerpt = excerptOf(p);
  const note = p.newsletterNote?.trim() ?? '';
  const lead = m.announceLead({ name: siteIdentity(l).name });
  const img = emailImage(p.cover);
  const rows = [
    leadRow(lead),
    note ? noteRow(note) : '',
    img ? imageRow(img, url) : '',
    cell(`<a href="${esc(url)}" style="color:${C.ink};text-decoration:none;">${esc(p.title)}</a>`, '0 32px 12px', `font-size:26px;line-height:1.25;font-weight:700;color:${C.ink};`),
    cell(esc(excerpt), '0 32px 24px', `font-size:16px;line-height:1.65;color:${C.body};`),
    buttonRow(url, m.announceRead),
  ].join('\n');
  const text = `${lead}:\n\n${note ? `${note}\n\n` : ''}${p.title}\n\n${excerpt}\n\n${m.announceTextRead}: ${url}${textFooter(l, out)}`;
  return { subject: p.title, text, html: frame({ locale: l, title: p.title, preheader: note || excerpt, rows, out }) };
}

/** Haftalık özet: o hafta yayımlanan yazılar tek e-postada, her biri başlık, özet ve bağlantıyla. */
export function buildDigestMail(locale: Locale, items: MailPost[], out: string, link: Link = plain) {
  const l = liveLocale(locale);
  const m = t(l).mail;
  const name = siteIdentity(l).name;
  const subject = m.digestSubject({ name });
  const lead = m.digestLead({ name });
  const blocks = items.map((p, i) => {
    const url = link(postUrl(p));
    const img = emailImage(p.cover);
    return [
      i > 0 ? cell(`<div style="border-top:1px solid ${C.line};font-size:0;line-height:0;">&nbsp;</div>`, '0 32px 20px') : '',
      img ? imageRow(img, url) : '',
      cell(`<a href="${esc(url)}" style="color:${C.ink};text-decoration:none;">${esc(p.title)}</a>`, '0 32px 8px', `font-size:20px;line-height:1.3;font-weight:700;color:${C.ink};`),
      cell(esc(excerptOf(p, 220)), '0 32px 10px', `font-size:15px;line-height:1.6;color:${C.body};`),
      cell(`<a href="${esc(url)}" style="color:${C.accent};font-weight:600;text-decoration:none;">${esc(m.digestRead)} →</a>`, '0 32px 24px', 'font-size:15px;'),
    ].join('\n');
  });
  const rows = [leadRow(lead), cell('', '0 0 4px'), ...blocks, cell('', '0 0 8px')].join('\n');
  const text = `${lead}:\n\n${items.map((p) => `${p.title}\n${excerptOf(p, 220)}\n${link(postUrl(p))}`).join('\n\n')}${textFooter(l, out)}`;
  return { subject, text, html: frame({ locale: l, title: subject, preheader: items.map((p) => p.title).join(' · '), rows, out }) };
}

const LETTER_STYLE: Record<string, string> = {
  p: `margin:0 0 16px;font-size:16px;line-height:1.65;color:${C.body};`,
  h1: `margin:8px 0 12px;font-size:24px;line-height:1.3;font-weight:700;color:${C.ink};`,
  h2: `margin:24px 0 10px;font-size:20px;line-height:1.3;font-weight:700;color:${C.ink};`,
  h3: `margin:20px 0 8px;font-size:17px;line-height:1.35;font-weight:700;color:${C.ink};`,
  ul: `margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.65;color:${C.body};`,
  ol: `margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.65;color:${C.body};`,
  li: 'margin:0 0 6px;',
  blockquote: `margin:0 0 16px;border-left:3px solid ${C.line};padding:2px 0 2px 14px;color:${C.muted};`,
  pre: `margin:0 0 16px;padding:12px 14px;background:${C.soft};border-radius:8px;font-size:13px;line-height:1.5;white-space:pre-wrap;`,
  code: `font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.9em;background:${C.soft};border-radius:4px;padding:1px 4px;`,
  hr: `border:0;border-top:1px solid ${C.line};margin:24px 0;`,
  a: `color:${C.accent};text-decoration:underline;`,
  img: 'display:block;max-width:100%;height:auto;border:0;border-radius:10px;margin:0 0 16px;',
  strong: `font-weight:700;color:${C.ink};`,
  // Eğik yazı kullanılmaz: vurgu kalın gösterilir.
  em: 'font-style:normal;font-weight:600;',
};

/** Sitedeki bir görselin adresi, görselin şimdiki dosyasına çevrilir: Medya'dan değiştirilen görsel metinde eski
 *  adresiyle durur ama e-postaya yenisi girer. Sitede olmayan adres olduğu gibi kalır. */
function currentImage(src: string) {
  const [id] = imageIdsIn(src);
  const row = id ? imagesById([id])[0] : undefined;
  return row ? imageUrl(row, 1600) : src;
}

/** Bültenin Markdown metni e-posta HTML'ine: stiller satır içi, yalnızca güvenli etiketler; bağlantılar sayaçtan geçer. */
export function letterHtml(md: string, link: Link = plain) {
  const raw = marked.parse(md, { async: false, gfm: true }) as string;
  const style = (tagName: string) => (_tag: string, attribs: sanitizeHtml.Attributes) => ({ tagName, attribs: { ...attribs, style: LETTER_STYLE[tagName] ?? '' } });
  return sanitizeHtml(raw, {
    allowedTags: ['p', 'br', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'a', 'img', 'strong', 'b', 'em', 'i', 'del', 's'],
    allowedAttributes: { '*': ['style'], a: ['href', 'style'], img: ['src', 'alt', 'style'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      ...Object.fromEntries(Object.keys(LETTER_STYLE).filter((k) => k !== 'a' && k !== 'img').map((k) => [k, style(k)])),
      h4: style('h3'),
      b: style('strong'),
      i: style('em'),
      a: (_tag, attribs) => ({ tagName: 'a', attribs: { href: attribs.href?.startsWith('mailto:') ? attribs.href : link(absolute(attribs.href ?? '')), style: LETTER_STYLE.a! } }),
      img: (_tag, attribs) => ({ tagName: 'img', attribs: { src: absolute(currentImage(attribs.src ?? '')), alt: attribs.alt ?? '', style: LETTER_STYLE.img! } }),
    },
  });
}

/** Panelden yazılan bülten. */
export function buildLetterMail(issue: Pick<Issue, 'subject' | 'body' | 'locale'>, out: string, link: Link = plain) {
  const body = letterHtml(issue.body, link);
  const rows = cell(body, '24px 32px 12px');
  const text = `${issue.body.trim()}${textFooter(issue.locale, out)}`;
  return { subject: issue.subject, text, html: frame({ locale: issue.locale, title: issue.subject, preheader: plainExcerpt(issue.body, 140), rows, out }) };
}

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

type Mail = { subject: string; text: string; html: string };
/** Gönderimin bir abone için e-postasını kuran işlev; içerik kalmadıysa null. */
function builderFor(issue: Issue, link: Link): (locale: Locale, out: string) => Mail | null {
  if (issue.kind === 'letter') return (_l, out) => buildLetterMail(issue, out, link);
  const items = loadPosts(issue.postIds);
  if (issue.kind === 'post')
    return (locale, out) => {
      const it = items[0];
      const tr = it && pickTranslation(it.trs, locale);
      return tr ? buildPostMail(asMail(tr, it.cover), out, link) : null;
    };
  return (locale, out) => {
    const list = items.map((it) => ({ tr: pickTranslation(it.trs, locale), cover: it.cover })).filter((x) => x.tr).map((x) => asMail(x.tr!, x.cover));
    return list.length ? buildDigestMail(locale, list, out, link) : null;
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

/** Sayaç adresinin hedefi; tıklama sayılır (kimin tıkladığı tutulmaz). */
/** `source`: tıklayanın IP özeti; aynı kaynaktan aynı bağlantıya günde bir tıklama sayılır (sıralı kimliklerle sayaç
 *  şişirilemesin). Yönlendirme her durumda yapılır. */
export function followLink(id: number, source = '') {
  const row = db.select().from(links).where(eq(links.id, id)).get();
  if (!row) return null;
  if (rateLimit(`eb:${source}:${id}`, 1, 86_400_000) && rateLimit(`eb:${source}`, 60, 3600_000)) {
    db.update(links).set({ clicks: sql`${links.clicks} + 1` }).where(eq(links.id, id)).run();
  }
  return row.url;
}

// --- Kuyruk ---

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const getIssue = (id: number) => db.select().from(issues).where(eq(issues.id, id)).get() ?? null;

/** Gönderimi başlatır: o anki onaylı aboneler için teslim kayıtları açılır; kuyruk sonraki turda gönderir. */
function startIssue(id: number) {
  const issue = getIssue(id);
  if (!issue || issue.status !== 'draft') return 0;
  const subs = confirmedSubscribers(issue.kind === 'letter' ? issue.audience : 'all');
  db.transaction((tx) => {
    for (const s of subs) tx.insert(deliveries).values({ issueId: id, subscriberId: s.id }).onConflictDoNothing().run();
    tx.update(issues).set({ status: subs.length ? 'sending' : 'sent', recipients: subs.length, startedAt: new Date(), updatedAt: new Date(), finishedAt: subs.length ? null : new Date() }).where(eq(issues.id, id)).run();
  });
  return subs.length;
}

/** Yazıların "kaç aboneye duyuruldu" sayısı gönderimle birlikte ilerler. */
function syncPostCounts(issue: Issue) {
  if (issue.kind === 'letter' || !issue.postIds.length) return;
  db.update(posts).set({ notifiedCount: issue.sentCount }).where(inArray(posts.id, issue.postIds)).run();
}

function finishIfDone(id: number) {
  const left = db.select({ n: sql<number>`count(*)` }).from(deliveries).where(and(eq(deliveries.issueId, id), inArray(deliveries.status, ['pending', 'sending']))).get()?.n ?? 0;
  if (!left) db.update(issues).set({ status: 'sent', finishedAt: new Date(), updatedAt: new Date() }).where(eq(issues.id, id)).run();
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

/** Yarıda kalan sahiplenmeler (gönderim sırasında süreç durdu): e-posta gitmiş olabileceği için yeniden
 *  denenmez, başarısız sayılır ve gerekçesi yazılır. */
function releaseStaleClaims() {
  const stale = db
    .update(deliveries)
    .set({ status: 'failed', attempts: MAX_ATTEMPTS, error: pt('The server stopped while sending; not tried again so that it is not sent twice.') })
    .where(and(eq(deliveries.status, 'sending'), lt(deliveries.claimedAt, new Date(Date.now() - CLAIM_LEASE_MS))))
    .returning({ issueId: deliveries.issueId })
    .all();
  for (const { issueId } of stale) db.update(issues).set({ failedCount: sql`${issues.failedCount} + 1` }).where(eq(issues.id, issueId)).run();
}

async function drain() {
  try {
    releaseStaleClaims();
    for (const issue of db.select().from(issues).where(eq(issues.status, 'sending')).orderBy(issues.id).all()) {
      if (!newsletterOn()) return;
      const build = builderFor(issue, tracker(issue.id));
      const pending = db
        .select({ sub: subscribers, attempts: deliveries.attempts })
        .from(deliveries)
        .innerJoin(subscribers, eq(subscribers.id, deliveries.subscriberId))
        .where(and(eq(deliveries.issueId, issue.id), eq(deliveries.status, 'pending')))
        .all();
      for (const { sub, attempts } of pending) {
        if (!newsletterOn() || shuttingDown()) return;
        const key = and(eq(deliveries.issueId, issue.id), eq(deliveries.subscriberId, sub.id));
        // Önce sahiplenilir: aynı veritabanını kullanan ikinci bir süreç (örtüşen dağıtım) aynı aboneye göndermez.
        const claimed = db.update(deliveries).set({ status: 'sending', claimedAt: new Date() }).where(and(key, eq(deliveries.status, 'pending'))).returning({ id: deliveries.subscriberId }).get();
        if (!claimed) continue;
        const out = manageUrl(sub.locale, 'cik', sub.token);
        const mail = build(sub.locale, out);
        if (!mail) {
          // Yazı yayından kalkmış ya da silinmiş: yeniden denemek bir şey değiştirmez.
          db.update(deliveries).set({ status: 'failed', attempts: MAX_ATTEMPTS, error: pt('The content is no longer published.') }).where(key).run();
          db.update(issues).set({ failedCount: sql`${issues.failedCount} + 1` }).where(eq(issues.id, issue.id)).run();
          continue;
        }
        try {
          await sendEmail({ to: sub.email, ...mail, headers: { 'List-Unsubscribe': `<${out}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
          db.update(deliveries).set({ status: 'sent', sentAt: new Date(), attempts: attempts + 1, error: null }).where(key).run();
          db.update(issues).set({ sentCount: sql`${issues.sentCount} + 1`, updatedAt: new Date() }).where(eq(issues.id, issue.id)).run();
        } catch (err) {
          const failed = attempts + 1 >= MAX_ATTEMPTS;
          console.error('[newsletter] could not be sent:', err);
          db.update(deliveries).set({ status: failed ? 'failed' : 'pending', attempts: attempts + 1, error: String((err as Error)?.message ?? err).slice(0, 300) }).where(key).run();
          if (failed) db.update(issues).set({ failedCount: sql`${issues.failedCount} + 1` }).where(eq(issues.id, issue.id)).run();
        }
        await sleep(SEND_GAP_MS);
      }
      const after = getIssue(issue.id)!;
      syncPostCounts(after);
      finishIfDone(issue.id);
      if (getIssue(issue.id)?.status === 'sent' && after.sentCount) audit(after.kind === 'letter' ? 'bulten-gitti' : 'duyuru', pt('{title} · {n} {n|subscriber|subscribers}', { title: issueTitle(after), n: after.sentCount }));
    }
  } catch (err) {
    console.error('[newsletter]', err);
  }
}

// --- Yeni yazıların duyurusu ---

/** Taslakta biriken haftalık özet (en fazla bir tane). */
export const pendingDigest = () => db.select().from(issues).where(and(eq(issues.kind, 'digest'), eq(issues.status, 'draft'))).orderBy(issues.id).get() ?? null;
/** Haftalık özette sırada bekleyen yazılar: duyuru işareti konmuştur ama e-posta henüz gitmemiştir. */
export const queuedPostIds = () => new Set(pendingDigest()?.postIds ?? []);

/** Yazı haftalık özete eklendiğinde ya da eklenecekken özetin gideceği an. */
export function digestSlotFor(ready: Date) {
  const draft = pendingDigest();
  const slot = draft ? nextDigestAt(draft.createdAt) : null;
  return slot && slot > ready ? slot : nextDigestAt(ready);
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

/** Duyurusu gelen yazıları gönderime dönüştürür: her yazı ayrı bir gönderim olur ya da haftalık özete eklenir.
 *  Zamanı gelmiş özet de burada başlatılır. Her yazı bir kez işlenir; geçmiş tarihle yayımlananlar duyurulmaz. */
export function queueDuePosts() {
  const weekly = newsletterMode() === 'weekly';
  for (const post of duePosts()) {
    // İşaretleme ve kuyruğa alma tek işlemdir: arada süreç durursa yazı ne iki kez duyurulur ne de duyurusuz kalır.
    // (Zamanlanmış yazının arama motorlarına bildirimi posts.ts'teki yayın turundadır.)
    db.transaction(() => {
      db.update(posts).set({ notifiedAt: new Date(), notifiedCount: 0 }).where(eq(posts.id, post.id)).run();
      if (!newsletterOn() || !post.publishedAt || Date.now() - post.publishedAt.getTime() > ANNOUNCE_WINDOW_MS) return;
      if (weekly) {
        const draft = pendingDigest();
        if (draft) db.update(issues).set({ postIds: [...draft.postIds, post.id], updatedAt: new Date() }).where(eq(issues.id, draft.id)).run();
        else db.insert(issues).values({ kind: 'digest', subject: pt('Weekly digest'), postIds: [post.id] }).run();
      } else {
        const id = db.insert(issues).values({ kind: 'post', subject: titleOfPost(post.id), postIds: [post.id] }).returning({ id: issues.id }).get().id;
        startIssue(id);
      }
    });
  }
  // Özetin günü geldiyse (ya da her yazının ayrı gittiği düzene geçildiyse) biriken yazılar gönderilir.
  const draft = pendingDigest();
  if (draft && newsletterOn() && (!weekly || Date.now() >= nextDigestAt(draft.createdAt).getTime())) startDigest(draft.id);
}

/** Haftalık özeti hemen başlatır; bu arada yayından kalkan ya da duyurusu kapatılan yazılar çıkarılır. */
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

/** Haftalık özette bekleyen yazıyı özetten çıkarır (duyuru iptali). */
export function removeFromDigest(postId: number) {
  const draft = pendingDigest();
  if (!draft?.postIds.includes(postId)) return false;
  const rest = draft.postIds.filter((x) => x !== postId);
  if (rest.length) db.update(issues).set({ postIds: rest, updatedAt: new Date() }).where(eq(issues.id, draft.id)).run();
  else db.delete(issues).where(eq(issues.id, draft.id)).run();
  return true;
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
    if (!issue.subject.trim()) throw new NewsletterError(pt('Enter the subject of the newsletter.'));
    if (!issue.body.trim()) throw new NewsletterError(pt('The newsletter has no text.'));
  }
  db.update(issues).set({ sendAt: at, updatedAt: new Date() }).where(eq(issues.id, id)).run();
}

/** Beş dakikalık tur: duyurusu gelen yazılar kuyruğa girer, zamanı gelen bültenler başlar, kuyruk gönderilir. */
export async function newsletterTick() {
  try {
    queueDuePosts();
    sendScheduled();
  } catch (err) {
    console.error('[newsletter]', err);
  }
  await processQueue();
}
/** Eski adıyla: yayımlanmış yazıları duyurur ve kuyruğu işler. */
export const announceNewPosts = newsletterTick;

// --- Panelden yazılan bültenler ---

export class NewsletterError extends UserError {}

const cleanAudience = (v: unknown) => (typeof v === 'string' && v !== 'all' && allLanguages().some((l) => l.code === v) ? v : 'all');
const cleanLocale = (v: unknown) => (typeof v === 'string' && allLanguages().some((l) => l.code === v) ? v : defaultLocale());

/** Bülten taslağını kaydeder (yeni ya da var olan); gönderilmiş bülten değiştirilemez. */
export function saveLetter(id: number | null, input: { subject?: unknown; body?: unknown; locale?: unknown; audience?: unknown }) {
  const values = {
    subject: String(input.subject ?? '').trim().slice(0, 200),
    body: String(input.body ?? '').replace(/\r\n?/g, '\n').slice(0, 100_000),
    locale: cleanLocale(input.locale),
    audience: cleanAudience(input.audience),
    updatedAt: new Date(),
  };
  if (id === null) return db.insert(issues).values({ kind: 'letter', ...values }).returning({ id: issues.id }).get().id;
  const issue = getIssue(id);
  if (!issue || issue.kind !== 'letter') throw new NewsletterError(pt('Newsletter not found.'));
  if (issue.status !== 'draft') throw new NewsletterError(pt('A newsletter that was sent cannot be changed.'));
  db.update(issues).set(values).where(eq(issues.id, id)).run();
  return id;
}

export function deleteDraft(id: number) {
  const issue = getIssue(id);
  if (!issue || issue.status !== 'draft') throw new NewsletterError(pt('Only drafts can be deleted.'));
  if (issue.kind === 'digest') {
    // Özetteki yazılar duyurulmamış sayılır: tekrar kuyruğa girmezler, duyuruları iptal edilmiş olur.
    db.update(posts).set({ announce: false }).where(inArray(posts.id, issue.postIds)).run();
  }
  db.delete(issues).where(eq(issues.id, id)).run();
  return issue;
}

/** Bülteni ya da biriken haftalık özeti şimdi gönderir. Alıcı sayısını döndürür. */
export function sendIssueNow(id: number) {
  const issue = getIssue(id);
  if (!issue || issue.status !== 'draft') throw new NewsletterError(pt('This delivery has already started.'));
  if (!newsletterOn()) throw new NewsletterError(pt('The newsletter module is off or email sending is not set up.'));
  if (issue.kind === 'letter') {
    if (!issue.subject.trim()) throw new NewsletterError(pt('Enter the subject of the newsletter.'));
    if (!issue.body.trim()) throw new NewsletterError(pt('The newsletter has no text.'));
    if (!audienceCount(issue.audience)) throw new NewsletterError(pt('None of these recipients is a confirmed subscriber.'));
  }
  const n = issue.kind === 'digest' ? startDigest(id) : startIssue(id);
  void processQueue();
  return n;
}

/** Başarısız teslimleri yeniden kuyruğa alır. */
export function retryFailed(id: number) {
  const issue = getIssue(id);
  if (!issue) throw new NewsletterError(pt('Delivery not found.'));
  const n = db.update(deliveries).set({ status: 'pending', attempts: 0, error: null }).where(and(eq(deliveries.issueId, id), eq(deliveries.status, 'failed'))).returning().all().length;
  if (!n) return 0;
  db.update(issues).set({ status: 'sending', failedCount: Math.max(0, issue.failedCount - n), finishedAt: null, updatedAt: new Date() }).where(eq(issues.id, id)).run();
  void processQueue();
  return n;
}

/** Bir gönderimin önizlemesi (bağlantılar sayaçtan geçmez); `locale` abonenin dili. */
export function issuePreview(id: number, locale: Locale = defaultLocale()) {
  const issue = getIssue(id);
  if (!issue) return null;
  return builderFor(issue, plain)(issue.kind === 'letter' ? issue.locale : locale, manageUrl(locale, 'cik', 'ornek'));
}

/** Gönderimin bir örneğini yalnızca yöneticiye gönderir. */
export async function sendTestIssue(id: number) {
  if (!env.adminEmail) throw new NewsletterError(pt('ADMIN_EMAIL is not set.'));
  const mail = issuePreview(id);
  if (!mail) throw new NewsletterError(pt('There is nothing to send.'));
  await sendEmail({ to: env.adminEmail, subject: `${pt('[Test]')} ${mail.subject}`, text: mail.text, html: mail.html });
  return env.adminEmail;
}

/** Bir yazının bir dildeki kaydedilmiş hâliyle duyuru e-postası; düzenleyicide önizleme ve deneme gönderimi için. */
export function announcementFor(postId: number, locale: Locale) {
  const tr = db.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
  if (!tr) return null;
  const post = db.select().from(posts).where(eq(posts.id, postId)).get();
  const cover = post?.coverImageId ? db.select().from(images).where(eq(images.id, post.coverImageId)).get() ?? null : null;
  return buildPostMail(asMail(tr, cover), manageUrl(locale, 'cik', 'ornek'));
}

/** Duyuru e-postasını yalnızca yöneticinin adresine gönderir; abonelere bir şey gitmez. */
export async function sendTestAnnouncement(postId: number, locale: Locale) {
  if (!env.adminEmail) throw new Error(pt('ADMIN_EMAIL is not set.'));
  const mail = announcementFor(postId, locale);
  if (!mail) throw new Error(pt('There is no saved text in this language. Save the post first.'));
  await sendEmail({ to: env.adminEmail, subject: `${pt('[Test]')} ${mail.subject}`, text: mail.text, html: mail.html });
  return env.adminEmail;
}

// --- Panel ---

// --- Sitedeki bülten arşivi (E-bülten → "Gönderilen bültenleri sitede yayımla") ---

export const archiveOn = () => moduleOn('newsletter') && moduleState('newsletter').settings.archive === true;

/** Sitede okunabilen bültenler: gönderilmiş, panelden yazılmış (letter) ve bu dilde yazılmış olanlar. */
export function listArchive(locale: Locale) {
  if (!archiveOn()) return [];
  return db
    .select({ id: issues.id, subject: issues.subject, body: issues.body, locale: issues.locale, at: issues.finishedAt, started: issues.startedAt })
    .from(issues)
    .where(and(eq(issues.kind, 'letter'), eq(issues.status, 'sent'), eq(issues.locale, locale)))
    .orderBy(desc(issues.startedAt), desc(issues.id))
    .all()
    .map((r) => ({ id: r.id, subject: r.subject, body: r.body, locale: r.locale, sentAt: r.started ?? r.at ?? new Date(0) }));
}

export const archiveIssue = (id: number, locale: Locale) => listArchive(locale).find((x) => x.id === id) ?? null;

export const KIND_LABEL: Record<Issue['kind'], string> = { get post() { return pt('Post announcement'); }, get digest() { return pt('Weekly digest'); }, get letter() { return pt('Newsletter ##issue'); } };
export function issueTitle(issue: Issue) {
  if (issue.kind === 'letter') return issue.subject || pt('Unnamed newsletter');
  if (issue.kind === 'post') return issue.postIds[0] ? titleOfPost(issue.postIds[0]) : issue.subject;
  return issue.postIds.length ? issue.postIds.map(titleOfPost).join(' · ') : pt('Weekly digest');
}

const clicksOf = (ids: number[]) => {
  const out = new Map<number, number>();
  if (!ids.length) return out;
  for (const r of db.select({ issueId: links.issueId, n: sql<number>`sum(${links.clicks})` }).from(links).where(inArray(links.issueId, ids)).groupBy(links.issueId).all()) out.set(r.issueId, r.n ?? 0);
  return out;
};
export const totalClicks = () => db.select({ n: sql<number>`coalesce(sum(${links.clicks}), 0)` }).from(links).get()?.n ?? 0;

export interface LogRow { id: number | null; kind: Issue['kind']; title: string; status: Issue['status']; at: Date; recipients: number; sent: number; failed: number; clicks: number; postId: number | null }

/** Gönderim geçmişi (en yeni önce). Bu düzenden önce duyurulan yazılar da yazı bağlantısıyla yer alır. */
export function sendLog(limit = 30): LogRow[] {
  const rows = db.select().from(issues).where(ne(issues.status, 'draft')).orderBy(desc(issues.startedAt), desc(issues.id)).limit(limit).all();
  const clicks = clicksOf(rows.map((r) => r.id));
  const out: LogRow[] = rows.map((r) => ({ id: r.id, kind: r.kind, title: issueTitle(r), status: r.status, at: r.startedAt ?? r.createdAt, recipients: r.recipients, sent: r.sentCount, failed: r.failedCount, clicks: clicks.get(r.id) ?? 0, postId: r.kind === 'post' ? r.postIds[0] ?? null : null }));
  const covered = new Set(db.select({ ids: issues.postIds }).from(issues).all().flatMap((r) => r.ids));
  const legacy = db.select().from(posts).where(isNotNull(posts.notifiedAt)).orderBy(desc(posts.notifiedAt)).limit(limit).all().filter((p) => !covered.has(p.id));
  for (const p of legacy) out.push({ id: null, kind: 'post', title: titleOfPost(p.id), status: 'sent', at: p.notifiedAt!, recipients: p.notifiedCount ?? 0, sent: p.notifiedCount ?? 0, failed: 0, clicks: 0, postId: p.id });
  return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

/** Sırada bekleyenler: duyurusu gelecek yazılar, biriken haftalık özet ve bülten taslakları. */
export function queueOverview() {
  const weekly = newsletterMode() === 'weekly';
  const waiting = db
    .select()
    .from(posts)
    .where(and(eq(posts.status, 'published'), eq(posts.announce, true), isNull(posts.deletedAt), isNull(posts.notifiedAt), gt(posts.publishedAt, new Date(Date.now() - ANNOUNCE_WINDOW_MS))))
    .orderBy(posts.publishedAt)
    .all()
    .map((p) => {
      const ready = new Date(Math.max(p.publishedAt!.getTime(), p.updatedAt.getTime() + ANNOUNCE_GRACE_MS));
      return { id: p.id, title: titleOfPost(p.id), publishedAt: p.publishedAt!, sendsAt: weekly ? digestSlotFor(ready) : ready };
    });
  const digest = pendingDigest();
  const drafts = db.select().from(issues).where(and(eq(issues.kind, 'letter'), eq(issues.status, 'draft'))).orderBy(desc(issues.updatedAt)).all();
  return {
    waiting,
    digest: digest ? { id: digest.id, posts: digest.postIds.map((id) => ({ id, title: titleOfPost(id) })), sendsAt: weekly ? nextDigestAt(digest.createdAt) : new Date() } : null,
    drafts: drafts.map((d) => ({ id: d.id, title: d.subject || pt('Unnamed newsletter'), updatedAt: d.updatedAt, audience: d.audience })),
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
  };
}
