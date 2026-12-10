import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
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
export function renderMarkdown(src: string, opts: { plain?: boolean } = {}) {
  const html = sanitize(src);
  return opts.plain ? html : highlightCode(anchorHeadings(html).html);
}

/** Yazı sayfası için: HTML ve içindekiler. */
export function renderPost(src: string) {
  const { html, toc } = anchorHeadings(sanitize(src));
  return { html: highlightCode(html), toc };
}

function sanitize(src: string) {
  const html = marked.parse(src, { async: false });
  return responsiveImages(sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'figure', 'figcaption', 'h1', 'h2', 'del']),
    allowedAttributes: {
      a: ['href', 'title', 'rel', 'target'],
      img: ['src', 'alt', 'title', 'loading', 'decoding', 'width', 'height'],
      code: ['class'],
      th: ['align'],
      td: ['align'],
    },
    transformTags: {
      img: (tagName, attribs) => ({ tagName, attribs: { ...attribs, loading: 'lazy', decoding: 'async' } }),
      a: (tagName, attribs) =>
        /^https?:\/\//.test(attribs.href ?? '')
          ? { tagName, attribs: { ...attribs, rel: 'noopener', target: '_blank' } }
          : { tagName, attribs },
    },
  }));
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
  const text = sanitizeHtml(marked.parse(src, { async: false }), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
};
