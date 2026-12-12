// /llms.txt (llmstxt.org): yapay zekâ asistanlarının siteyi bir bakışta anlaması için Markdown özet. Arama motoru
// değil, bir sorudan sonra siteyi okuyan asistanlar içindir; robots.txt'deki yapay zekâ engeli eğitim tarayıcılarını
// durdurur, bu dosyayı okuyup okumamak asistanın kendisine kalır. Yalnızca dizine açık yazılar yer alır.
import { DEFAULT_LOCALE, languages, path, t } from '../i18n';
import { listPosts, siteIdentity } from './content';
import { categoryIntro, categoryPath, categoryTitle, menuCategories } from './categories';
import { env } from './env';
import { plainExcerpt } from './markdown';
import { seoConfig } from './seo-config';

const MAX_POSTS = 50;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();

export function llmsTxt(): string | null {
  if (!seoConfig().llmsTxt) return null;
  const l = DEFAULT_LOCALE;
  const d = t(l);
  const id = siteIdentity(l);
  const abs = (p: string) => env.siteUrl + p;
  const posts = listPosts(l).filter((r) => !r.post.seoNoindex).slice(0, MAX_POSTS);
  const cats = menuCategories();
  const out = [
    `# ${id.name}`,
    '',
    `> ${line(id.description || id.tagline || d.siteTagline)}`,
    '',
    line([id.job, `Kişisel site: ${[d.nav.posts, ...cats.map((c) => categoryTitle(c, l))].join(', ')}.`].filter(Boolean).join(' · ')),
  ];
  if (posts.length) {
    out.push('', `## ${d.nav.posts}`, '');
    for (const { tr } of posts) {
      const desc = line(tr.seoDescription || tr.excerpt || plainExcerpt(tr.body, 160));
      out.push(`- [${line(tr.title)}](${abs(path(l, 'posts', tr.slug))})${desc ? `: ${desc}` : ''}`);
    }
  }
  out.push('', '## Sayfalar', '', `- [${d.nav.about}](${abs(path(l, 'about'))})`, `- [${d.nav.contact}](${abs(path(l, 'contact'))})`);
  for (const c of cats) {
    const intro = line(categoryIntro(c, l) ?? '');
    out.push(`- [${categoryTitle(c, l)}](${abs(categoryPath(l, c))})${intro ? `: ${intro}` : ''}`);
  }
  out.push('', '## Optional', '', `- [RSS](${abs('/rss.xml')})`, `- [Site haritası](${abs('/sitemap.xml')})`);
  for (const lang of languages().filter((x) => x.code !== l)) out.push(`- [${lang.name}](${abs(path(lang.code, 'home'))})`);
  return out.join('\n') + '\n';
}
