// Yapay zekâ asistanlarının siteyi okuyabileceği Markdown biçimleri (SEO → Yapay zekâ):
// - /llms.txt (llmstxt.org): sitenin kim için, ne hakkında olduğu ve yazıların listesi.
// - /llms-full.txt: dizine açık yazıların tam metni tek dosyada.
// - /yazilar/x.md: her yazının Markdown sürümü; HTML sayfası ona <link rel="alternate" type="text/markdown"> ile işaret eder.
// Arama motoru değil, bir sorudan sonra siteyi okuyan asistanlar içindir; okuyup okumamak asistanın kendisine kalır.
// Yalnızca dizine açık yazılar yer alır (tek yazının .md sürümü noindex yazıda da açılır, kendisi dizine girmez).
import { defaultLocale, languages, path, t, type Locale } from '../i18n';
import { contentDate, getPostBySlug, isLive, listPosts, siteIdentity } from './content';
import { env } from './env';
import { plainExcerpt } from './markdown';
import { activePages, pageBody, pageIndexable, pagePath, sortByTitle } from './pages';
import { seoConfig } from './seo-config';

const MAX_POSTS = 50;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();

export function llmsTxt(): string | null {
  if (!seoConfig().llmsTxt) return null;
  const l = defaultLocale();
  const d = t(l);
  const id = siteIdentity(l);
  const abs = (p: string) => env.siteUrl + p;
  const posts = listPosts(l).filter((r) => !r.post.seoNoindex).slice(0, MAX_POSTS);
  const out = [
    `# ${id.name}`,
    '',
    `> ${line(id.description || id.tagline || d.siteTagline)}`,
    '',
    line([id.job, `Kişisel site: ${d.nav.posts}.`].filter(Boolean).join(' · ')),
  ];
  if (posts.length) {
    out.push('', `## ${d.nav.posts}`, '');
    for (const { tr } of posts) {
      const desc = line(tr.seoDescription || tr.excerpt || plainExcerpt(tr.body, 160));
      out.push(`- [${line(tr.title)}](${abs(path(l, 'posts', tr.slug))})${desc ? `: ${desc}` : ''}`);
    }
  }
  out.push('', '## Sayfalar', '', `- [${d.nav.about}](${abs(path(l, 'about'))})`, `- [${d.nav.contact}](${abs(path(l, 'contact'))})`);
  for (const p of sortByTitle(activePages().filter((x) => pageIndexable(x)), l).slice(0, MAX_POSTS)) {
    const text = p.texts.find((x) => x.locale === l);
    if (!text) continue;
    const desc = line(text.seoDescription || text.excerpt || plainExcerpt(pageBody(p.id, l), 160));
    out.push(`- [${line(text.title)}](${abs(pagePath(p, l))})${desc ? `: ${desc}` : ''}`);
  }
  out.push('', '## Optional', '');
  if (seoConfig().ai.llmsFull && posts.length) out.push(`- [Yazıların tam metni](${abs('/llms-full.txt')}): bütün yazılar tek Markdown dosyasında`);
  out.push(`- [RSS](${abs('/rss.xml')})`, `- [Site haritası](${abs('/sitemap.xml')})`);
  for (const lang of languages().filter((x) => x.code !== l)) out.push(`- [${lang.name}](${abs(path(lang.code, 'home'))})`);
  return out.join('\n') + '\n';
}

// --- Yazıların Markdown sürümü ---

const day = (d: Date) => d.toISOString().slice(0, 10);
/** Sitenin kendi adreslerine giden göreli bağlantılar ve görseller tam adres olur: Markdown sayfadan ayrı okunur. */
const absolutize = (md: string) => md.replace(/(\]\()\/(?!\/)/g, `$1${env.siteUrl}/`).replace(/^(\[[^\]]+\]:\s*)\/(?!\/)/gm, `$1${env.siteUrl}/`);
/** Kod blokları dışındaki başlıkları bir düzey aşağı alır (llms-full.txt'de yazının başlığı ## olduğu için). */
const demote = (md: string) => {
  let fence = false;
  return md
    .split('\n')
    .map((l) => {
      if (/^\s{0,3}(```|~~~)/.test(l)) fence = !fence;
      return !fence && /^\s{0,3}#{1,5}\s/.test(l) ? l.replace(/#/, '##') : l;
    })
    .join('\n');
};

type PostRow = { post: { publishedAt: Date | null; createdAt: Date; contentUpdatedAt: Date | null; updatedAt: Date }; tr: { title: string; slug: string; summary: string | null; excerpt: string | null; seoDescription: string | null; tags: string[]; body: string } };

/** Yazının başındaki bilgiler: asistan yazıyı kaynak gösterirken adresi, yazarı ve tarihi buradan alır. */
function postFacts(locale: Locale, { post, tr }: PostRow) {
  const published = post.publishedAt ?? post.createdAt;
  const edited = contentDate(post);
  return {
    url: env.siteUrl + path(locale, 'posts', tr.slug),
    author: siteIdentity(locale).name,
    published: day(published),
    updated: edited.getTime() - published.getTime() > 86_400_000 ? day(edited) : null,
    summary: line(tr.summary || tr.excerpt || tr.seoDescription || ''),
  };
}

const yaml = (v: string) => `"${v.replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim()}"`;

/** /yazilar/x.md: yazının Markdown sürümü (YAML ön bilgisiyle). Kapalıysa ya da yazı yayında değilse null. */
export function postMarkdown(locale: Locale, slug: string): string | null {
  if (!seoConfig().ai.markdown) return null;
  const row = getPostBySlug(locale, slug);
  if (!row || !isLive(row.post)) return null;
  const f = postFacts(locale, row);
  const front = [
    `title: ${yaml(row.tr.title)}`,
    `url: ${f.url}`,
    `author: ${yaml(f.author)}`,
    `language: ${locale}`,
    `published: ${f.published}`,
    f.updated ? `updated: ${f.updated}` : null,
    row.tr.tags.length ? `tags: [${row.tr.tags.map(yaml).join(', ')}]` : null,
  ].filter(Boolean);
  const out = ['---', ...front, '---', '', `# ${line(row.tr.title)}`, ''];
  if (f.summary) out.push(`> ${f.summary}`, '');
  out.push(absolutize(row.tr.body.trim()));
  return out.join('\n') + '\n';
}

/** llms-full.txt'nin üst sınırları: çok büyük dosyayı asistanlar zaten okumaz. */
const FULL_MAX_POSTS = 200;
const FULL_MAX_CHARS = 4_000_000;

/** /llms-full.txt: dizine açık yazıların tam metni, yeniden eskiye. Kapalıysa null. */
export function llmsFullTxt(): string | null {
  const c = seoConfig();
  if (!c.ai.llmsFull) return null;
  const l = defaultLocale();
  const id = siteIdentity(l);
  const out = [`# ${id.name}`, '', `> ${line(id.description || id.tagline || t(l).siteTagline)}`, ''];
  let size = out.join('\n').length;
  for (const row of listPosts(l).filter((r) => !r.post.seoNoindex).slice(0, FULL_MAX_POSTS)) {
    const f = postFacts(l, row);
    const part = [
      '---',
      '',
      `## ${line(row.tr.title)}`,
      '',
      `${f.url} · ${f.author} · ${f.published}${f.updated ? ` (güncellendi ${f.updated})` : ''}`,
      '',
      ...(f.summary ? [`> ${f.summary}`, ''] : []),
      demote(absolutize(row.tr.body.trim())),
      '',
    ].join('\n');
    if (size + part.length > FULL_MAX_CHARS) break;
    size += part.length;
    out.push(part);
  }
  return out.join('\n');
}
