// Yazı için SEO analizi (Rank Math'in denetimlerine benzer): odak anahtar kelime, başlık, açıklama, adres,
// içerik ve paylaşım kartı. Sunucuya bağımlı değildir: düzenleyicide canlı, yazı listesinde sunucuda çalışır.
import { panelTag, pt } from './pt';
import { countWords, splitWords } from './words';
import { slugify } from './format';
import { intlTag, type Locale } from './locale';
import { renderTitle } from './seo-title';

export type CheckStatus = 'good' | 'ok' | 'bad';
export interface SeoCheck {
  id: string;
  status: CheckStatus;
  label: string;
  /** Ne yapılmalı: yalnızca iyi olmayan denetimlerde gösterilir. */
  hint?: string;
  /** Puandaki ağırlığı. */
  weight: number;
}
export interface SeoGroup { id: 'basic' | 'extra' | 'title' | 'readability' | 'geo' | 'social'; title: string; checks: SeoCheck[] }
export interface SeoReport {
  score: number;
  groups: SeoGroup[];
  stats: { words: number; keywordCount: number; density: number; titleLength: number; titlePixels: number | null; descriptionLength: number; atesman: number | null };
}

export interface SeoInput {
  locale: Locale;
  siteName: string;
  /** Sitenin kendi alan adı (iç ve dış bağlantıyı ayırmak için). */
  host: string;
  /** Odak anahtar kelime(ler), virgülle; puan ilkine göre hesaplanır. */
  keyword: string;
  title: string;
  seoTitle: string;
  seoDescription: string;
  excerpt: string;
  /** Yapay zekâ (GEO) için kısa yanıt; verilmezse boş sayılır. */
  summary?: string;
  slug: string;
  /** Yazının sitedeki tam yolu (/yazilar/ ya da /en/posts/ ile). */
  path: string;
  body: string;
  tags: string[];
  cover: { alt: string } | null;
  /** Yazı başlığı şablonu ve ayraç (SEO → Başlıklar); verilmezse "%title% — %site%". */
  titleTemplate?: string;
  separator?: string;
  /** Aynı odak kelimeyi kullanan başka yazıların başlıkları. */
  usedElsewhere?: string[];
  /** Metnin Google başlık yazı tipindeki piksel genişliği (tarayıcıda ölçülür). */
  measureTitle?: (s: string) => number;
}

/** Arama sonucunda başlık yaklaşık 580 piksele (≈ 60 karakter), açıklama ≈ 160 karaktere sığar. */
export const TITLE_MAX = 60;
export const TITLE_PX = 580;
export const DESC_MIN = 120;
export const DESC_MAX = 160;

/** Büyük-küçük harf dilin kuralıyla katlanır (Türkçede I → ı, İ → i). */
function lowerCase(s: string, locale: Locale) {
  try {
    return s.toLocaleLowerCase(intlTag(locale));
  } catch {
    return s.toLowerCase();
  }
}
const fold = (s: string, locale: Locale) =>
  lowerCase(s, locale).replace(/[’'`]/g, "'").replace(/\s+/g, ' ').trim();

/** Markdown'ı düz metne çevirir (kabaca: puan için yeterli). */
export function plainText(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[\^[^\]]+\]:?/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sitenin kullandığı açıklama: arama açıklaması, yoksa özet, o da yoksa yazının başı (bkz. views/Post.astro). */
export function effectiveDescription(i: Pick<SeoInput, 'seoDescription' | 'excerpt' | 'body'>) {
  if (i.seoDescription.trim()) return { text: i.seoDescription.trim(), source: 'seo' as const };
  if (i.excerpt.trim()) return { text: i.excerpt.trim(), source: 'excerpt' as const };
  const t = plainText(i.body);
  return { text: t.length > DESC_MAX ? `${t.slice(0, DESC_MAX).replace(/\s+\S*$/, '')}…` : t, source: 'auto' as const };
}

/** Arama sonucunda görünen başlık: "Başlık — Site adı". */
/** Arama sonucundaki başlık: SEO → Başlıklar'daki yazı şablonuyla (verilmezse "%title% — %site%"). */
export const serpTitle = (i: Pick<SeoInput, 'seoTitle' | 'title' | 'siteName' | 'titleTemplate' | 'separator'>) =>
  renderTitle(i.titleTemplate || '%title% %sep% %site%', { title: i.seoTitle.trim() || i.title.trim() || pt('Untitled'), site: i.siteName }, i.separator || '—');

/** Okunabilirlik ölçüleri. Hece, ünlü harf sayısıdır (Türkçede her hecede tek ünlü vardır; diğer dillerde yaklaşık). */
export function readabilityStats(text: string, locale: Locale) {
  const sentences = text.split(/(?<=[.!?…])\s+|(?<=[。！？])/).map((x) => x.trim()).filter((x) => /\p{L}/u.test(x));
  const words = splitWords(text).filter((w) => /\p{L}/u.test(w));
  const syllables = words.reduce((a, w) => a + Math.max(1, (lowerCase(w, locale).match(/[aeıioöuüâîûy]/g) ?? []).length), 0);
  const lengths = sentences.map((x) => splitWords(x).filter((w) => /\p{L}/u.test(w)).length);
  const long = lengths.filter((n) => n > LONG_SENTENCE).length;
  // Ateşman (1997): Türkçe için uyarlanmış okunabilirlik formülü; 100'e yaklaştıkça kolay.
  const atesman = words.length && sentences.length ? Math.round(198.825 - 40.175 * (syllables / words.length) - 2.61 * (words.length / sentences.length)) : null;
  return { sentences: sentences.length, longShare: sentences.length ? long / sentences.length : 0, avgSentence: sentences.length ? words.length / sentences.length : 0, atesman };
}
/** Bu kelime sayısından uzun cümle "uzun" sayılır. */
export const LONG_SENTENCE = 20;
export const ATESMAN_LABEL = (n: number) => (n >= 90 ? pt('very easy') : n >= 70 ? pt('easy') : n >= 50 ? pt('medium') : n >= 30 ? pt('hard') : pt('very hard'));

/** Odak kelimeye bağlı denetimler: kelime girilmemişse puana katılmaz (odak kelime isteğe bağlıdır). */
const KEYWORD_CHECKS = new Set(['kw-title', 'kw-desc', 'kw-url', 'kw-start', 'kw-content', 'kw-headings', 'kw-alt', 'density', 'kw-unique', 'kw-title-start']);

function countOccurrences(hay: string, needle: string) {
  if (!needle) return 0;
  let n = 0;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

export function analyzeSeo(i: SeoInput): SeoReport {
  const L = i.locale;
  const keywords = i.keyword.split(',').map((k) => fold(k, L)).filter(Boolean);
  const kw = keywords[0] ?? '';
  const has = (s: string) => Boolean(kw) && fold(s, L).includes(kw);
  const noKw = pt('Enter a focus keyword first.');

  const text = plainText(i.body);
  const words = countWords(text);
  const lower = fold(text, L);
  const kwWords = kw ? kw.split(' ').length : 1;
  const keywordCount = countOccurrences(lower, kw);
  const density = words ? (keywordCount * kwWords * 100) / words : 0;

  const fullTitle = serpTitle(i);
  const titleText = i.seoTitle.trim() || i.title.trim();
  const titlePixels = i.measureTitle ? Math.round(i.measureTitle(fullTitle)) : null;
  const desc = effectiveDescription(i);

  const headings = [...i.body.matchAll(/^\s{0,3}#{2,3}\s+(.+)$/gm)].map((m) => m[1]!);
  const images = [...i.body.matchAll(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g)].map((m) => ({ alt: m[1]! }));
  const links = [...i.body.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((m) => m[1]!);
  const isInternal = (u: string) => u.startsWith('/') || u.startsWith('#') || u.includes(`//${i.host}`) || u.includes(`//www.${i.host}`);
  const internal = links.filter(isInternal).length;
  const external = links.filter((u) => /^https?:\/\//.test(u) && !isInternal(u)).length;
  const paragraphs = i.body.split(/\n\s*\n/).map((p) => plainText(p)).filter((p) => p && !p.startsWith('|'));
  const longParagraphs = paragraphs.filter((p) => p.split(' ').length > 150).length;
  const firstPart = lower.split(' ').slice(0, Math.max(30, Math.ceil(words * 0.1))).join(' ');

  const c = (id: string, status: CheckStatus, label: string, hint: string | undefined, weight: number): SeoCheck => ({ id, status, label, hint: status === 'good' ? undefined : hint, weight });
  // Metin henüz kısayken anlamı olmayan denetimler (ara başlık, soru, liste…) "geçti" sayılmaz; listeden ve puandan
  // çıkar. Yoksa boş bir yazı bile yarım puan alırdı.
  const when = (applies: boolean, check: () => SeoCheck): SeoCheck[] => (applies ? [check()] : []);

  const basic: SeoCheck[] = [
    // Odak kelime isteğe bağlıdır: kişisel bir yazının belli bir aramayı hedeflemesi gerekmez. Yazılmamışsa kelime
    // denetimleri listeden ve puandan çıkar; yazılmışsa Rank Math'teki gibi puanın büyük kısmını oluşturur.
    c('kw-set', kw ? 'good' : 'ok', kw ? pt('Focus keyword: “{v1}”', { v1: keywords[0] }) : pt('No focus keyword (optional)'), pt('If you want the post to stand out for a particular search, enter one or more keywords; without them the keyword checks do not count towards the score.'), kw ? 6 : 0),
    c('kw-title', has(titleText) ? 'good' : 'bad', pt('Keyword in the search title'), kw ? pt('Add the keyword to the search title (or the title).') : noKw, 10),
    c('kw-desc', has(desc.text) ? 'good' : 'bad', pt('Keyword in the search description'), kw ? pt('Use the keyword in the description; Google shows it in bold.') : noKw, 8),
    c('kw-url', kw && slugify(i.slug).includes(slugify(kw)) ? 'good' : 'bad', pt('Keyword in the address'), kw ? pt('Add “{kw}” to the address. If a published post’s address changes, the old one redirects.', { kw: slugify(kw) }) : noKw, 6),
    c('kw-start', has(firstPart) ? 'good' : 'bad', pt('Keyword at the start of the post'), kw ? pt('Use the keyword in the first paragraph (the first 10% of the text).') : noKw, 6),
    c('kw-content', keywordCount > 0 ? 'good' : 'bad', pt('Keyword in the text'), kw ? pt('The keyword does not appear in the text at all.') : noKw, 6),
    c(
      'length',
      words >= 600 ? 'good' : words >= 300 ? 'ok' : 'bad',
      pt('Content length: {words} {words|word|words}', { words }),
      words >= 300 ? pt('Posts of 600 words or more do better in search.') : pt('Posts under 300 words may count as “thin content”.'),
      6,
    ),
  ];

  const sameKw = (i.usedElsewhere ?? []).filter(Boolean);
  const extra: SeoCheck[] = [
    c('kw-headings', headings.some((h) => has(h)) ? 'good' : headings.length ? 'ok' : 'bad', pt('Keyword in headings'), kw ? (headings.length ? pt('Use the keyword in one of the headings (H2, H3).') : pt('Add a heading that contains the keyword.')) : noKw, 4),
    c(
      'kw-alt',
      [...images.map((x) => x.alt), i.cover?.alt ?? ''].some((a) => has(a)) ? 'good' : images.length || i.cover ? 'ok' : 'bad',
      pt('Keyword in an image description'),
      kw ? (images.length || i.cover ? pt('Use the keyword in the alt text of the cover or of an image in the post.') : pt('Add an image whose alt text contains the keyword.')) : noKw,
      3,
    ),
    c(
      'density',
      !kw || keywordCount === 0 ? 'bad' : density > 2.5 ? 'ok' : density >= 0.5 ? 'good' : 'ok',
      pt('Keyword density: {v1}% ({keywordCount} {keywordCount|time|times})', { v1: density.toLocaleString(panelTag(), { maximumFractionDigits: 2 }), keywordCount }),
      !kw ? noKw : density > 2.5 ? pt('The keyword appears too often; unnatural repetition can hurt in search (recommended 0.5–2.5%).') : pt('Use the keyword a little more in the text (recommended 0.5–2.5%).'),
      4,
    ),
    c('url-length', i.path.length <= 75 ? 'good' : 'ok', pt('Address length: {path} characters', { path: i.path.length }), pt('Short addresses are easier to share; stay under 75 characters.'), 2),
    c('external', external > 0 ? 'good' : 'ok', external ? pt('{external} external {external|link|links}', { external }) : pt('No external links'), pt('Linking to a reliable site you refer to strengthens the post.'), 2),
    c('internal', internal > 0 ? 'good' : 'ok', internal ? pt('{internal} internal {internal|link|links}', { internal }) : pt('No internal links'), pt('Link to another post or entry on the site; readers stay, and search engines discover your pages better.'), 3),
    c(
      'kw-unique',
      !kw ? 'bad' : sameKw.length ? 'ok' : 'good',
      sameKw.length ? pt('Another post uses this keyword too') : pt('The keyword is used for the first time'),
      !kw ? noKw : pt('Posts that target the same keyword compete with each other: {v1}.', { v1: sameKw.slice(0, 3).join(', ') }),
      3,
    ),
  ];

  const kwAt = kw ? fold(titleText, L).indexOf(kw) : -1;
  const len = fullTitle.length;
  const tooWide = titlePixels !== null ? titlePixels > TITLE_PX : len > TITLE_MAX;
  const titleChecks: SeoCheck[] = [
    c('kw-title-start', kwAt >= 0 && kwAt <= fold(titleText, L).length / 2 ? 'good' : kwAt >= 0 ? 'ok' : 'bad', pt('Keyword at the start of the title'), kw ? pt('Move the keyword to the first half of the title.') : noKw, 4),
    c(
      'title-length',
      !tooWide && len >= 30 ? 'good' : len < 30 ? 'ok' : titlePixels !== null ? (titlePixels > TITLE_PX * 1.2 ? 'bad' : 'ok') : len > 70 ? 'bad' : 'ok',
      pt('Title length: {len} characters{v2}', { len, v2: titlePixels !== null ? ` · ${titlePixels} px` : '' }),
      len < 30 ? pt('The title is short; you can make it longer so it says more in search.') : pt('The title will be cut off in search results; shorten it or write a separate search title.'),
      5,
    ),
    c('title-number', /\d/.test(titleText) ? 'good' : 'ok', pt('Number in the title'), pt('Optional: titles with a number (e.g. “7 films”) are clicked more.'), 1),
  ];
  const dl = desc.text.length;
  titleChecks.push(
    c(
      'desc-length',
      desc.source === 'auto' ? 'ok' : dl >= DESC_MIN && dl <= DESC_MAX ? 'good' : dl > DESC_MAX ? 'ok' : dl >= 50 ? 'ok' : 'bad',
      desc.source === 'auto' ? pt('The description is generated from the start of the post') : pt('Description length: {dl} characters', { dl }),
      desc.source === 'auto' ? pt('Write a search description or an excerpt; this text affects the click-through rate most.') : dl > DESC_MAX ? pt('Anything after {DESC_MAX} characters is cut off in search results.', { DESC_MAX }) : pt('Between {DESC_MIN} and {DESC_MAX} characters is best.', { DESC_MIN, DESC_MAX }),
      5,
    ),
  );

  const rs = readabilityStats(text, L);
  const readability: SeoCheck[] = [
    ...when(rs.sentences >= 5, () => c(
      'sentences',
      rs.longShare <= 0.25 ? 'good' : rs.longShare <= 0.4 ? 'ok' : 'bad',
      pt('Long sentences: {v1}%', { v1: Math.round(rs.longShare * 100) }),
      pt('Keep sentences longer than {LONG_SENTENCE} words under 25%; split the long ones.', { LONG_SENTENCE }),
      3,
    )),
    ...(L === 'tr' && rs.atesman !== null && words >= 100
      ? [c('atesman', rs.atesman >= 50 ? 'good' : rs.atesman >= 30 ? 'ok' : 'bad', pt('Readability: {atesman} ({atesman2})', { atesman: rs.atesman, atesman2: ATESMAN_LABEL(rs.atesman) }), pt('The Ateşman score is under 50: short words and sentences make the text easier.'), 3)]
      : []),
    ...when(words >= 300 || headings.length > 0, () => c('headings', headings.length > 0 ? 'good' : 'ok', headings.length ? pt('{headings} {headings|heading|headings}', { headings: headings.length }) : pt('No headings'), pt('Divide long text with headings; the site’s table of contents is built from them too.'), 3)),
    ...when(words > 0, () => c('paragraphs', longParagraphs === 0 ? 'good' : 'ok', longParagraphs ? pt('{longParagraphs} long {longParagraphs|paragraph|paragraphs}', { longParagraphs }) : pt('Paragraphs are short'), pt('Split paragraphs over 150 words; it makes reading easier, especially on a phone.'), 2)),
    c('media', images.length || i.cover ? 'good' : 'ok', images.length || i.cover ? pt('Has an image') : pt('No image'), pt('Add a cover or an image in the text.'), 2),
  ];

  // Yapay zekâ (GEO): asistanların yazıyı bir soruya yanıt olarak alıntılayabilmesi için. Ağırlıklar küçüktür;
  // kişisel bir yazının her denetime uyması gerekmez.
  const summary = (i.summary ?? '').trim();
  const firstPara = paragraphs.find((p) => !/^#/.test(p) && /\p{L}/u.test(p)) ?? '';
  const firstWords = firstPara ? firstPara.split(' ').length : 0;
  const questions = headings.filter((h) => /[?？]\s*$/.test(h.trim())).length;
  const footnotes = new Set([...i.body.matchAll(/^\[\^([^\]]+)\]:/gm)].map((m) => m[1])).size;
  const sources = external + footnotes;
  const facts = (text.match(/\b\d[\d.,:]*\b/g) ?? []).length;
  const structured = /^\s{0,3}([-*+]|\d+\.)\s+\S/m.test(i.body) || /^\s*\|.+\|\s*$/m.test(i.body);
  const geo: SeoCheck[] = [
    c(
      'geo-summary',
      summary.length >= 80 ? 'good' : summary ? 'ok' : 'bad',
      summary ? pt('Short answer: {summary} characters', { summary: summary.length }) : pt('No short answer'),
      summary ? pt('Extend the short answer to two or three sentences: first the conclusion, then an important detail.') : pt('Write a “Short answer” in the Search tab: these two or three sentences are what assistants use most when they quote the post.'),
      3,
    ),
    ...when(words >= 150, () => c(
      'geo-intro',
      firstWords >= 15 && firstWords <= 80 ? 'good' : 'ok',
      pt('Opening paragraph: {firstWords} words', { firstWords }),
      firstWords > 80 ? pt('Shorten the first paragraph: put the main idea in the first two sentences, because assistants and readers read it first.') : pt('Open the post with a paragraph that states the topic directly.'),
      2,
    )),
    c(
      'geo-sources',
      sources >= 2 ? 'good' : sources === 1 || words < 300 ? 'ok' : 'bad',
      sources ? pt('{sources} {sources|source|sources} (external links or footnotes)', { sources }) : pt('No sources given'),
      pt('Add a link or footnote for where the information comes from: assistants trust sourced text more.'),
      2,
    ),
    ...when(words >= 300 || questions > 0, () => c('geo-questions', questions > 0 ? 'good' : 'ok', questions ? pt('{questions} {questions|heading|headings} phrased as a question', { questions }) : pt('No heading phrased as a question'), pt('Write one of the headings as a question a reader would ask (“How does … work?”); assistants match the question with the answer below it.'), 1)),
    ...when(words >= 150 || facts >= 3, () => c('geo-facts', facts >= 3 ? 'good' : 'ok', pt('Concrete facts: {facts} numbers or dates', { facts }), pt('Details that can be verified, such as numbers, dates and names, make the post quotable.'), 1)),
    ...when(words >= 500 || structured, () => c('geo-structure', structured ? 'good' : 'ok', structured ? pt('Has a list or table') : pt('No list or table'), pt('Give steps, options or comparisons as a list or table; they are easy to parse.'), 1)),
  ];

  const socialTitle = titleText;
  const social: SeoCheck[] = [
    c('cover', i.cover ? 'good' : 'ok', i.cover ? pt('Has a cover image') : pt('No cover image'), pt('A share card is generated anyway, but a card with a cover draws more attention on social media.'), 3),
    c('cover-alt', !i.cover ? 'ok' : i.cover.alt.trim() ? 'good' : 'bad', pt('Description of the cover image'), !i.cover ? pt('If you add a cover, also write a short description (alt text).') : pt('Write a short description for the cover; screen readers and the share card use it.'), 2),
    c('social-title', !socialTitle ? 'bad' : socialTitle.length <= 70 ? 'good' : 'ok', pt('Share title: {socialTitle} characters', { socialTitle: socialTitle.length }), !socialTitle ? pt('Write a title; the share card shows it first.') : pt('Facebook and LinkedIn cut titles longer than 70 characters.'), 2),
    c('social-desc', desc.source !== 'auto' && dl <= 200 ? 'good' : 'ok', pt('Share description'), desc.source === 'auto' ? pt('The share card will also show the start of the post; write a short description.') : pt('Anything after 200 characters is cut off on the share card.'), 2),
    c('tags', i.tags.length > 0 ? 'good' : 'ok', i.tags.length ? pt('{n} {n|tag|tags}', { n: i.tags.length }) : pt('No tags'), pt('Add at least one tag: tag pages and related posts are built from them.'), 2),
  ];

  const keep = (list: SeoCheck[]) => (kw ? list : list.filter((x) => !KEYWORD_CHECKS.has(x.id)));
  const groups: SeoGroup[] = [
    { id: 'basic', title: pt('Basic SEO'), checks: keep(basic) },
    { id: 'extra', title: pt('Additional checks'), checks: keep(extra) },
    { id: 'title', title: pt('Title and description'), checks: keep(titleChecks) },
    { id: 'readability', title: pt('Readability'), checks: readability },
    { id: 'geo', title: pt('AI (GEO)'), checks: geo },
    { id: 'social', title: pt('Social media'), checks: social },
  ];
  const all = groups.flatMap((g) => g.checks);
  const total = all.reduce((a, x) => a + x.weight, 0);
  const got = all.reduce((a, x) => a + (x.status === 'good' ? x.weight : x.status === 'ok' ? x.weight / 2 : 0), 0);
  return {
    score: total ? Math.round((got / total) * 100) : 0,
    groups,
    stats: { words, keywordCount, density, titleLength: len, titlePixels, descriptionLength: dl, atesman: rs.atesman },
  };
}

/** Puanın rengi ve etiketi: 80 ve üstü iyi, 50–79 orta, altı zayıf. */
export const scoreTone = (score: number) => (score >= 80 ? 'good' : score >= 50 ? 'ok' : 'bad') as CheckStatus;
export const SCORE_LABEL: Record<CheckStatus, string> = { get good() { return pt('Good'); }, get ok() { return pt('Could be improved'); }, get bad() { return pt('Weak'); } };

/** Kayıt ve liste sayfaları için kısa SEO analizi (yazılardaki odak kelimeli analizin sadesi): sayfanın kendi metni
 *  (kaydın notu, listenin girişi), arama başlığı ve açıklaması, görsel ve okunabilirlik. */
export interface ItemSeoInput {
  kind: 'record' | 'list';
  locale: Locale;
  /** Arama sonucundaki tam başlık (şablon uygulanmış). */
  serpTitle: string;
  description: string;
  /** Açıklama elle mi yazıldı, yoksa metnin başından mı üretiliyor. */
  customDescription: boolean;
  /** Kaydın notu ya da listenin giriş metni (Markdown). */
  text: string;
  image: boolean;
  /** Listedeki öğe sayısı. */
  items?: number;
  noindex: boolean;
}

export function analyzeItemSeo(i: ItemSeoInput): SeoReport {
  const c = (id: string, status: CheckStatus, label: string, hint: string | undefined, weight: number): SeoCheck => ({ id, status, label, hint: status === 'good' ? undefined : hint, weight });
  const text = plainText(i.text);
  const words = countWords(text);
  const len = i.serpTitle.length;
  const dl = i.description.length;
  const checks: SeoCheck[] = [];
  if (i.kind === 'record') {
    checks.push(c('note', words >= 50 ? 'good' : words > 0 ? 'ok' : 'bad', words ? pt('Note: {words} {words|word|words}', { words }) : pt('No note'),
      words ? pt('A few more sentences: an entry page with a note over 50 words becomes content of its own in search.') : pt('An entry without a note counts as “thin content” and is kept out of the index by the rule under SEO → Indexing. Write a short note.'), 6));
  } else {
    checks.push(c('intro', words >= 30 ? 'good' : words > 0 ? 'ok' : 'bad', words ? pt('Introduction: {words} {words|word|words}', { words }) : pt('No introduction'), pt('Write a few sentences on what the list ranks and why; search engines learn the page’s topic from them.'), 5));
    checks.push(c('items', (i.items ?? 0) >= 5 ? 'good' : (i.items ?? 0) >= 3 ? 'ok' : 'bad', pt('{v1} {v1|item|items}', { v1: i.items ?? 0 }), pt('A list with fewer than three items is weak; at least five are recommended.'), 3));
  }
  checks.push(
    c('title-length', len >= 30 && len <= TITLE_MAX ? 'good' : len > 70 || len < 15 ? 'bad' : 'ok', pt('Title length: {len} characters', { len }),
      len > TITLE_MAX ? pt('The title will be cut off in search results; write a shorter search title.') : pt('The title is short; you can add a detail about the work or topic to the search title.'), 4),
    c('desc', i.customDescription ? (dl >= 50 && dl <= DESC_MAX ? 'good' : 'ok') : dl >= 50 ? 'ok' : 'bad',
      i.customDescription ? pt('Description: {dl} characters', { dl }) : dl ? pt('The description is generated from the start of the text') : pt('No description'),
      i.customDescription ? pt('Between {DESC_MIN} and {DESC_MAX} characters is best.', { DESC_MIN, DESC_MAX }) : pt('Write a search description; this text affects the click-through rate most.'), 4),
    c('image', i.image ? 'good' : 'ok', i.image ? pt('Has an image') : pt('No image'), i.kind === 'record' ? pt('Add a cover or poster: it is used on the entry card, when sharing and in Google Images.') : pt('With entries that have covers, the list’s share card has images too.'), 2),
  );
  if (words >= 100) {
    const rs = readabilityStats(text, i.locale);
    checks.push(c('sentences', rs.longShare <= 0.25 ? 'good' : 'ok', pt('Long sentences: {v1}%', { v1: Math.round(rs.longShare * 100) }), pt('Split sentences longer than {LONG_SENTENCE} words.', { LONG_SENTENCE }), 2));
  }
  if (i.noindex) checks.unshift(c('noindex', 'ok', pt('Not shown in search engines'), pt('The page is noindex: the score is for information.'), 0));
  const total = checks.reduce((a, x) => a + x.weight, 0);
  const got = checks.reduce((a, x) => a + (x.status === 'good' ? x.weight : x.status === 'ok' ? x.weight / 2 : 0), 0);
  return {
    score: Math.round((got / total) * 100),
    groups: [{ id: 'basic', title: pt('Page'), checks }],
    stats: { words, keywordCount: 0, density: 0, titleLength: len, titlePixels: null, descriptionLength: dl, atesman: null },
  };
}
