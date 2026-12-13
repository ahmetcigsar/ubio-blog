// Yazı düzenleyicisindeki yapay zekâ yardımı (Claude API): bir dildeki yazıyı başka bir dile çevirme ve
// özet, arama başlığı, arama açıklaması, odak kelime ve etiket önerme. Metin yalnızca yönetici düğmeye
// bastığında gönderilir; anahtar yoksa (ANTHROPIC_API_KEY) özellik kapalıdır.
import { UserError } from './http';
import Anthropic from '@anthropic-ai/sdk';
import { displayName, type Locale } from '../locale';
import { env } from './env';
import { moduleOn } from './modules';

const MODEL = 'claude-opus-5-5';

export class AiError extends UserError {
  constructor(message: string) {
    super(message, 502);
  }
}

/** Anahtar tanımlı ve Modüller'de "Yapay zekâ yardımı" açık. */
export const aiReady = () => Boolean(env.anthropicKey) && moduleOn('ai');

let client: Anthropic | undefined;
const api = () => {
  if (!env.anthropicKey) throw new AiError('Yapay zekâ yardımı kapalı: ANTHROPIC_API_KEY tanımlı değil.');
  if (!moduleOn('ai')) throw new AiError('Yapay zekâ yardımı Modüller’de kapalı.');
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
type UserContent = string | Anthropic.Beta.Messages.BetaContentBlockParam[];
async function ask<T>(system: string, user: UserContent, schema: Record<string, unknown>, effort: 'low' | 'medium', signal?: AbortSignal): Promise<T> {
  let msg;
  try {
    // İstemci vazgeçerse (pencere kapandı, yeni istek) istek de kesilir; yanıtı beklenmeyen üretim ücretlendirilmez.
    msg = await api()
      .beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 64_000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort, format: { type: 'json_schema', schema } },
          system,
          messages: [{ role: 'user', content: user }],
        },
        { signal },
      )
      .finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError || signal?.aborted) throw new AiError('İstek iptal edildi.');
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
export async function translateDraft(draft: AiDraft, from: Locale, to: Locale, signal?: AbortSignal): Promise<AiDraft> {
  const system = [
    `You translate blog posts from ${lang(from)} to ${lang(to)} for a personal website.`,
    'Write the translation as a native speaker would write the post, keeping the author\'s voice, tone and first person; do not add, summarize or explain anything.',
    'The body is Markdown. Keep its structure exactly: headings, lists, links, images, code blocks, footnotes ([^1]), callout markers (> [!NOT] style), tables and line breaks.',
    'Never translate URLs, image addresses, code, or the callout marker keywords inside [! ]; translate link text and image alt text.',
    'tags is a comma-separated list: translate each tag to a short lowercase tag in the target language, same order.',
    'Any field that is empty in the input stays an empty string in the output.',
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify(draft), translateSchema, 'medium', signal);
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
export async function suggestFields(draft: AiDraft, locale: Locale, knownTags: string[], siteName: string, signal?: AbortSignal): Promise<AiSuggestions> {
  const system = [
    `You help the author of a personal website (${siteName}) prepare a blog post written in ${lang(locale)} for publishing. Answer in that language.`,
    'excerpt: one or two sentences (max 300 characters) that make someone want to read the post, in the author\'s voice; not a dry summary, no clickbait.',
    'seoTitle: a search result title, 40-60 characters, the post\'s topic up front; do not add the site name (it is appended automatically).',
    'seoDescription: 120-155 characters, natural sentence(s) that include the focus keyword.',
    'focusKeyword: the 1-4 word phrase a reader would most likely search for to find this post, lowercase.',
    `tags: 3-6 short lowercase tags. Prefer these existing site tags when they fit: ${knownTags.slice(0, 120).join(', ') || '(none yet)'}.`,
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify({ title: draft.title, excerpt: draft.excerpt, tags: draft.tags, body: draft.body }), suggestSchema, 'low', signal);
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
export async function rewriteText(text: string, mode: RewriteMode, locale: Locale, title: string, signal?: AbortSignal): Promise<string> {
  const system = [
    `You edit a passage from a blog post written in ${lang(locale)} on a personal website. Answer in the same language.`,
    REWRITE_TASK[mode],
    'The passage is Markdown: keep links, emphasis, footnote references ([^1]), callout markers, list markers and line breaks. Never change URLs or code.',
    'Do not add new information, headings, quotes or commentary. Return only the edited passage in "text".',
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify({ postTitle: title, passage: text }), rewriteSchema, 'low', signal);
  const result = str(out.text, 40_000);
  if (!result.trim()) throw new AiError('Model boş bir metin döndürdü. Yeniden deneyin.');
  // Seçimin başındaki ve sonundaki boşluklar korunur (seçim yerine yazılınca paragraflar birleşmesin).
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text)![0];
  return lead + result.trim() + trail;
}

// --- Görsel alt metni ve kayıt notu ---

const altSchema = { type: 'object', properties: { alt: { type: 'string' } }, required: ['alt'], additionalProperties: false };
export const ALT_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type AltMediaType = (typeof ALT_MEDIA_TYPES)[number];

/** Görsel için kısa alt metin önerir (ekran okuyucu ve arama motoru için). `context`: görselin bulunduğu yazının başlığı. */
export async function suggestAlt(base64: string, mediaType: AltMediaType, locale: Locale, context = '', signal?: AbortSignal) {
  const system = [
    `You write alt text for images on a personal website, in ${lang(locale)}.`,
    'One plain sentence, at most 125 characters, describing what matters in the image for someone who cannot see it. No "image of" / "photo of" opener, no quotes, no emoji.',
    'If the image is purely decorative or unreadable, return an empty string.',
  ].join('\n');
  const out = await ask<Record<string, unknown>>(
    system,
    [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
      { type: 'text', text: context ? `The image appears in: ${context.slice(0, 200)}` : 'Describe the image.' },
    ],
    altSchema,
    'low',
    signal,
  );
  return str(out.alt, 200).replace(/[[\]]/g, '').trim();
}

const noteSchema = { type: 'object', properties: { title: { type: 'string' }, note: { type: 'string' } }, required: ['title', 'note'], additionalProperties: false };

/** Kaydın başlığını (özgün eser adı değilse) ve kısa notunu başka bir dile çevirir. */
export async function translateNote(input: { title: string; note: string }, from: Locale, to: Locale, signal?: AbortSignal) {
  const system = [
    `You translate a short personal note about a film, book or album from ${lang(from)} to ${lang(to)}, keeping the author's voice and first person.`,
    'title is the work\'s title: return its well-known published title in the target language if one exists, otherwise return it unchanged.',
    'Do not add anything. Empty fields stay empty.',
  ].join('\n');
  const out = await ask<Record<string, unknown>>(system, JSON.stringify({ title: input.title.slice(0, 300), note: input.note.slice(0, 1000) }), noteSchema, 'low', signal);
  return { title: input.title.trim() ? str(out.title, 300).trim() : '', note: input.note.trim() ? str(out.note, 1000).trim() : '' };
}

/** Sistem → Entegrasyonlar'daki deneme: anahtar ve model erişimi çalışıyor mu (birkaç jeton). */
export async function pingAi() {
  const out = await ask<Record<string, unknown>>('Answer the health check.', 'Return ok: true.', { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, 'low');
  return out.ok === true;
}

/** Kütüphanedeki bir görsel için alt metin önerisi: görsel depodan (R2 ya da geliştirmede yerel klasör) okunur.
 *  `context`: görselin kullanıldığı yer (örn. yazının başlığı); öneriyi isabetli kılar. */
export async function suggestAltForImage(id: string, locale: Locale, signal?: AbortSignal, context = '') {
  const { db, schema } = await import('../../db');
  const { eq } = await import('drizzle-orm');
  const { imageUrl } = await import('./images');
  const { DEV_MEDIA_DIR } = await import('./storage');
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new AiError('Görsel bulunamadı.');
  const url = imageUrl(row, 960);
  let bytes: Buffer;
  let type = '';
  if (url.startsWith('/dev-media/')) {
    const { readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    bytes = await readFile(join(DEV_MEDIA_DIR, url.slice('/dev-media/'.length)));
  } else {
    const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(15_000) });
    if (!res.ok) throw new AiError('Görsel indirilemedi.');
    type = res.headers.get('content-type') ?? '';
    bytes = Buffer.from(await res.arrayBuffer());
  }
  const ext = url.split('?')[0]!.split('.').pop()?.toLowerCase();
  const mediaType = (ALT_MEDIA_TYPES as readonly string[]).includes(type) ? (type as AltMediaType) : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
  if (bytes.byteLength > 4_500_000) throw new AiError('Görsel çok büyük.');
  return suggestAlt(bytes.toString('base64'), mediaType, locale, context, signal);
}
