import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { imageIdsIn, imageSources, imagesById } from './images';

marked.setOptions({ gfm: true, breaks: false });

/** Yazı ve sayfa gövdeleri (yalnızca yönetici yazar) için Markdown → HTML. */
export function renderMarkdown(src: string) {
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
