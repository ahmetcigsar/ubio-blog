import { path, type Locale } from '../i18n';
import { listPosts, getSettings } from './content';
import { plainExcerpt } from './markdown';
import { env } from './env';

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

export function rssResponse(locale: Locale) {
  const s = getSettings();
  const items = listPosts(locale, { limit: 30 })
    .map(({ post, tr }) => {
      const url = env.siteUrl + path(locale, 'posts', tr.slug);
      return `<item><title>${esc(tr.title)}</title><link>${url}</link><guid>${url}</guid><pubDate>${post.publishedAt!.toUTCString()}</pubDate><description>${esc(tr.excerpt || plainExcerpt(tr.body, 300))}</description></item>`;
    })
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(s.name || 'Ahmet')}</title><link>${env.siteUrl}${path(locale, 'home')}</link><description>${esc((locale === 'tr' ? s.taglineTr : s.taglineEn) || '')}</description><language>${locale}</language>${items}</channel></rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}
