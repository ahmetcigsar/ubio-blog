import { createHash } from 'node:crypto';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { DEFAULT_LOCALE, t, type Locale } from '../i18n';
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
import { imageIdsIn, imageSources, imagesById } from './images';
import { slugify } from '../format';
import { onSeoChange, seoConfig } from './seo-config';
import { env } from './env';

marked.setOptions({ gfm: true, breaks: false });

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
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'figure', 'figcaption', 'h1', 'h2', 'del']),
  allowedAttributes: {
    a: ['href', 'title', 'rel', 'target'],
    img: ['src', 'alt', 'title', 'loading', 'decoding', 'width', 'height'],
    code: ['class'],
    th: ['align'],
    td: ['align'],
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

function sanitize(src: string, locale: Locale = DEFAULT_LOCALE) {
  const fn = extractFootnotes(src);
  const html = responsiveImages(sanitizeHtml(marked.parse(fn.src, { async: false }), CLEAN));
  return fn.notes.length ? applyFootnotes(html, fn.notes, locale) : html;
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
 *  sunan <picture> öğesine çevirir; genişlik ve yükseklik yazıldığından sayfa kaymaz. */
function responsiveImages(html: string) {
  const ids = [...new Set(imageIdsIn(html))];
  if (!ids.length) return html;
  const rows = new Map(imagesById(ids).map((r) => [r.id, r]));
  return html.replace(/<img\b[^>]*>/g, (tag) => {
    const src = tag.match(/\ssrc="([^"]*)"/)?.[1] ?? '';
    const [id] = imageIdsIn(src.replace(/&amp;/g, '&'));
    const row = id ? rows.get(id) : undefined;
    if (!row) return tag;
    const s = imageSources(row);
    const alt = tag.match(/\salt="([^"]*)"/)?.[1] ?? attr(s.alt);
    const title = tag.match(/\stitle="([^"]*)"/)?.[1];
    const dims = s.width && s.height ? ` width="${s.width}" height="${s.height}"` : '';
    return (
      '<picture>' +
      (s.avif ? `<source type="image/avif" srcset="${attr(s.avif)}" sizes="${BODY_SIZES}">` : '') +
      (s.webp ? `<source type="image/webp" srcset="${attr(s.webp)}" sizes="${BODY_SIZES}">` : '') +
      `<img src="${attr(s.fallback)}" alt="${alt}"${title ? ` title="${title}"` : ''}${dims} loading="lazy" decoding="async">` +
      '</picture>'
    );
  });
}

export const plainExcerpt = (src: string, max = 180) => {
  // Dipnot açıklamaları ve gönderme işaretleri özete, aramaya ve meta açıklamaya karışmaz.
  const text = sanitizeHtml(marked.parse(extractFootnotes(src).src.replace(FN_MARK, ''), { async: false }), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
};
