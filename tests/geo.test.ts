// SEO → Yapay zekâ (GEO): bot grupları ve robots.txt, eski ayarın taşınması, Markdown sürümleri, llms-full.txt,
// bot ve asistan sayımı, yazı analizindeki GEO denetimleri. Geçici veritabanında çalışır (bkz. setup.ts).
import { beforeAll, describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';
import { env } from '../src/lib/server/env';
import { analyzeSeo, type SeoInput } from '../src/lib/seo-analysis';

const { posts, postTranslations, aiTraffic } = schema;

function post(slug: string, opts: { noindex?: boolean; body?: string; summary?: string | null; status?: 'published' | 'draft' } = {}) {
  const id = db.insert(posts).values({ status: opts.status ?? 'published', publishedAt: new Date(Date.now() - 86_400_000), seoNoindex: opts.noindex ?? false }).returning({ id: posts.id }).get().id;
  db.insert(postTranslations).values({ postId: id, locale: 'tr', title: slug, slug, body: opts.body ?? 'Metin', summary: opts.summary ?? null, tags: ['deneme'] }).run();
  return id;
}

beforeAll(async () => {
  expect(db.select().from(schema.languages).all().length).toBeGreaterThan(0);
  // SEO modülü açık olsun: seoConfig() kayıtlı ayarları uygulasın.
  const { saveModule } = await import('../src/lib/server/modules');
  saveModule('seo', { enabled: true });
});

describe('robots.txt bot grupları', () => {
  it('varsayılanda hiçbir yapay zekâ botu engellenmez', async () => {
    const { robotsTxt, SEO_DEFAULTS } = await import('../src/lib/server/seo-config');
    const txt = robotsTxt(SEO_DEFAULTS);
    expect(txt).not.toContain('GPTBot');
    expect(txt).not.toContain('OAI-SearchBot');
  });

  it('yalnızca eğitim engellenince arama ve kullanıcı botları açık kalır', async () => {
    const { robotsTxt, normalizeSeo } = await import('../src/lib/server/seo-config');
    const c = normalizeSeo({ ai: { block: { training: true, search: false, user: false } } });
    const txt = robotsTxt(c);
    expect(txt).toContain('User-agent: GPTBot');
    expect(txt).toContain('User-agent: ClaudeBot');
    expect(txt).not.toContain('OAI-SearchBot');
    expect(txt).not.toContain('ChatGPT-User');
    expect(txt).not.toContain('PerplexityBot');
  });

  it('eski tek düğme (robots.blockAi) yalnızca eğitim engeline taşınır', async () => {
    const { normalizeSeo } = await import('../src/lib/server/seo-config');
    const c = normalizeSeo({ robots: { blockAi: true } });
    expect(c.ai.block).toEqual({ training: true, search: false, user: false });
    expect('blockAi' in c.robots).toBe(false);
    // Yeni ayar kaydedildiyse eski değer yok sayılır.
    expect(normalizeSeo({ robots: { blockAi: true }, ai: { block: { training: false } } }).ai.block.training).toBe(false);
  });
});

describe('Markdown sürümleri', () => {
  it('yazının .md sürümü ön bilgi, kısa yanıt ve tam adresli bağlantılar içerir', async () => {
    post('md-yazi', { body: 'Giriş. [Başka yazı](/yazilar/baska) ve ![görsel](/medya/a.jpg)', summary: 'Kısa yanıt cümlesi.' });
    const { postMarkdown } = await import('../src/lib/server/llms');
    const md = postMarkdown('tr', 'md-yazi')!;
    expect(md).toMatch(/^---\ntitle: "md-yazi"\nurl: .+\/yazilar\/md-yazi\n/);
    expect(md).toContain('> Kısa yanıt cümlesi.');
    expect(md).toContain(`](${env.siteUrl}/yazilar/baska)`);
    expect(md).toContain(`](${env.siteUrl}/medya/a.jpg)`);
  });

  it('taslak ya da bulunmayan yazının sürümü yoktur', async () => {
    post('md-taslak', { status: 'draft' });
    const { postMarkdown } = await import('../src/lib/server/llms');
    expect(postMarkdown('tr', 'md-taslak')).toBeNull();
    expect(postMarkdown('tr', 'yok-boyle-yazi')).toBeNull();
  });

  it('llms-full.txt dizin dışı yazıyı almaz, yazının başlıklarını bir düzey indirir', async () => {
    post('tam-metin', { body: '## Ara başlık\n\n```\n# kod içi\n```' });
    post('tam-gizli', { noindex: true, body: 'gizli metin' });
    const { llmsFullTxt } = await import('../src/lib/server/llms');
    const txt = llmsFullTxt()!;
    expect(txt).toContain('## tam-metin');
    expect(txt).toContain('### Ara başlık');
    expect(txt).toContain('# kod içi');
    expect(txt).not.toContain('gizli metin');
  });
});

describe('yapay zekâ trafiği', () => {
  it('botları ve grupları tarayıcı bilgisinden tanır', async () => {
    const { detectBot } = await import('../src/lib/server/ai-traffic');
    expect(detectBot('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)')?.group).toBe('search');
    expect(detectBot('Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)')?.key).toBe('claudebot');
    expect(detectBot('Mozilla/5.0 (compatible; Claude-SearchBot/1.0)')?.key).toBe('claude-searchbot');
    expect(detectBot('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15')).toBeNull();
  });

  it('asistanı yönlendiren alan adından ya da utm_source’tan tanır', async () => {
    const { detectSource } = await import('../src/lib/server/ai-traffic');
    expect(detectSource('www.perplexity.ai')?.key).toBe('perplexity');
    expect(detectSource('chatgpt.com')?.key).toBe('chatgpt');
    expect(detectSource('https://chat.openai.com/c/123')?.key).toBe('chatgpt');
    expect(detectSource('google.com')).toBeNull();
    expect(detectSource('notchatgpt.com')).toBeNull();
  });

  it('bot isteğini ve asistan ziyaretini adres ve gün başına sayar; görseli saymaz', async () => {
    const { recordBotVisit, recordAiReferral, totalsByName, topPaths } = await import('../src/lib/server/ai-traffic');
    db.delete(aiTraffic).run();
    recordBotVisit('PerplexityBot/1.0', '/yazilar/a');
    recordBotVisit('PerplexityBot/1.0', '/yazilar/a/');
    recordBotVisit('PerplexityBot/1.0', '/_astro/x.js');
    recordBotVisit('Mozilla/5.0 Safari', '/yazilar/a');
    recordAiReferral('chatgpt.com', '/yazilar/a');
    recordAiReferral('example.com', '/yazilar/a');
    expect(totalsByName('bot')).toEqual([{ name: 'perplexitybot', n: 2 }]);
    expect(totalsByName('ref')).toEqual([{ name: 'chatgpt', n: 1 }]);
    expect(topPaths('bot')).toEqual([{ path: '/yazilar/a', n: 2 }]);
  });
});

describe('analyzeSeo: GEO denetimleri', () => {
  const base: SeoInput = {
    locale: 'tr', siteName: 'Ada', host: 'example.com', keyword: '', title: 'Bir yazı', seoTitle: '', seoDescription: '',
    excerpt: '', slug: 'bir-yazi', path: '/yazilar/bir-yazi', body: 'Kısa bir metin. '.repeat(120), tags: [], cover: null,
  };
  const geo = (i: SeoInput) => Object.fromEntries(analyzeSeo(i).groups.find((g) => g.id === 'geo')!.checks.map((c) => [c.id, c.status]));

  it('kısa yanıt, kaynak ve soru başlığı olmayan uzun yazıyı uyarır', () => {
    const r = geo(base);
    expect(r['geo-summary']).toBe('bad');
    expect(r['geo-sources']).toBe('bad');
    expect(r['geo-questions']).toBe('ok');
  });

  it('kısa yanıtı, kaynakları ve soru başlığı olan yazı geçer', () => {
    const body = `2024 yılında 3 kez denedim ve 12 sonuç aldım.\n\n## Neden işe yarıyor?\n\n${'Metin. '.repeat(300)}\n\n- bir\n- iki\n\n[kaynak](https://ornek.com) ve dipnot[^1].\n\n[^1]: Açıklama.`;
    const r = geo({ ...base, body, summary: 'Evet, işe yarıyor: üç denemede de aynı sonucu verdi, en iyi sonuç sabah saatlerinde alındı.' });
    expect(r['geo-summary']).toBe('good');
    expect(r['geo-sources']).toBe('good');
    expect(r['geo-questions']).toBe('good');
    expect(r['geo-facts']).toBe('good');
    expect(r['geo-structure']).toBe('good');
  });
});
