// Yazı için SEO analizi (Rank Math'in denetimlerine benzer): odak anahtar kelime, başlık, açıklama, adres,
// içerik ve paylaşım kartı. Sunucuya bağımlı değildir: düzenleyicide canlı, yazı listesinde sunucuda çalışır.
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
export interface SeoGroup { id: 'basic' | 'extra' | 'title' | 'readability' | 'social'; title: string; checks: SeoCheck[] }
export interface SeoReport {
  score: number;
  groups: SeoGroup[];
  stats: { words: number; keywordCount: number; density: number; titleLength: number; titlePixels: number | null; descriptionLength: number };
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
  renderTitle(i.titleTemplate || '%title% %sep% %site%', { title: i.seoTitle.trim() || i.title.trim() || 'Başlıksız', site: i.siteName }, i.separator || '—');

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
  const noKw = 'Önce odak anahtar kelimeyi yazın.';

  const text = plainText(i.body);
  const words = text ? text.split(' ').length : 0;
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

  const basic: SeoCheck[] = [
    c('kw-set', kw ? 'good' : 'bad', kw ? `Odak anahtar kelime: “${keywords[0]}”` : 'Odak anahtar kelime yok', 'Yazının hangi aramada bulunmasını istediğinizi bir ya da birkaç kelimeyle yazın.', 6),
    c('kw-title', has(titleText) ? 'good' : 'bad', 'Anahtar kelime arama başlığında', kw ? 'Arama başlığına (ya da başlığa) anahtar kelimeyi ekleyin.' : noKw, 10),
    c('kw-desc', has(desc.text) ? 'good' : 'bad', 'Anahtar kelime arama açıklamasında', kw ? 'Açıklamada anahtar kelime geçsin; Google onu kalın gösterir.' : noKw, 8),
    c('kw-url', kw && slugify(i.slug).includes(slugify(kw)) ? 'good' : 'bad', 'Anahtar kelime adreste', kw ? `Adrese “${slugify(kw)}” ekleyin. Yayındaki yazının adresi değişirse eski adres yönlendirilir.` : noKw, 6),
    c('kw-start', has(firstPart) ? 'good' : 'bad', 'Anahtar kelime yazının başında', kw ? 'İlk paragrafta (metnin ilk %10’unda) anahtar kelimeyi kullanın.' : noKw, 6),
    c('kw-content', keywordCount > 0 ? 'good' : 'bad', 'Anahtar kelime metinde geçiyor', kw ? 'Metinde anahtar kelime hiç geçmiyor.' : noKw, 6),
    c(
      'length',
      words >= 600 ? 'good' : words >= 300 ? 'ok' : 'bad',
      `İçerik uzunluğu: ${words} kelime`,
      words >= 300 ? '600 kelime ve üzeri yazılar aramada daha güçlüdür.' : '300 kelimenin altındaki yazılar “zayıf içerik” sayılabilir.',
      6,
    ),
  ];

  const sameKw = (i.usedElsewhere ?? []).filter(Boolean);
  const extra: SeoCheck[] = [
    c('kw-headings', headings.some((h) => has(h)) ? 'good' : headings.length ? 'ok' : 'bad', 'Anahtar kelime ara başlıklarda', kw ? (headings.length ? 'Ara başlıklardan (H2, H3) birinde anahtar kelimeyi kullanın.' : 'Metne anahtar kelimeyi içeren bir ara başlık ekleyin.') : noKw, 4),
    c(
      'kw-alt',
      [...images.map((x) => x.alt), i.cover?.alt ?? ''].some((a) => has(a)) ? 'good' : images.length || i.cover ? 'ok' : 'bad',
      'Anahtar kelime görsel açıklamasında',
      kw ? (images.length || i.cover ? 'Kapak ya da yazıdaki bir görselin alt metninde anahtar kelime geçsin.' : 'Yazıya alt metni anahtar kelimeyi içeren bir görsel ekleyin.') : noKw,
      3,
    ),
    c(
      'density',
      !kw || keywordCount === 0 ? 'bad' : density > 2.5 ? 'ok' : density >= 0.5 ? 'good' : 'ok',
      `Anahtar kelime yoğunluğu: %${density.toLocaleString('tr', { maximumFractionDigits: 2 })} (${keywordCount} kez)`,
      !kw ? noKw : density > 2.5 ? 'Anahtar kelime çok sık geçiyor; doğal olmayan tekrar aramada zarar verebilir (önerilen %0,5–2,5).' : 'Anahtar kelimeyi metinde biraz daha kullanın (önerilen %0,5–2,5).',
      4,
    ),
    c('url-length', i.path.length <= 75 ? 'good' : 'ok', `Adres uzunluğu: ${i.path.length} karakter`, 'Kısa adresler daha kolay paylaşılır; 75 karakterin altında tutun.', 2),
    c('external', external > 0 ? 'good' : 'ok', external ? `${external} dış bağlantı` : 'Dış bağlantı yok', 'Kaynak gösterdiğiniz güvenilir bir siteye bağlantı vermek yazıyı güçlendirir.', 2),
    c('internal', internal > 0 ? 'good' : 'ok', internal ? `${internal} iç bağlantı` : 'İç bağlantı yok', 'Sitedeki başka bir yazıya ya da kayda bağlantı verin; okur sitede kalır, arama motoru sayfaları daha iyi keşfeder.', 3),
    c(
      'kw-unique',
      !kw ? 'bad' : sameKw.length ? 'ok' : 'good',
      sameKw.length ? 'Bu anahtar kelime başka yazıda da var' : 'Anahtar kelime ilk kez kullanılıyor',
      !kw ? noKw : `Aynı kelimeyi hedefleyen yazılar birbiriyle yarışır: ${sameKw.slice(0, 3).join(', ')}.`,
      3,
    ),
  ];

  const kwAt = kw ? fold(titleText, L).indexOf(kw) : -1;
  const len = fullTitle.length;
  const tooWide = titlePixels !== null ? titlePixels > TITLE_PX : len > TITLE_MAX;
  const titleChecks: SeoCheck[] = [
    c('kw-title-start', kwAt >= 0 && kwAt <= fold(titleText, L).length / 2 ? 'good' : kwAt >= 0 ? 'ok' : 'bad', 'Anahtar kelime başlığın başında', kw ? 'Anahtar kelimeyi başlığın ilk yarısına alın.' : noKw, 4),
    c(
      'title-length',
      !tooWide && len >= 30 ? 'good' : len < 30 ? 'ok' : titlePixels !== null ? (titlePixels > TITLE_PX * 1.2 ? 'bad' : 'ok') : len > 70 ? 'bad' : 'ok',
      `Başlık uzunluğu: ${len} karakter${titlePixels !== null ? ` · ${titlePixels} px` : ''}`,
      len < 30 ? 'Başlık kısa; aramada daha çok bilgi verecek biçimde uzatabilirsiniz.' : 'Başlık arama sonucunda kesilecek; kısaltın ya da ayrı bir arama başlığı yazın.',
      5,
    ),
    c('title-number', /\d/.test(titleText) ? 'good' : 'ok', 'Başlıkta sayı', 'İsteğe bağlı: sayı içeren başlıklar (ör. “7 film”) daha çok tıklanır.', 1),
  ];
  const dl = desc.text.length;
  titleChecks.push(
    c(
      'desc-length',
      desc.source === 'auto' ? 'ok' : dl >= DESC_MIN && dl <= DESC_MAX ? 'good' : dl > DESC_MAX ? 'ok' : dl >= 50 ? 'ok' : 'bad',
      desc.source === 'auto' ? 'Açıklama yazının başından üretiliyor' : `Açıklama uzunluğu: ${dl} karakter`,
      desc.source === 'auto' ? 'Arama açıklaması ya da özet yazın; tıklanma oranını en çok bu metin etkiler.' : dl > DESC_MAX ? `${DESC_MAX} karakterden sonrası arama sonucunda kesilir.` : `${DESC_MIN}–${DESC_MAX} karakter arası en iyisidir.`,
      5,
    ),
  );

  const readability: SeoCheck[] = [
    c('headings', words < 300 || headings.length > 0 ? 'good' : 'ok', headings.length ? `${headings.length} ara başlık` : 'Ara başlık yok', 'Uzun metni ara başlıklarla bölün; sitede içindekiler de bunlardan oluşur.', 3),
    c('paragraphs', longParagraphs === 0 ? 'good' : 'ok', longParagraphs ? `${longParagraphs} uzun paragraf` : 'Paragraflar kısa', '150 kelimeyi aşan paragrafları bölün; özellikle telefonda okumayı kolaylaştırır.', 2),
    c('media', images.length || i.cover ? 'good' : 'ok', images.length || i.cover ? 'Görsel var' : 'Görsel yok', 'Bir kapak ya da metin içinde görsel ekleyin.', 2),
  ];

  const socialTitle = titleText;
  const social: SeoCheck[] = [
    c('cover', i.cover ? 'good' : 'ok', i.cover ? 'Kapak görseli var' : 'Kapak görseli yok', 'Paylaşım kartı yine üretilir, ama kapaklı kart sosyal medyada daha çok dikkat çeker.', 3),
    c('cover-alt', !i.cover ? 'ok' : i.cover.alt.trim() ? 'good' : 'bad', 'Kapak görselinin açıklaması', !i.cover ? 'Kapak eklerseniz kısa bir açıklama (alt metin) da yazın.' : 'Kapağa kısa bir açıklama yazın; ekran okuyucular ve paylaşım kartı kullanır.', 2),
    c('social-title', socialTitle.length <= 70 ? 'good' : 'ok', `Paylaşım başlığı: ${socialTitle.length} karakter`, 'Facebook ve LinkedIn 70 karakterden uzun başlıkları keser.', 2),
    c('social-desc', desc.source !== 'auto' && dl <= 200 ? 'good' : 'ok', 'Paylaşım açıklaması', desc.source === 'auto' ? 'Paylaşım kartında da yazının başı görünecek; kısa bir açıklama yazın.' : 'Paylaşım kartında 200 karakterden sonrası kesilir.', 2),
    c('tags', i.tags.length > 0 ? 'good' : 'ok', i.tags.length ? `${i.tags.length} etiket` : 'Etiket yok', 'En az bir etiket ekleyin: etiket sayfaları ve ilgili yazılar bunlardan oluşur.', 2),
  ];

  const groups: SeoGroup[] = [
    { id: 'basic', title: 'Temel SEO', checks: basic },
    { id: 'extra', title: 'Ek denetimler', checks: extra },
    { id: 'title', title: 'Başlık ve açıklama', checks: titleChecks },
    { id: 'readability', title: 'Okunabilirlik', checks: readability },
    { id: 'social', title: 'Sosyal medya', checks: social },
  ];
  const all = groups.flatMap((g) => g.checks);
  const total = all.reduce((a, x) => a + x.weight, 0);
  const got = all.reduce((a, x) => a + (x.status === 'good' ? x.weight : x.status === 'ok' ? x.weight / 2 : 0), 0);
  return {
    score: Math.round((got / total) * 100),
    groups,
    stats: { words, keywordCount, density, titleLength: len, titlePixels, descriptionLength: dl },
  };
}

/** Puanın rengi ve etiketi: 80 ve üstü iyi, 50–79 orta, altı zayıf. */
export const scoreTone = (score: number) => (score >= 80 ? 'good' : score >= 50 ? 'ok' : 'bad') as CheckStatus;
export const SCORE_LABEL: Record<CheckStatus, string> = { good: 'İyi', ok: 'Geliştirilebilir', bad: 'Zayıf' };
