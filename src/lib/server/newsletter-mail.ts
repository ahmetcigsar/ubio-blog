// E-bültenin e-postaları: ortak çerçeve (logo, imza, koyu görünüm, alt bilgi), yazı duyurusu, özet ve elle yazılan bülten.
// Stiller satır içidir (istemcilerin çoğu <style> okumaz); sınıflar yalnızca koyu görünümün medya sorgusu içindir.
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { ImageVariant } from '../../db/schema';
import { dirOf, localSetting, path, t, type Locale } from '../i18n';
import { accentTones, MAINTENANCE_ACCENTS } from '../maintenance';
import { getSettings, siteIdentity } from './content';
import { env } from './env';
import { imageIdsIn, imagesById, imageUrl } from './images';
import { calloutKind, plainExcerpt } from './markdown';
import { liveLocale, localText, manageUrl, newsletterSettings, type Cadence } from './newsletter-config';
import { reviewStars } from './reviews';
import { publicUrl } from './storage';

const { postTranslations, posts, images } = schema;
export type ImageRow = typeof images.$inferSelect;
export type Mail = { subject: string; text: string; html: string };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const C = { bg: '#eceef3', ink: '#0c0f16', body: '#50566a', muted: '#666c7f', line: '#e3e6ee', soft: '#f5f6f9' };
const site = () => new URL(env.siteUrl).hostname;

/** Düğme ve bağlantıların rengi: modülde seçilen, yoksa sitenin vurgu rengi. Açık ton beyaz yazıyla da okunur. */
function accents() {
  const own = newsletterSettings().accent;
  const s = getSettings();
  const color = own || (s.accent === 'custom' ? s.accentColor : '');
  if (color) return accentTones({ accent: 'custom', customColor: color }, '#ffffff', '#16181f');
  const ready = MAINTENANCE_ACCENTS.find((a) => a.key === s.accent) ?? MAINTENANCE_ACCENTS[0]!;
  return { light: ready.light, dark: ready.dark };
}

const cell = (html: string, pad = '0 32px 24px', style = '', cls = '') => `<tr><td${cls ? ` class="${cls}"` : ''} style="padding:${pad};font-family:${FONT};${style}">${html}</td></tr>`;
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
export type Link = (url: string) => string;
export const plainLink: Link = (u) => u;

/** Alıcıya özel adresler. `prefs` ve `view` verilmezse o bağlantılar, `out` boşsa alt bilgi çizilmez (tarayıcıda görüntüleme). */
export interface Urls { out: string; prefs?: string; view?: string }
const urlsOf = (u: string | Urls): Urls => (typeof u === 'string' ? { out: u } : u);
export const subscriberUrls = (s: { locale: Locale; token: string }, issueId?: number): Urls => ({ out: manageUrl(s.locale, 'cik', s.token, issueId), prefs: manageUrl(s.locale, 'tercih', s.token) });
/** Önizleme ve deneme e-postalarındaki örnek adresler. */
export const sampleUrls = (locale: Locale): Urls => subscriberUrls({ locale, token: 'ornek' });

const darkCss = (accent: string) =>
  `@media (prefers-color-scheme:dark){.m-bg{background:#0b0c10!important}.m-card{background:#16181f!important}.m-ink,.m a.m-ink,.m h1,.m h2,.m h3,.m strong{color:#f1f3f8!important}.m-body,.m p,.m ul,.m ol,.m li{color:#b9bfce!important}.m-muted,.m blockquote{color:#989eb0!important}.m-line,.m hr{border-color:#2b2f3a!important}.m blockquote,.m-note{background:#20232c!important;border-color:#3a3f4d!important}.m pre,.m code,.m-soft{background:#20232c!important;color:#dfe3ec!important}.m-link,.m a{color:${accent}!important}}`;

/** Bütün e-postaların ortak çerçevesi: üstte logo, kart, içerik satırları ve alt bilgi (neden aldınız, tercihler, çıkış). */
function frame(o: { locale: Locale; title: string; preheader: string; rows: string; urls: Urls }) {
  const l = liveLocale(o.locale);
  const m = t(l).mail;
  const look = newsletterSettings();
  const small = `font-family:${FONT};font-size:12px;line-height:1.6;color:${C.muted};`;
  const a = (href: string, label: string) => `<a class="m-muted" href="${esc(href)}" style="color:${C.muted};text-decoration:underline;">${esc(label)}</a>`;
  const logo = look.showLogo
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;"><tr><td style="padding:0 8px 16px;font-family:${FONT};"><a href="${esc(env.siteUrl + path(l, 'home'))}" style="text-decoration:none;"><img src="${esc(`${env.siteUrl}/icon-192.png`)}" alt="" width="28" height="28" style="display:inline-block;vertical-align:middle;width:28px;height:28px;border:0;border-radius:7px;">&nbsp;&nbsp;<span class="m-ink" style="vertical-align:middle;font-size:15px;font-weight:700;color:${C.ink};">${esc(siteIdentity(l).name)}</span></a></td></tr></table>\n`
    : '';
  const manage = [o.urls.prefs && a(o.urls.prefs, m.preferences), a(o.urls.out, m.announceLeave)].filter(Boolean).join(' &nbsp;·&nbsp; ');
  return `<!doctype html>
<html lang="${l}" dir="${dirOf(l)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="${look.darkMail ? 'light dark' : 'light'}">
${look.darkMail ? `<meta name="supported-color-schemes" content="light dark">\n<style>${darkCss(accents().dark)}</style>\n` : ''}<title>${esc(o.title)}</title>
</head>
<body class="m-bg" style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;">${esc(o.preheader)}</div>
<table role="presentation" class="m-bg" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};">
<tr><td align="center" style="padding:32px 16px;">
${logo}<table role="presentation" class="m-card" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;">
<tr><td style="height:8px;font-size:0;line-height:0;">&nbsp;</td></tr>
${o.rows}
</table>
${o.urls.out ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td class="m-muted" style="padding:20px 32px 0;${small}">${esc(m.announceWhy({ site: site() }))}<br>${manage}${o.urls.view ? `<br>${a(o.urls.view, m.viewOnline)}` : ''}</td></tr>
</table>
` : ''}</td></tr>
</table>
</body>
</html>`;
}
const textFooter = (locale: Locale, urls: Urls) => {
  const m = t(liveLocale(locale)).mail;
  return `\n\n—\n${m.announceWhy({ site: site() })}\n${urls.view ? `${m.viewOnline}: ${urls.view}\n` : ''}${urls.prefs ? `${m.preferences}: ${urls.prefs}\n` : ''}${m.announceTextLeave}: ${urls.out}`;
};

const leadRow = (text: string) => cell(esc(text), '24px 32px 8px', `font-size:13px;line-height:1.5;color:${C.muted};`, 'm-muted');
const noteRow = (note: string) =>
  cell(`<div class="m-note m-ink" style="padding:14px 16px;border:1px solid ${C.line};border-radius:12px;background:${C.soft};font-size:15px;line-height:1.6;color:${C.ink};">${esc(note).replace(/\n/g, '<br>')}</div>`, '8px 32px 20px');
const imageRow = (img: { src: string; alt: string }, href: string) =>
  cell(`<a href="${esc(href)}"><img src="${esc(img.src)}" alt="${esc(img.alt)}" width="496" style="display:block;width:100%;max-width:496px;height:auto;border:0;border-radius:12px;"></a>`, '8px 32px 20px');
const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:${accents().light};color:#ffffff !important;font-size:15px;font-weight:600;text-decoration:none;">${esc(label)}</a>`;
const titleLink = (href: string, title: string) => `<a class="m-ink" href="${esc(href)}" style="color:${C.ink};text-decoration:none;">${esc(title)}</a>`;

export interface MailPost { locale: Locale; title: string; slug: string; excerpt: string | null; body: string; newsletterNote?: string | null; cover?: ImageRow | null }
const postUrl = (p: Pick<MailPost, 'locale' | 'slug'>) => env.siteUrl + path(p.locale, 'posts', p.slug);
const excerptOf = (p: Pick<MailPost, 'excerpt' | 'body'>, n = 280) => p.excerpt || plainExcerpt(p.body, n);

/** Tek yazının duyurusu: isteğe bağlı kişisel not, kapak görseli, başlık, özet ve "Yazıyı oku". */
export function buildPostMail(p: MailPost, to: string | Urls, link: Link = plainLink): Mail {
  const urls = urlsOf(to);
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
    cell(titleLink(url, p.title), '0 32px 12px', `font-size:26px;line-height:1.25;font-weight:700;color:${C.ink};`),
    cell(esc(excerpt), '0 32px 24px', `font-size:16px;line-height:1.65;color:${C.body};`, 'm-body'),
    cell(button(url, m.announceRead), '0 32px 32px'),
  ].join('\n');
  const text = `${lead}:\n\n${note ? `${note}\n\n` : ''}${p.title}\n\n${excerpt}\n\n${m.announceTextRead}: ${url}${textFooter(l, urls)}`;
  return { subject: p.title, text, html: frame({ locale: l, title: p.title, preheader: note || excerpt, rows, urls }) };
}

/** Haftalık ya da aylık özet: o dönemde yayımlanan yazılar tek e-postada; `note` en üstteki kişisel not. */
export function buildDigestMail(locale: Locale, items: MailPost[], to: string | Urls, link: Link = plainLink, opts: { cadence?: Cadence; note?: string } = {}): Mail {
  const urls = urlsOf(to);
  const l = liveLocale(locale);
  const m = t(l).mail;
  const name = siteIdentity(l).name;
  const monthly = opts.cadence === 'monthly';
  const note = opts.note?.trim() ?? '';
  const subject = (monthly ? m.digestMonthSubject : m.digestSubject)({ name });
  const lead = (monthly ? m.digestMonthLead : m.digestLead)({ name });
  const accent = accents().light;
  const blocks = items.map((p, i) => {
    const url = link(postUrl(p));
    const img = emailImage(p.cover);
    return [
      i > 0 ? cell(`<div class="m-line" style="border-top:1px solid ${C.line};font-size:0;line-height:0;">&nbsp;</div>`, '0 32px 20px') : '',
      img ? imageRow(img, url) : '',
      cell(titleLink(url, p.title), '0 32px 8px', `font-size:20px;line-height:1.3;font-weight:700;color:${C.ink};`),
      cell(esc(excerptOf(p, 220)), '0 32px 10px', `font-size:15px;line-height:1.6;color:${C.body};`, 'm-body'),
      cell(`<a class="m-link" href="${esc(url)}" style="color:${accent};font-weight:600;text-decoration:none;">${esc(m.digestRead)} →</a>`, '0 32px 24px', 'font-size:15px;'),
    ].join('\n');
  });
  const rows = [leadRow(lead), note ? cell(`<div class="m">${letterHtml(note, link, l)}</div>`, '4px 32px 8px') : cell('', '0 0 4px'), ...blocks, cell('', '0 0 8px')].join('\n');
  const text = `${lead}:\n\n${note ? `${letterText(note)}\n\n` : ''}${items.map((p) => `${p.title}\n${excerptOf(p, 220)}\n${link(postUrl(p))}`).join('\n\n')}${textFooter(l, urls)}`;
  return { subject, text, html: frame({ locale: l, title: subject, preheader: note ? plainExcerpt(note, 140) : items.map((p) => p.title).join(' · '), rows, urls }) };
}

const letterStyle = (accent: string): Record<string, string> => ({
  p: `margin:0 0 16px;font-size:16px;line-height:1.65;color:${C.body};`,
  h1: `margin:8px 0 12px;font-size:24px;line-height:1.3;font-weight:700;color:${C.ink};`,
  h2: `margin:24px 0 10px;font-size:20px;line-height:1.3;font-weight:700;color:${C.ink};`,
  h3: `margin:20px 0 8px;font-size:17px;line-height:1.35;font-weight:700;color:${C.ink};`,
  ul: `margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.65;color:${C.body};`,
  ol: `margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.65;color:${C.body};`,
  li: 'margin:0 0 6px;',
  // Alt boşluk içteki son paragrafın kendi boşluğudur.
  blockquote: `margin:0 0 16px;padding:14px 16px 0;border:1px solid ${C.line};border-radius:12px;background:${C.soft};color:${C.muted};`,
  pre: `margin:0 0 16px;padding:12px 14px;background:${C.soft};border-radius:8px;font-size:13px;line-height:1.5;white-space:pre-wrap;`,
  code: `font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.9em;background:${C.soft};border-radius:4px;padding:1px 4px;`,
  hr: `border:0;border-top:1px solid ${C.line};margin:24px 0;`,
  a: `color:${accent};text-decoration:underline;`,
  img: 'display:block;max-width:100%;height:auto;border:0;border-radius:10px;margin:0 0 16px;',
  strong: `font-weight:700;color:${C.ink};`,
  table: 'width:100%;margin:0 0 16px;border-collapse:collapse;font-size:15px;line-height:1.5;',
  th: `text-align:start;padding:8px 10px;border:1px solid ${C.line};background:${C.soft};color:${C.ink};font-weight:700;`,
  td: `padding:8px 10px;border:1px solid ${C.line};color:${C.body};vertical-align:top;`,
  // Eğik yazı kullanılmaz: vurgu kalın gösterilir.
  em: 'font-style:normal;font-weight:600;',
});

/** Sitedeki bir görselin adresi, görselin şimdiki dosyasına çevrilir: Medya'dan değiştirilen görsel metinde eski
 *  adresiyle durur ama e-postaya yenisi girer. Sitede olmayan adres olduğu gibi kalır. */
function currentImage(src: string) {
  const [id] = imageIdsIn(src);
  const row = id ? imagesById([id])[0] : undefined;
  return row ? imageUrl(row, 1600) : src;
}

// --- Hazır bloklar ---
// Kendi satırındaki iki yazım blok olur: yayındaki bir yazının tam adresi karta (inceleme ise puanıyla),
// [[Yazı]](https://…) düğmeye dönüşür. İkisi de sitedeki yazı gövdesinde ve bülten arşivinde aynı yazımla çalışır.

const BUTTON_LINE = /^[ \t]*\[\[([^\]\n]{1,80})\]\]\((\S+?)\)[ \t]*$/gm;
/** Not kutusunun ya da açılır bölümün ilk satırı ve görev listesinin maddesi (bkz. markdown.ts). */
const CALLOUT_LINE = /^[ \t]*>[ \t]*\[!([^\]\s]{2,12})\][ \t]*(.*)$/gm;
const TASK_LINE = /^([ \t]*[-*+][ \t]+)\[([ xX])\][ \t]+/gm;
const URL_LINE = /^[ \t]*(https?:\/\/\S+)[ \t]*$/gm;

/** Yayındaki yazının adresi → yazı; başka bir adres ya da yayında olmayan yazı için null. */
function postAt(url: string): MailPost & { postId: number } | null {
  let p: string;
  try {
    const u = new URL(url);
    if (u.origin !== new URL(env.siteUrl).origin) return null;
    p = u.pathname.replace(/(.)\/+$/, '$1');
  } catch {
    return null;
  }
  let slug = p.split('/').pop() ?? '';
  try {
    slug = decodeURIComponent(slug);
  } catch {
    return null;
  }
  const hit = db.select({ post: posts, tr: postTranslations }).from(postTranslations).innerJoin(posts, eq(posts.id, postTranslations.postId)).where(eq(postTranslations.slug, slug)).all()
    .find((r) => path(r.tr.locale, 'posts', r.tr.slug) === p && r.post.status === 'published' && !r.post.deletedAt && r.post.publishedAt && r.post.publishedAt.getTime() <= Date.now());
  if (!hit) return null;
  const cover = hit.post.coverImageId ? imagesById([hit.post.coverImageId])[0] ?? null : null;
  return { ...hit.tr, cover, postId: hit.post.id };
}

function postCard(p: MailPost & { postId: number }, link: Link, locale: Locale) {
  const url = link(postUrl(p));
  const img = emailImage(p.cover);
  const stars = reviewStars(p.locale, p.postId);
  const accent = accents().light;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="m-soft" style="margin:0 0 20px;background:${C.soft};border-radius:12px;"><tr><td style="padding:16px;font-family:${FONT};">` +
    (img ? `<a href="${esc(url)}"><img src="${esc(img.src)}" alt="${esc(img.alt)}" width="464" style="display:block;width:100%;height:auto;border:0;border-radius:8px;margin:0 0 12px;"></a>` : '') +
    `<a class="m-ink" href="${esc(url)}" style="font-size:18px;line-height:1.35;font-weight:700;color:${C.ink};text-decoration:none;">${esc(p.title)}</a>` +
    (stars ? `<div style="margin:6px 0 0;font-size:14px;font-weight:700;color:${accent};" class="m-link">★ ${esc(stars.text)}${esc(stars.suffix)}</div>` : '') +
    `<div class="m-body" style="margin:6px 0 10px;font-size:15px;line-height:1.6;color:${C.body};">${esc(excerptOf(p, 180))}</div>` +
    `<a class="m-link" href="${esc(url)}" style="color:${accent};font-size:15px;font-weight:600;text-decoration:none;">${esc(t(liveLocale(locale)).mail.digestRead)} →</a></td></tr></table>`
  );
}

/** Kod bloklarının dışındaki satırlarda blok yazımlarını değiştirir. */
const outsideCode = (md: string, fn: (part: string) => string) => md.split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$)/m).map((part, i) => (i % 2 ? part : fn(part))).join('');

/** Bültenin Markdown metni e-posta HTML'ine: stiller satır içi, yalnızca güvenli etiketler; bağlantılar sayaçtan geçer. */
export function letterHtml(md: string, link: Link = plainLink, locale: Locale = liveLocale('')) {
  const styles = letterStyle(accents().light);
  // Bloklar temizleyiciden düz bir işaret olarak geçer, HTML'leri sonra yerine konur: izinli etiketler genişlemez.
  const blocks: string[] = [];
  const hold = (html: string) => `\n\nUBIOBLOK${blocks.push(html) - 1}SON\n\n`;
  const source = outsideCode(md.replace(/UBIOBLOK/g, 'UBIO BLOK'), (part) =>
    part
      .replace(BUTTON_LINE, (all, label: string, url: string) => (/^(https?:\/\/|\/|mailto:)/i.test(url) ? hold(`<p style="margin:0 0 20px;">${button(url.startsWith('mailto:') ? url : link(absolute(url)), label)}</p>`) : all))
      .replace(CALLOUT_LINE, (all, mark: string, title: string) => {
        // Kutular e-postada alıntı görünümündedir: türü ya da başlığı kalın ilk satırdır, açılır bölüm açık durur.
        const kind = calloutKind(mark);
        if (!kind) return all;
        const name = t(liveLocale(locale)).callouts[kind];
        const own = title.trim().replace(/\*\*/g, '');
        return `> **${kind === 'details' ? own || name : own ? `${name}: ${own}` : name}**\n>`;
      })
      .replace(TASK_LINE, (_all, mark: string, x: string) => `${mark}${x === ' ' ? '☐' : '☑'} `)
      .replace(/(!\[[^\]\n]*\]\([^)\s]+)#w=(?:33|50|75)(?=[\s)])/g, '$1')
      .replace(URL_LINE, (all, url: string) => {
        const p = postAt(url);
        return p ? hold(postCard(p, link, locale)) : all;
      }),
  );
  const raw = marked.parse(source, { async: false, gfm: true }) as string;
  const style = (tagName: string) => (_tag: string, attribs: sanitizeHtml.Attributes) => ({ tagName, attribs: { ...attribs, style: `${styles[tagName] ?? ''}${/^(left|center|right)$/.test(attribs.align ?? '') ? `text-align:${attribs.align};` : ''}` } });
  const html = sanitizeHtml(raw, {
    allowedTags: ['p', 'br', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'a', 'img', 'strong', 'b', 'em', 'i', 'del', 's', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    allowedAttributes: { '*': ['style'], th: ['align', 'style'], td: ['align', 'style'], a: ['href', 'style'], img: ['src', 'alt', 'style'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      ...Object.fromEntries(Object.keys(styles).filter((k) => k !== 'a' && k !== 'img').map((k) => [k, style(k)])),
      h4: style('h3'),
      b: style('strong'),
      i: style('em'),
      a: (_tag, attribs) => ({ tagName: 'a', attribs: { href: attribs.href?.startsWith('mailto:') ? attribs.href : link(absolute(attribs.href ?? '')), style: styles.a! } }),
      img: (_tag, attribs) => ({ tagName: 'img', attribs: { src: absolute(currentImage(attribs.src ?? '')), alt: attribs.alt ?? '', style: styles.img! } }),
    },
  });
  // Kutulu maddede ayrıca madde işareti çizilmez.
  const tasks = html.replace(/<li style="([^"]*)">(?=(?:<p[^>]*>)?[☐☑] )/g, '<li style="$1list-style:none;">');
  return tasks.replace(/<p style="[^"]*">\s*UBIOBLOK(\d+)SON\s*<\/p>/g, (_m, i: string) => blocks[Number(i)] ?? '').replace(/UBIOBLOK(\d+)SON/g, (_m, i: string) => blocks[Number(i)] ?? '');
}

/** Düz metin sürümü: düğmeler "Yazı: adres" olur. */
const letterText = (md: string) => outsideCode(md, (part) => part.replace(BUTTON_LINE, (_m, label: string, url: string) => `${label}: ${absolute(url)}`)).trim();
export interface LetterContent { subject: string; preheader?: string; body: string; locale: Locale }
/** Panelden yazılan bülten; sonuna imza eklenir. */
export function buildLetterMail(letter: LetterContent, to: string | Urls, link: Link = plainLink): Mail {
  const urls = urlsOf(to);
  const signature = localText('signature', letter.locale);
  const rows = [
    cell(`<div class="m">${letterHtml(letter.body, link, letter.locale)}</div>`, '24px 32px 12px'),
    signature ? cell(`<div class="m m-line" style="border-top:1px solid ${C.line};padding-top:16px;">${letterHtml(signature, link, letter.locale)}</div>`, '0 32px 12px') : '',
  ].join('\n');
  const text = `${letterText(letter.body)}${signature ? `\n\n${letterText(signature)}` : ''}${textFooter(letter.locale, urls)}`;
  return { subject: letter.subject, text, html: frame({ locale: letter.locale, title: letter.subject, preheader: letter.preheader?.trim() || plainExcerpt(letter.body, 140), rows, urls }) };
}

/** Hoş geldin e-postası (Modüller → E-bülten): metni dile göre panelden yazılır, boşsa hazır metin gider. */
export function welcomeMail(locale: Locale, token: string): Mail {
  const l = liveLocale(locale);
  const m = t(l).mail;
  const s = getSettings();
  return buildLetterMail({ subject: localSetting(s, 'welcomeSubject', l) || m.welcomeSubject, body: localSetting(s, 'welcomeText', l) || m.welcomeText, locale: l }, subscriberUrls({ locale: l, token }));
}

/** Bülten e-postalarında gönderen adı ve yanıt adresi (Modüller → E-bülten). */
export function senderOptions(): { fromName?: string; replyTo?: string } {
  const s = newsletterSettings();
  const reply = s.replyTo.trim();
  return { ...(s.senderName.trim() ? { fromName: s.senderName.trim() } : {}), ...(/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(reply) ? { replyTo: reply } : {}) };
}
