import { addressFiles, downloadTitle, resolveAddress } from './downloads';
import { resolveRedirect } from './redirects';
import { formatBytes } from '../downloads';
import { createHash } from 'node:crypto';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { defaultLocale, intlTag, locales, path, t, type Locale } from '../i18n';
import { createCssVariablesTheme, createHighlighterCoreSync, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import langAstro from 'shiki/langs/astro.mjs';
import langBash from 'shiki/langs/bash.mjs';
import langCss from 'shiki/langs/css.mjs';
import langDiff from 'shiki/langs/diff.mjs';
import langGo from 'shiki/langs/go.mjs';
import langHtml from 'shiki/langs/html.mjs';
import langJs from 'shiki/langs/javascript.mjs';
import langJson from 'shiki/langs/json.mjs';
import langJsx from 'shiki/langs/jsx.mjs';
import langMd from 'shiki/langs/markdown.mjs';
import langPhp from 'shiki/langs/php.mjs';
import langPython from 'shiki/langs/python.mjs';
import langRust from 'shiki/langs/rust.mjs';
import langSql from 'shiki/langs/sql.mjs';
import langSwift from 'shiki/langs/swift.mjs';
import langTsx from 'shiki/langs/tsx.mjs';
import langTs from 'shiki/langs/typescript.mjs';
import langYaml from 'shiki/langs/yaml.mjs';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { altOf, imageIdsIn, imageSources, imagesById, imageUrl, posterUrl } from './images';
import { publicUrl } from './storage';
import { slugify } from '../format';
import { onSeoChange, seoConfig } from './seo-config';
import { env } from './env';

marked.setOptions({ gfm: true, breaks: false });
const { posts, postTranslations } = schema;

export type TocEntry = { id: string; text: string; level: 2 | 3 };

// --- Kod renklendirme ---
// Renkler CSS değişkenlerinden gelir (bkz. global.css .prose pre); italik kullanılmaz.
const codeTheme = createCssVariablesTheme({ name: 'site', variablePrefix: '--sh-', fontStyle: false });
let highlighter: HighlighterCore | undefined;
const shiki = () =>
  (highlighter ??= createHighlighterCoreSync({
    themes: [codeTheme],
    langs: [langAstro, langBash, langCss, langDiff, langGo, langHtml, langJs, langJson, langJsx, langMd, langPhp, langPython, langRust, langSql, langSwift, langTsx, langTs, langYaml],
    engine: createJavaScriptRegexEngine(),
  }));
const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Dili belirtilmiş kod bloklarını (```ts) renklendirir; tanınmayan dil olduğu gibi kalır. */
function highlightCode(html: string) {
  return html.replace(/<pre><code class="language-([\w+#-]+)">([\s\S]*?)<\/code><\/pre>/g, (all, lang: string, code: string) => {
    try {
      const h = shiki();
      if (!h.getLoadedLanguages().includes(lang)) return all;
      return h.codeToHtml(decode(code).replace(/\n$/, ''), { lang, theme: 'site' });
    } catch {
      return all;
    }
  });
}

/** Ara başlıklara (h2, h3) adres verir ve içindekiler listesini çıkarır. */
function anchorHeadings(html: string) {
  const used = new Set<string>();
  const toc: TocEntry[] = [];
  const out = html.replace(/<(h2|h3)>([\s\S]*?)<\/\1>/g, (_all, tag: 'h2' | 'h3', inner: string) => {
    const text = decode(inner.replace(/<[^>]+>/g, '')).trim();
    const base = slugify(text) || 'bolum';
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    used.add(id);
    toc.push({ id, text, level: tag === 'h2' ? 2 : 3 });
    return `<${tag} id="${id}">${inner}<a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a></${tag}>`;
  });
  return { html: out, toc };
}

/** Yazı ve sayfa gövdeleri (yalnızca yönetici yazar) için Markdown → HTML.
 *  `plain`: RSS gibi stil taşımayan yerler için başlık bağlantıları ve kod renkleri olmadan. */
export function renderMarkdown(src: string, opts: { plain?: boolean; locale?: Locale } = {}) {
  return memo(`md:${opts.plain ? 1 : 0}:${opts.locale ?? ''}:${src}`, () => {
    const html = sanitize(src, opts.locale);
    return opts.plain ? html : highlightCode(anchorHeadings(html).html);
  });
}

/** Yazı sayfası için: HTML ve içindekiler. */
export function renderPost(src: string, locale?: Locale) {
  return memo(`post:${locale ?? ''}:${src}`, () => {
    const { html, toc } = anchorHeadings(sanitize(src, locale));
    return { html: highlightCode(html), toc };
  });
}

// Markdown, temizleme ve kod renklendirme her istekte yeniden yapılmasın diye sonuç bellekte tutulur.
// Anahtar metnin özeti olduğundan yazı değişince eski sonuç kendiliğinden kullanılmaz olur.
const rendered = new Map<string, unknown>();
// Bağlantı ayarları değişince önbellekteki HTML eski kurallarla kalmasın.
onSeoChange(() => rendered.clear());
const RENDER_CACHE = 300;
function memo<T>(raw: string, make: () => T): T {
  const key = createHash('sha1').update(raw).digest('base64');
  const hit = rendered.get(key);
  if (hit !== undefined) {
    rendered.delete(key);
    rendered.set(key, hit);
    return hit as T;
  }
  const out = make();
  rendered.set(key, out);
  if (rendered.size > RENDER_CACHE) rendered.delete(rendered.keys().next().value!);
  return out;
}

/** Sitenin kendi alan adına giden mutlak bağlantı dış bağlantı sayılmaz. */
const isOwnUrl = (href: string) => {
  try {
    return new URL(href).host === new URL(env.siteUrl).host;
  } catch {
    return false;
  }
};

const CLEAN: sanitizeHtml.IOptions = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'figure', 'figcaption', 'h1', 'h2', 'del', 'details', 'summary']),
  allowedAttributes: {
    a: ['href', 'title', 'rel', 'target'],
    img: ['src', 'alt', 'title', 'loading', 'decoding', 'width', 'height'],
    code: ['class'],
    th: ['align'],
    td: ['align'],
    details: ['open'],
  },
  transformTags: {
    // Sayfanın tek h1'i yazı başlığıdır; gövdedeki h1 bir alt düzeye iner.
    h1: 'h2',
    img: (tagName, attribs) => ({ tagName, attribs: { ...attribs, loading: 'lazy', decoding: 'async' } }),
    // Dış bağlantılar: yeni sekmede açılma ve nofollow SEO ayarlarındandır (SEO → Bağlantılar).
    a: (tagName, attribs) => {
      if (!/^https?:\/\//.test(attribs.href ?? '') || isOwnUrl(attribs.href!)) return { tagName, attribs };
      const { links } = seoConfig();
      const rel = [links.externalNewTab && 'noopener', links.externalNofollow && 'nofollow'].filter(Boolean).join(' ');
      return { tagName, attribs: { ...attribs, ...(rel ? { rel } : {}), ...(links.externalNewTab ? { target: '_blank' } : {}) } };
    },
  },
};

function sanitize(src: string, locale: Locale = defaultLocale()) {
  const fn = extractFootnotes(src);
  // Temizlikten sonraki dönüşümler (altyazı, not kutusu, gömme) yalnızca kendi ürettikleri, kaçırılmış HTML'i ekler.
  const clean = sanitizeHtml(markTasks(marked.parse(fn.src, { async: false })), CLEAN);
  const html = embeds(buttons(callouts(tasks(figures(galleries(responsiveImages(imageWidths(clean), locale))), locale), locale)), locale);
  return fn.notes.length ? applyFootnotes(html, fn.notes, locale) : html;
}

/** Bağlantı kartları başka kayıtların başlığını ve kapağını, görseller kütüphanedeki alt metni gösterir: kayıtlar ya da
 *  alt metinler değişince önbellek boşaltılır. */
export const clearRenderCache = () => rendered.clear();

// --- Görsel altyazısı ---
// ![alt](adres "Altyazı") yazımındaki başlık, tek başına duran görselde (ya da videoda) altyazı olur: <figure> + <figcaption>.
function figures(html: string) {
  return html.replace(/<p>\s*((?:<picture>[\s\S]*?<\/picture>)|(?:<img\b[^>]*>)|(?:<video\b[^>]*><\/video>))\s*<\/p>/g, (all, img: string) => {
    const title = img.match(/<(?:img|video)\b[^>]*\stitle="([^"]*)"/)?.[1];
    const width = img.match(WIDTH_ATTR)?.[1];
    if (!title && !width) return all;
    return `<figure${width ? ` class="img-w img-w-${width}"` : ''}>${img.replace(/\stitle="[^"]*"/, '')}${title ? `<figcaption>${title}</figcaption>` : ''}</figure>`;
  }).replace(new RegExp(WIDTH_ATTR, 'g'), '');
}

// --- Görsel genişliği ---
// Adresin sonundaki "#w=50" görselin sütunun yarısı kadar yer tutacağını söyler. Yalnızca tek başına duran görselde
// anlamı vardır; galeride ve metnin içindeki görselde atılır.
const WIDTH_ATTR = /\sdata-w="(33|50|75)"/;
const imageWidths = (html: string) => html.replace(/(<img\b[^>]*\ssrc="[^"#]*)#w=(33|50|75)"/g, '$1" data-w="$2"');

// --- Görev listesi ---
// "- [x] yapıldı": onay kutusu bir form öğesi değil, adı ekran okuyucuya okunan bir işarettir. RSS'te ve e-postada da görünür.
const markTasks = (html: string) => html.replace(/<li>(<p>)?<input ([^>]*)type="checkbox">\s*/g, (_all, p: string | undefined, attrs: string) => `<li>${p ?? ''}⟦task:${attrs.includes('checked') ? 1 : 0}⟧`);
function tasks(html: string, locale: Locale) {
  if (!html.includes('⟦task:')) return html;
  const names = t(locale).callouts;
  return html.replace(/<li>(<p>)?⟦task:([01])⟧/g, (_all, p: string | undefined, d: string) => `<li class="task${d === '1' ? ' task-done' : ''}">${p ?? ''}<span class="task-box" role="img" aria-label="${attr(d === '1' ? names.done : names.todo)}">${d === '1' ? '☑' : '☐'}</span> `);
}

// --- Düğme ---
// Kendi satırında duran [[Yazı]](adres) düğme olur (bültende de aynı yazım).
const LONE_BUTTON = /<p>((?:\s*<a href="[^"]*"[^>]*>\[(?:(?!<\/a>)[^\]])+\]<\/a>\s*)+)<\/p>/g;
const buttons = (html: string) => html.replace(LONE_BUTTON, (_all, inner: string) => `<p class="button-row">${inner.replace(/<a (href="[^"]*"[^>]*)>\[([\s\S]*?)\]<\/a>/g, '<a class="post-button" $1>$2</a>')}</p>`);

// --- Galeri ---
// Aynı paragrafta art arda duran iki ya da daha çok görsel (aralarında yalnızca satır sonu) ızgara olur; görsele
// tıklayınca yazıdaki diğer görseller gibi büyür. Tek görsel ve metinle karışık görsel olduğu gibi kalır.
const ONE_IMAGE = '(?:<picture>(?:(?!</picture>)[\\s\\S])*</picture>|<img\\b[^>]*>)';
const GALLERY = new RegExp(`<p>\\s*(${ONE_IMAGE}(?:\\s*(?:<br\\s*/?>)?\\s*${ONE_IMAGE})+)\\s*</p>`, 'g');
function galleries(html: string) {
  return html.replace(GALLERY, (_all, inner: string) => {
    const items = inner.match(new RegExp(ONE_IMAGE, 'g')) ?? [];
    return `<div class="gallery" data-n="${Math.min(items.length, 9)}">${items.map((i) => i.replace(/\stitle="[^"]*"/, '')).join('')}</div>`;
  });
}

// --- Not kutuları ---
// GitHub'ın yazımı: "> [!NOT]" ile başlayan alıntı renkli bir kutu olur. Türkçe ve İngilizce işaretler tanınır.
const CALLOUT: Record<string, 'note' | 'tip' | 'warning' | 'details'> = {
  NOT: 'note', NOTE: 'note', BİLGİ: 'note', BILGI: 'note', INFO: 'note', IMPORTANT: 'note', ÖNEMLİ: 'note', ONEMLI: 'note',
  İPUCU: 'tip', IPUCU: 'tip', TIP: 'tip',
  UYARI: 'warning', WARNING: 'warning', DİKKAT: 'warning', DIKKAT: 'warning', CAUTION: 'warning',
  // Açılır bölüm: işaretin yanındaki metin başlığıdır, tıklayınca altındakiler açılır.
  DETAILS: 'details', DETAY: 'details', AYRINTI: 'details',
};
/** "[!NOT]" gibi bir işaretin türü; tanınmıyorsa undefined. */
export const calloutKind = (mark: string) => CALLOUT[mark.toLocaleUpperCase('tr')] ?? CALLOUT[mark.toUpperCase()];
const CALLOUT_OPEN = /<blockquote>\s*<p>\[!([^\]\s]{2,12})\]\s*/g;

function callouts(html: string, locale: Locale) {
  if (!html.includes('[!')) return html;
  const names = t(locale).callouts;
  let out = '';
  let last = 0;
  for (const m of html.matchAll(CALLOUT_OPEN)) {
    const kind = calloutKind(m[1]!);
    if (!kind || m.index! < last) continue;
    // Eşleşen kapanış etiketi: iç içe alıntılar sayılarak bulunur.
    let depth = 1;
    let i = m.index! + m[0].length;
    const re = /<\/?blockquote>/g;
    re.lastIndex = i;
    let close = -1;
    for (let t2 = re.exec(html); t2; t2 = re.exec(html)) {
      depth += t2[0][1] === '/' ? -1 : 1;
      if (!depth) {
        close = t2.index;
        break;
      }
    }
    if (close < 0) continue;
    i = m.index! + m[0].length;
    if (kind === 'details') {
      // Başlık ilk satırdır: işaretin satırı ya da ilk paragrafın sonuna kadar.
      const body = html.slice(i, close);
      // İşaretin satırında başka bir şey yoksa bölümün adı yoktur.
      const end = m[0].includes('\n', m[0].indexOf(']')) ? 0 : Math.min(...[body.indexOf('\n'), body.indexOf('</p>'), body.indexOf('<br')].filter((n) => n >= 0), body.length);
      const title = body.slice(0, end).trim();
      const balanced = (title.match(/<[a-z]/g) ?? []).length === (title.match(/<\/[a-z]/g) ?? []).length;
      const rest = `<p>${body.slice(end).replace(/^<br\s*\/?>/, '').trimStart()}`.replace(/^<p>\s*<\/p>\s*/, '');
      out += html.slice(last, m.index) + `<details class="fold"><summary>${(balanced ? title : title.replace(/<[^>]+>/g, '')) || attr(names.details)}</summary><div class="fold-body">${callouts(rest, locale)}</div></details>`;
      last = close + '</blockquote>'.length;
      continue;
    }
    const inner = `<p>${html.slice(i, close)}`.replace(/^<p>\s*<\/p>\s*/, '');
    out += html.slice(last, m.index) + `<aside class="callout callout-${kind}"><p class="callout-title">${attr(names[kind])}</p>${inner}</aside>`;
    last = close + '</blockquote>'.length;
  }
  return out + html.slice(last);
}

// --- Gömmeler ---
// Kendi satırında duran bir adres (GFM onu bağlantıya çevirir) karta dönüşür: YouTube, Vimeo ve Spotify için
// tıklayınca yüklenen oynatıcı (ziyaretçi oynatana kadar üçüncü taraf yüklenmez), sitedeki kayıt ve yazılar için kart.
const LONE_LINK = /<p><a href="([^"]+)"[^>]*>([^<]+)<\/a><\/p>/g;

type Embed = { service: string; src: string; thumb?: string; kind: 'video' | 'audio'; height?: number };
export function embedOf(url: string): Embed | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const yt = host === 'youtu.be' ? u.pathname.slice(1) : host === 'youtube.com' ? (u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1]) : null;
  if (yt && /^[\w-]{11}$/.test(yt)) {
    const start = Number.parseInt(u.searchParams.get('t') ?? u.searchParams.get('start') ?? '', 10);
    return { service: 'YouTube', kind: 'video', src: `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1${start > 0 ? `&start=${start}` : ''}`, thumb: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` };
  }
  const vimeo = host === 'vimeo.com' ? u.pathname.match(/^\/(\d{5,12})(?:\/([\da-f]+))?/) : null;
  if (vimeo) return { service: 'Vimeo', kind: 'video', src: `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1${vimeo[2] ? `&h=${vimeo[2]}` : ''}` };
  const sp = host === 'open.spotify.com' ? u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{10,40})/) : null;
  if (sp) return { service: 'Spotify', kind: 'audio', src: `https://open.spotify.com/embed/${sp[1]}/${sp[2]}?autoplay=1`, height: sp[1] === 'track' || sp[1] === 'episode' ? 152 : 352 };
  return null;
}

function embeds(html: string, locale: Locale) {
  if (!html.includes('<p><a ')) return html;
  const e = t(locale).embed;
  return html.replace(LONE_LINK, (all, href: string, text: string) => {
    const url = decode(href);
    if (decode(text).trim() !== url) return all;
    const card = ownCard(url, locale);
    if (card) return card;
    const em = embedOf(url);
    if (!em) return all;
    const label = em.kind === 'audio' ? e.listen : e.play;
    return (
      `<figure class="embed embed-${em.kind}" data-embed="${attr(em.src)}" data-title="${attr(em.service)}"${em.height ? ` style="--embed-h:${em.height}px"` : ''}>` +
      `<a class="embed-play" href="${attr(url)}" target="_blank" rel="noopener">` +
      (em.thumb ? `<img src="${attr(em.thumb)}" alt="" loading="lazy" decoding="async">` : '') +
      `<span class="embed-button"><span aria-hidden="true">▶</span> ${attr(label)} · ${attr(em.service)}</span></a>` +
      `<figcaption>${attr(e.notice({ service: em.service }))}</figcaption></figure>`
    );
  });
}

/** Adresin son parçası, çözülmüş. Bozuk yüzde kodlamasında (/a%) boş: elle yazılmış hatalı bir bağlantı sayfayı düşürmesin. */
function lastSegment(pathname: string) {
  try {
    return decodeURIComponent(pathname.split('/').pop() ?? '');
  } catch {
    return '';
  }
}

/** Sitedeki bir yazının ya da indirmenin adresi: kart. Bulunamazsa düz bağlantı kalır. */
function ownCard(url: string, locale: Locale): string | null {
  if (!isOwnUrl(url)) return null;
  const p = new URL(url).pathname.replace(/(.)\/+$/, '$1');
  const slug = lastSegment(p);
  const file = slug ? downloadCard(p, slug, locale) : null;
  if (file) return file;
  const tr = slug
    ? db.select({ post: posts, tr: postTranslations }).from(postTranslations).innerJoin(posts, eq(posts.id, postTranslations.postId)).where(eq(postTranslations.slug, slug)).all()
        .find((r) => path(r.tr.locale, 'posts', r.tr.slug) === p && r.post.status === 'published' && r.post.publishedAt && r.post.publishedAt.getTime() <= Date.now())
    : undefined;
  if (!tr) return null;
  const cover = tr.post.coverImageId ? imagesById([tr.post.coverImageId])[0] : undefined;
  return card(p, tr.tr.title, tr.tr.excerpt ?? '', cover ? imageUrl(cover, 640) : null, 'wide', t(locale).cardPost);
}

/** İndirmeler modülündeki bir dosyanın ya da koleksiyonun adresi: adı, dosya adı ve boyutuyla kart. */
function downloadCard(pathname: string, key: string, locale: Locale, moved = false): string | null {
  const address = resolveAddress(key);
  if (!address) {
    // Dosyanın adresi değişmiş olabilir: metindeki eski adres de kart olarak kalır.
    const to = moved ? null : resolveRedirect(pathname)?.to;
    return to?.startsWith('/') ? downloadCard(to, lastSegment(to), locale, true) : null;
  }
  if (!locales().some((l) => path(l, 'downloads', key) === pathname)) return null;
  const d = t(locale);
  if (address.kind === 'collection') {
    const files = addressFiles(address);
    return card(pathname, downloadTitle(address.collection, locale), `${files.length} ${d.filesUnit({ n: files.length })}`, null, 'square', d.download.collection);
  }
  const current = addressFiles(address)[0]?.current;
  if (!current) return null;
  const cover = address.file.coverImageId ? imagesById([address.file.coverImageId])[0] : undefined;
  return card(pathname, downloadTitle(address.file, locale), `${current.fileName} · ${formatBytes(current.size, intlTag(locale))}`, cover ? imageUrl(cover, 320) : null, 'square', d.download.get);
}

function card(href: string, title: string, meta: string, img: string | null, shape: 'square' | 'tall' | 'wide', kicker?: string) {
  return (
    `<a class="link-card link-card-${shape}" href="${attr(href)}">` +
    (img ? `<img src="${attr(img)}" alt="" loading="lazy" decoding="async">` : '<span class="link-card-blank" aria-hidden="true"></span>') +
    `<span class="link-card-text">${kicker ? `<span class="link-card-kicker">${attr(kicker)}</span>` : ''}<strong>${attr(title)}</strong>${meta ? `<span>${attr(meta.length > 160 ? `${meta.slice(0, 158)}…` : meta)}</span>` : ''}</span></a>`
  );
}

// --- Dipnotlar ---
// Yazım GitHub'ınkiyle aynıdır: metinde [^1], ayrı bir satırda "[^1]: açıklama". Kod bloklarının ve satır içi
// kodun içindekilere dokunulmaz. Göndermeler önce temizleyiciden değişmeden geçen bir işarete çevrilir,
// HTML temizlendikten sonra bağlantıya dönüştürülür; böylece temizleyicinin izin listesi genişlemez.
const FN_MARK = /⟦fn:(\d+)⟧/g;
const FN_DEF = /^\[\^([^\]\s]{1,40})\]:\s+(.*)$/;
const FN_REF = /\[\^([^\]\s]{1,40})\]/g;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/** Kod bloğu dışındaki satırları `fn` ile işler; blok içindekileri olduğu gibi bırakır. */
function outsideFences(lines: string[], fn: (line: string, i: number) => string | null) {
  const out: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const f = line.match(FENCE)?.[1]?.[0];
    if (f && (!fence || f === fence)) {
      fence = fence ? null : f;
      out.push(line);
      continue;
    }
    if (fence) {
      out.push(line);
      continue;
    }
    const next = fn(line, i);
    if (next !== null) out.push(next);
  }
  return out;
}

function extractFootnotes(src: string): { src: string; notes: string[] } {
  if (!src.includes('[^')) return { src, notes: [] };
  const lines = src.split('\n');
  const defs = new Map<string, string>();
  const skip = new Set<number>();
  const kept = outsideFences(lines, (line, i) => {
    if (skip.has(i)) return null;
    const m = line.match(FN_DEF);
    if (!m) return line;
    let text = m[2]!;
    // Açıklamanın devamı: dört boşlukla (ya da sekmeyle) girintili satırlar.
    for (let k = i + 1; k < lines.length && /^(?: {4}|\t)\S/.test(lines[k]!); k++) {
      text += ` ${lines[k]!.trim()}`;
      skip.add(k);
    }
    if (!defs.has(m[1]!)) defs.set(m[1]!, text);
    return null;
  });
  if (!defs.size) return { src, notes: [] };
  // Numaralar metinde ilk geçiş sırasına göre verilir; açıklaması olmayan gönderme olduğu gibi kalır.
  const order: string[] = [];
  const body = outsideFences(kept, (line) =>
    line
      .split(/(`+[^`]*`+)/)
      .map((part, i) =>
        i % 2
          ? part
          : part.replace(FN_REF, (all, id: string) => {
              if (!defs.has(id)) return all;
              if (!order.includes(id)) order.push(id);
              return `⟦fn:${order.indexOf(id) + 1}⟧`;
            }),
      )
      .join(''),
  );
  return { src: body.join('\n'), notes: order.map((id) => defs.get(id)!) };
}

function applyFootnotes(html: string, notes: string[], locale: Locale) {
  // Etiketler panelden çevrilebilir: özniteliğe girmeden önce kaçırılır.
  const f = t(locale).footnotes;
  const c = { title: attr(f.title), note: attr(f.note), back: attr(f.back) };
  const seen = new Map<number, number>();
  const body = html.replace(FN_MARK, (_all, d: string) => {
    const n = Number(d);
    const k = (seen.get(n) ?? 0) + 1;
    seen.set(n, k);
    // Aynı dipnota birden çok gönderme olabilir; geri dönüş bağlantısı ilkine gider.
    return `<sup class="fn-ref"><a href="#fn-${n}" id="fnref-${n}${k > 1 ? `-${k}` : ''}" aria-label="${c.note} ${n}">${n}</a></sup>`;
  });
  const items = notes
    .map((text, i) => {
      const inner = sanitizeHtml(marked.parseInline(text, { async: false }), CLEAN);
      return `<li id="fn-${i + 1}">${inner} <a class="fn-back" href="#fnref-${i + 1}" aria-label="${c.back}">↩</a></li>`;
    })
    .join('');
  return `${body}<section class="footnotes" aria-label="${c.title}"><ol>${items}</ol></section>`;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const BODY_SIZES = '(min-width: 64rem) 46rem, 92vw';

/** Sitedeki görsellere işaret eden <img> etiketlerini, önceden üretilmiş AVIF/WebP boyutlarını
 *  sunan <picture> öğesine çevirir; genişlik ve yükseklik yazıldığından sayfa kaymaz. Kütüphanedeki video ve ses
 *  dosyaları aynı yazımla (![açıklama](adres)) eklenir ve tarayıcının kendi oynatıcısına, PDF bağlantıya çevrilir. */
function responsiveImages(html: string, locale: Locale) {
  const ids = [...new Set(imageIdsIn(html))];
  if (!ids.length) return html;
  const rows = new Map(imagesById(ids).map((r) => [r.id, r]));
  return html.replace(/<img\b[^>]*>/g, (tag) => {
    const src = tag.match(/\ssrc="([^"]*)"/)?.[1] ?? '';
    const [id] = imageIdsIn(src.replace(/&amp;/g, '&'));
    const row = id ? rows.get(id) : undefined;
    if (!row) return tag;
    const s = imageSources(row, locale);
    // Markdown'daki alt metin boşsa (![](adres)) görselin kütüphanedeki alt metni kullanılır; o da boşsa süs görselidir.
    const alt = tag.match(/\salt="([^"]*)"/)?.[1]?.trim() || attr(altOf(row, locale));
    const title = tag.match(/\stitle="([^"]*)"/)?.[1];
    const titled = `${title ? ` title="${title}"` : ''}${tag.match(WIDTH_ATTR)?.[0] ?? ''}`;
    if (row.kind === 'video' || row.kind === 'audio' || row.kind === 'pdf') {
      const file = attr(publicUrl(row.originalKey));
      const label = alt ? ` aria-label="${alt}"` : '';
      if (row.kind === 'video') {
        // Kapak karesi varsa video indirilmeden görünür; ölçüler yazılınca sayfa kaymaz.
        const poster = posterUrl(row);
        const box = row.width && row.height ? ` width="${row.width}" height="${row.height}"` : '';
        return `<video controls playsinline preload="${poster ? 'none' : 'metadata'}" src="${file}"${poster ? ` poster="${attr(poster)}"` : ''}${box}${label}${titled}></video>`;
      }
      if (row.kind === 'audio') return `<audio controls preload="none" src="${file}"${label}></audio>`;
      return `<a href="${file}">${alt || attr(row.name ?? 'PDF')}</a>`;
    }
    const dims = s.width && s.height ? ` width="${s.width}" height="${s.height}"` : '';
    // Yüklenirken görselin yerinde baskın rengi görünür; galeride kırpılan görselde odak noktası korunur.
    const style = [s.color && /^#[0-9a-f]{6}$/.test(s.color) ? `background-color:${s.color}` : '', s.position ? `object-position:${s.position}` : ''].filter(Boolean).join(';');
    return (
      '<picture>' +
      (s.avif ? `<source type="image/avif" srcset="${attr(s.avif)}" sizes="${BODY_SIZES}">` : '') +
      (s.webp ? `<source type="image/webp" srcset="${attr(s.webp)}" sizes="${BODY_SIZES}">` : '') +
      `<img src="${attr(s.fallback)}" alt="${alt}"${titled}${dims}${style ? ` style="${style}"` : ''} loading="lazy" decoding="async">` +
      '</picture>'
    );
  });
}

export const plainExcerpt = (src: string, max = 180) => {
  // Dipnot açıklamaları, gönderme ve blok işaretleri özete, aramaya ve meta açıklamaya karışmaz.
  const marks = extractFootnotes(src).src.replace(FN_MARK, '').replace(/^(\s*(?:>\s*)+)\[![^\]\s]{2,12}\][ \t]*/gm, '$1').replace(/^[ \t]*\[\[([^\]\n]+)\]\]\([^)\n]*\)[ \t]*$/gm, '$1');
  const text = sanitizeHtml(marked.parse(marks, { async: false }), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
};
