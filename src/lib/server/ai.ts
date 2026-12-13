// Yazı düzenleyicisindeki yapay zekâ yardımı (Claude API): bir dildeki yazıyı başka bir dile çevirme ve
// özet, arama başlığı, arama açıklaması, odak kelime ve etiket önerme. Metin yalnızca yönetici düğmeye
// bastığında gönderilir; anahtar yoksa (ANTHROPIC_API_KEY) özellik kapalıdır.
import Anthropic from '@anthropic-ai/sdk';
import { displayName, type Locale } from '../locale';
import { env } from './env';

const MODEL = 'claude-opus-5-5';

export class AiError extends Error {}

export const aiReady = () => Boolean(env.anthropicKey);

let client: Anthropic | undefined;
const api = () => {
  if (!env.anthropicKey) throw new AiError('Yapay zekâ yardımı kapalı: ANTHROPIC_API_KEY tanımlı değil.');
  return (client ??= new Anthropic({ apiKey: env.anthropicKey }));
};

export interface AiDraft { title: string; body: string; excerpt: string; tags: string; series: string; seoTitle: string; seoDescription: string; socialTitle: string; socialDescription: string }

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
export function cleanDraft(v: unknown): AiDraft {
  const d = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    title: str(d.title, 200), body: str(d.body, 200_000), excerpt: str(d.excerpt, 400), tags: str(d.tags, 300), series: str(d.series, 80),
    seoTitle: str(d.seoTitle, 120), seoDescription: str(d.seoDescription, 300), socialTitle: str(d.socialTitle, 120), socialDescription: str(d.socialDescription, 300),
  };
}

const lang = (l: Locale) => `${displayName(l, 'en')} (${l})`;

/** Tek bir istek: yapılandırılmış (JSON şemalı) yanıt. Uzun gövdeler için akışla alınır ki istek zaman aşımına uğramasın.
 *  Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında önerilen yedek modelle yeniden çalışır. */
async function ask<T>(system: string, user: string, schema: Record<string, unknown>, effort: 'low' | 'medium'): Promise<T> {
  let msg;
  try {
    msg = await api()
      .beta.messages.stream({
        model: MODEL,
        max_tokens: 64_000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort, format: { type: 'json_schema', schema } },
        system,
        messages: [{ role: 'user', content: user }],
      })
      .finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new AiError('Claude API anahtarı geçersiz. ANTHROPIC_API_KEY değerini kontrol edin.');
    if (err instanceof Anthropic.RateLimitError) throw new AiError('Claude API istek sınırına ulaşıldı. Biraz sonra yeniden deneyin.');
    if (err instanceof Anthropic.APIConnectionError) throw new AiError('Claude API’ye bağlanılamadı.');
    if (err instanceof Anthropic.APIError) {
      console.error('[yz]', err.status, err.message);
      throw new AiError('Claude API isteği başarısız oldu.');
    }
    throw err;
  }
  if (msg.stop_reason === 'refusal') throw new AiError('Model bu metni işlemeyi reddetti.');
  if (msg.stop_reason === 'max_tokens') throw new AiError('Metin çok uzun; yanıt yarıda kaldı.');
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiError('Modelin yanıtı okunamadı. Yeniden deneyin.');
  }
}

const TRANSLATED = ['title', 'body', 'excerpt', 'tags', 'series', 'seoTitle', 'seoDescription', 'socialTitle', 'socialDescription'] as const;
const translateSchema = {
  type: 'object',
  properties: Object.fromEntries(TRANSLATED.map((k) => [k, { type: 'string' }])),
  required: [...TRANSLATED],
  additionalProperties: false,
};

/** Yazının bir dildeki bütün alanlarını başka bir dile çevirir. Boş alanlar boş kalır. */
export async function translateDraft(draft: AiDraft, from: Locale, to: Locale): Promise<AiDraft> {
  const system = [
    `You translate blog posts from ${lang(from)} to ${lang(to)} for a personal website.`,
    'Write the translation as a native speaker would write the post, keeping the author\'s voice, tone and first person; do not add, summarize or explain anything.',
    'The body is Markdown. Keep its structure exactly: headings, lists, links, images, code blocks, footnotes ([^1]), callout markers (> [!NOT] style), tables and line breaks.',
    'Never translate URLs, image addresses, code, or the callout marker keywords inside [! ]; translate link text and image alt text.',
    'tags is a comma-separated list: translate each tag to a short lowercase tag in the target language, same order.',
    'Any field that is empty in the input stays an empty string in the output.',
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify(draft), translateSchema, 'medium');
  const result = cleanDraft(out);
  // Boş alan çeviride de boş kalır (model yine de bir şey yazdıysa).
  for (const k of TRANSLATED) if (!draft[k].trim()) result[k] = '';
  return result;
}

export interface AiSuggestions { excerpt: string; seoTitle: string; seoDescription: string; focusKeyword: string; tags: string[] }
const suggestSchema = {
  type: 'object',
  properties: {
    excerpt: { type: 'string' },
    seoTitle: { type: 'string' },
    seoDescription: { type: 'string' },
    focusKeyword: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
  required: ['excerpt', 'seoTitle', 'seoDescription', 'focusKeyword', 'tags'],
  additionalProperties: false,
};

/** Özet, arama başlığı ve açıklaması, odak kelime ve etiket önerir. Sitede kullanılan etiketler öncelikli. */
export async function suggestFields(draft: AiDraft, locale: Locale, knownTags: string[], siteName: string): Promise<AiSuggestions> {
  const system = [
    `You help the author of a personal website (${siteName}) prepare a blog post written in ${lang(locale)} for publishing. Answer in that language.`,
    'excerpt: one or two sentences (max 300 characters) that make someone want to read the post, in the author\'s voice; not a dry summary, no clickbait.',
    'seoTitle: a search result title, 40-60 characters, the post\'s topic up front; do not add the site name (it is appended automatically).',
    'seoDescription: 120-155 characters, natural sentence(s) that include the focus keyword.',
    'focusKeyword: the 1-4 word phrase a reader would most likely search for to find this post, lowercase.',
    `tags: 3-6 short lowercase tags. Prefer these existing site tags when they fit: ${knownTags.slice(0, 120).join(', ') || '(none yet)'}.`,
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify({ title: draft.title, excerpt: draft.excerpt, tags: draft.tags, body: draft.body }), suggestSchema, 'low');
  return {
    excerpt: str(out.excerpt, 400).trim(),
    seoTitle: str(out.seoTitle, 120).trim(),
    seoDescription: str(out.seoDescription, 300).trim(),
    focusKeyword: str(out.focusKeyword, 80).trim().toLocaleLowerCase(locale),
    tags: (Array.isArray(out.tags) ? out.tags : []).filter((t): t is string => typeof t === 'string').map((t) => t.trim().toLocaleLowerCase(locale).slice(0, 40)).filter(Boolean).slice(0, 8),
  };
}

export type RewriteMode = 'shorten' | 'simplify' | 'proofread';
export const REWRITE_MODES: RewriteMode[] = ['shorten', 'simplify', 'proofread'];
const REWRITE_TASK: Record<RewriteMode, string> = {
  shorten: 'Make the passage noticeably shorter (roughly 30-50% fewer words) while keeping every key point and the author\'s voice.',
  simplify: 'Make the passage easier to read: split long sentences, prefer common words and active voice. Keep the meaning, the voice and roughly the same length.',
  proofread:
    'Fix only spelling, grammar, punctuation and typos. Do not rephrase, reorder or change the style. For Turkish follow TDK rules (separate "de/da" and "ki" conjunctions, "mi" question particle, apostrophes after proper nouns, capitalization). If nothing needs fixing, return the passage unchanged.',
};
const rewriteSchema = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false };

/** Düzenleyicide seçili metni kısaltır, sadeleştirir ya da imlasını düzeltir. Markdown yapısı korunur. */
export async function rewriteText(text: string, mode: RewriteMode, locale: Locale, title: string): Promise<string> {
  const system = [
    `You edit a passage from a blog post written in ${lang(locale)} on a personal website. Answer in the same language.`,
    REWRITE_TASK[mode],
    'The passage is Markdown: keep links, emphasis, footnote references ([^1]), callout markers, list markers and line breaks. Never change URLs or code.',
    'Do not add new information, headings, quotes or commentary. Return only the edited passage in "text".',
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify({ postTitle: title, passage: text }), rewriteSchema, 'low');
  const result = str(out.text, 40_000);
  if (!result.trim()) throw new AiError('Model boş bir metin döndürdü. Yeniden deneyin.');
  // Seçimin başındaki ve sonundaki boşluklar korunur (seçim yerine yazılınca paragraflar birleşmesin).
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text)![0];
  return lead + result.trim() + trail;
}
