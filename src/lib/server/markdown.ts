import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

marked.setOptions({ gfm: true, breaks: false });

/** Yazı ve sayfa gövdeleri (yalnızca yönetici yazar) için Markdown → HTML. */
export function renderMarkdown(src: string) {
  const html = marked.parse(src, { async: false });
  return sanitizeHtml(html, {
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
  });
}

export const plainExcerpt = (src: string, max = 180) => {
  const text = sanitizeHtml(marked.parse(src, { async: false }), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
};
