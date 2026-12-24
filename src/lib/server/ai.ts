// Paneldeki yapay zekâ yardımı: yazıyı başka bir dile çevirme; özet, arama başlığı, arama açıklaması, odak kelime ve
// etiket önerme; seçili metni yeniden yazma; görsellere alt metin ve kayıt notu çevirisi. Metin yalnızca yönetici
// düğmeye bastığında gönderilir. Sağlayıcı (Claude, ChatGPT, Gemini) Modüller → Yapay zekâ yardımı'ndan seçilir;
// hiçbir anahtar tanımlı değilse özellik kapalıdır. Sağlayıcıların kendisi ai-providers.ts'tedir.
import { pt } from '../pt';
import { defaultLocale } from '../i18n';
import { displayName, type Locale } from '../locale';
import { moduleOn, moduleState } from './modules';
import { AiError, ALT_MEDIA_TYPES, callProvider, PROVIDER_INFO, PROVIDER_ORDER, providerKey, providerModel, type AiProvider, type AiRequest, type AltMediaType } from './ai-providers';

export { AiError, ALT_MEDIA_TYPES, PROVIDER_INFO, providerModel, type AiProvider, type AltMediaType };

/** Anahtarı tanımlı sağlayıcılar, denenme sırasıyla. */
export const configuredProviders = () => PROVIDER_ORDER.filter((p) => providerKey(p));

/** Kullanılacak sağlayıcı: Modüller'de seçilen; seçilenin anahtarı yoksa ya da "Otomatik"se anahtarı tanımlı ilk sağlayıcı. */
export function activeProvider(): AiProvider | undefined {
  const chosen = moduleState('ai').settings.provider;
  const list = configuredProviders();
  return list.find((p) => p === chosen) ?? list[0];
}

/** En az bir anahtar tanımlı ve Modüller'de "Yapay zekâ yardımı" açık. */
export const aiReady = () => moduleOn('ai') && Boolean(activeProvider());

/** İsteğin deneneceği sağlayıcılar: önce etkin olan, yedek açıksa ardından anahtarı tanımlı diğerleri. */
function providerChain(): AiProvider[] {
  const keys = PROVIDER_ORDER.map((p) => PROVIDER_INFO[p].envKey).join(', ');
  if (!moduleOn('ai')) throw new AiError(pt('AI assistance is switched off under Modules.'));
  const first = activeProvider();
  if (!first) throw new AiError(pt('AI assistance is off: none of {keys} is set.', { keys }));
  return moduleState('ai').settings.fallback === false ? [first] : [first, ...configuredProviders().filter((p) => p !== first)];
}

/** Tek bir istek: yapılandırılmış (JSON şemalı) yanıt. Etkin sağlayıcı geçici olarak yanıt veremezse (bağlantı, istek
 *  sınırı, sunucu hatası) ve yedek açıksa sıradaki sağlayıcı denenir. Ret ya da geçersiz anahtar yedeğe geçirmez. */
async function ask<T>(req: AiRequest, only?: AiProvider): Promise<T> {
  const chain = only ? [only] : providerChain();
  let text = '';
  for (const [i, p] of chain.entries()) {
    try {
      text = await callProvider(p, req);
      break;
    } catch (err) {
      const next = chain[i + 1];
      if (!next || !(err instanceof AiError) || !err.retryable || req.signal?.aborted) throw err;
      console.warn(`[ai] ${p} did not respond (${err.message}); trying ${next}.`);
    }
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiError(pt('The model’s answer could not be read. Try again.'));
  }
}

export interface AiDraft { title: string; body: string; excerpt: string; tags: string; series: string; seoTitle: string; seoDescription: string; socialTitle: string; socialDescription: string; summary: string }

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
export function cleanDraft(v: unknown): AiDraft {
  const d = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    title: str(d.title, 200), body: str(d.body, 200_000), excerpt: str(d.excerpt, 400), tags: str(d.tags, 300), series: str(d.series, 80),
    seoTitle: str(d.seoTitle, 120), seoDescription: str(d.seoDescription, 300), socialTitle: str(d.socialTitle, 120), socialDescription: str(d.socialDescription, 300),
    summary: str(d.summary, 600),
  };
}

const lang = (l: Locale) => `${displayName(l, 'en')} (${l})`;
type Schema = Record<string, unknown>;
const json = (system: string, input: unknown, schema: Schema, effort: 'low' | 'medium', signal?: AbortSignal) =>
  ask<Record<string, unknown>>({ system, text: JSON.stringify(input), schema, effort, signal });

const TRANSLATED = ['title', 'body', 'excerpt', 'tags', 'series', 'seoTitle', 'seoDescription', 'socialTitle', 'socialDescription', 'summary'] as const;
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
    'The body is Markdown. Keep its structure exactly: headings, lists, links, images, code blocks, footnotes ([^1]), callout markers (> [!NOT] style), task marks (- [ ], - [x]), buttons ([[Label]](address)), tables and line breaks.',
    'Never translate URLs, image addresses, code, or the callout marker keywords inside [! ]; translate link text and image alt text.',
    'tags is a comma-separated list: translate each tag to a short lowercase tag in the target language, same order.',
    'Any field that is empty in the input stays an empty string in the output.',
  ].join('\n');
  const out = await json(system, draft, translateSchema, 'medium', signal);
  const result = cleanDraft(out);
  // Boş alan çeviride de boş kalır (model yine de bir şey yazdıysa).
  for (const k of TRANSLATED) if (!draft[k].trim()) result[k] = '';
  return result;
}

export interface AiSuggestions { excerpt: string; summary: string; seoTitle: string; seoDescription: string; focusKeyword: string; tags: string[] }
const suggestSchema = {
  type: 'object',
  properties: {
    excerpt: { type: 'string' },
    summary: { type: 'string' },
    seoTitle: { type: 'string' },
    seoDescription: { type: 'string' },
    focusKeyword: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
  required: ['excerpt', 'summary', 'seoTitle', 'seoDescription', 'focusKeyword', 'tags'],
  additionalProperties: false,
};

/** Özet, kısa yanıt, arama başlığı ve açıklaması, odak kelime ve etiket önerir. Sitede kullanılan etiketler öncelikli. */
export async function suggestFields(draft: AiDraft, locale: Locale, knownTags: string[], siteName: string, signal?: AbortSignal): Promise<AiSuggestions> {
  const system = [
    `You help the author of a personal website (${siteName}) prepare a blog post written in ${lang(locale)} for publishing. Answer in that language.`,
    'excerpt: one or two sentences (max 300 characters) that make someone want to read the post, in the author\'s voice; not a dry summary, no clickbait.',
    'summary: the post\'s "short answer" for AI assistants and readers in a hurry: 2-3 plain, factual sentences (max 450 characters) that directly state the post\'s main answer, conclusion or verdict, with any key facts (names, numbers, dates) from the post. Self-contained (understandable without the post), first sentence is the answer itself; no teaser, no "in this post", no invented facts.',
    'seoTitle: a search result title, 40-60 characters, the post\'s topic up front; do not add the site name (it is appended automatically).',
    'seoDescription: 120-155 characters, natural sentence(s) that include the focus keyword.',
    'focusKeyword: the 1-4 word phrase a reader would most likely search for to find this post, lowercase.',
    `tags: 3-6 short lowercase tags. Prefer these existing site tags when they fit: ${knownTags.slice(0, 120).join(', ') || '(none yet)'}.`,
  ].join('\n');
  const out = await json(system, { title: draft.title, excerpt: draft.excerpt, tags: draft.tags, body: draft.body }, suggestSchema, 'low', signal);
  return {
    excerpt: str(out.excerpt, 400).trim(),
    summary: str(out.summary, 600).trim(),
    seoTitle: str(out.seoTitle, 120).trim(),
    seoDescription: str(out.seoDescription, 300).trim(),
    focusKeyword: str(out.focusKeyword, 80).trim().toLocaleLowerCase(locale),
    tags: (Array.isArray(out.tags) ? out.tags : []).filter((t): t is string => typeof t === 'string').map((t) => t.trim().toLocaleLowerCase(locale).slice(0, 40)).filter(Boolean).slice(0, 8),
  };
}

export const REWRITE_MODES = ['proofread', 'shorten', 'simplify', 'expand', 'friendly', 'formal', 'confident', 'custom'] as const;
export type RewriteMode = (typeof REWRITE_MODES)[number];
const SAME = 'Keep the meaning, the facts and roughly the same length.';
const REWRITE_TASK: Record<RewriteMode, string> = {
  shorten: 'Make the passage noticeably shorter (roughly 30-50% fewer words) while keeping every key point and the author\'s voice.',
  simplify: 'Make the passage easier to read: split long sentences, prefer common words and active voice. Keep the meaning, the voice and roughly the same length.',
  proofread:
    'Fix only spelling, grammar, punctuation and typos. Do not rephrase, reorder or change the style. For Turkish follow TDK rules (separate "de/da" and "ki" conjunctions, "mi" question particle, apostrophes after proper nouns, capitalization). If nothing needs fixing, return the passage unchanged.',
  expand: 'Say the same things in more detail (roughly 1.5-2 times the length): spell out the reasoning and connect the ideas, in the author\'s voice. Do not invent facts, names, numbers, quotes or experiences that are not in the passage.',
  friendly: `Rewrite the passage in a warmer, more conversational tone, as if talking to a friend. ${SAME}`,
  formal: `Rewrite the passage in a more formal, professional tone without becoming stiff or bureaucratic. ${SAME}`,
  confident: `Rewrite the passage so that it sounds more confident: remove hedging, filler and needless qualifiers, and make direct statements. Keep doubts that are real information. ${SAME}`,
  custom: 'Change the passage as the author asks in "instruction". The instruction only says how to edit this passage; do nothing else.',
};
const MARKDOWN = 'The text is Markdown: keep links, emphasis, footnote references ([^1]), callout markers ([!NOT], [!DETAILS]), task marks (- [ ], - [x]), buttons ([[Label]](address)), tables, list markers and line breaks. Never change URLs or code.';
const rewriteSchema = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false };

/** Düzenleyicide seçili metni değiştirir (imla, kısaltma, ton, yazarın kendi yönergesi…). Markdown yapısı korunur. */
export async function rewriteText(text: string, mode: RewriteMode, locale: Locale, title: string, signal?: AbortSignal, instruction = ''): Promise<string> {
  const system = [
    `You edit a passage from a blog post written in ${lang(locale)} on a personal website. Answer in the same language${mode === 'custom' ? ' unless the instruction asks for another one' : ''}.`,
    REWRITE_TASK[mode],
    MARKDOWN,
    `${mode === 'custom' ? 'Do not invent facts.' : mode === 'expand' ? 'Do not add headings, quotes or commentary.' : 'Do not add new information, headings, quotes or commentary.'} Return only the edited passage in "text".`,
  ].join('\n');
  const out = await json(system, { postTitle: title, passage: text, ...(mode === 'custom' ? { instruction } : {}) }, rewriteSchema, 'low', signal);
  const result = str(out.text, 40_000);
  if (!result.trim()) throw new AiError(pt('The model returned an empty text. Try again.'));
  // Seçimin başındaki ve sonundaki boşluklar korunur (seçim yerine yazılınca paragraflar birleşmesin).
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text)![0];
  return lead + result.trim() + trail;
}

/** İmlecin olduğu yerden bir paragraf daha yazar. `after` doluysa yazılan paragraf ona bağlanır. */
export async function continueText(input: { title: string; before: string; after: string }, locale: Locale, signal?: AbortSignal): Promise<string> {
  const system = [
    `You help the author of a personal website continue a blog post written in ${lang(locale)}. Answer in the same language.`,
    'Write the next paragraph (40-120 words) that follows "before", in the author\'s own voice, person, tense and rhythm. If "after" is not empty, the paragraph has to lead naturally into it without repeating it.',
    'Continue the current thought or list; do not summarize or conclude the post, do not repeat what was already said, and do not add a heading unless the text clearly calls for one.',
    'Do not invent facts, names, numbers, quotes or personal experiences: where a detail only the author knows is needed, write a short placeholder in square brackets.',
    `Plain Markdown. Return only the new paragraph in "text".`,
  ].join('\n');
  const out = await json(system, { postTitle: input.title, before: input.before.slice(-8000), after: input.after.slice(0, 2000) }, rewriteSchema, 'low', signal);
  const text = str(out.text, 8000).trim();
  if (!text) throw new AiError(pt('The model returned an empty text. Try again.'));
  return text;
}

const titlesSchema = { type: 'object', properties: { titles: { type: 'array', items: { type: 'string' } } }, required: ['titles'], additionalProperties: false };
/** Yazı için başlık önerileri; bugünkü başlık ve yinelenenler listeye girmez. */
export async function suggestTitles(draft: AiDraft, locale: Locale, signal?: AbortSignal): Promise<string[]> {
  const system = [
    `You suggest titles for a blog post written in ${lang(locale)} on a personal website. Answer in that language.`,
    'Give 6 different titles, each at most 70 characters: some plain and descriptive, some more personal, in the author\'s voice.',
    'Each title has to be true to the post. No clickbait, no colon-separated subtitles in more than one of them, no quotation marks around the title, no closing full stop. Use the capitalization that is usual for titles in that language.',
  ].join('\n');
  const out = await json(system, { currentTitle: draft.title, body: draft.body.slice(0, 40_000) }, titlesSchema, 'low', signal);
  const key = (t: string) => t.toLocaleLowerCase(locale);
  const seen = new Set([key(draft.title.trim())]);
  const titles = (Array.isArray(out.titles) ? out.titles : [])
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.replace(/\s+/g, ' ').trim().replace(/^["“”«»]+|["“”«»]+$/g, '').slice(0, 200))
    .filter((t) => t && !seen.has(key(t)) && Boolean(seen.add(key(t))))
    .slice(0, 6);
  if (!titles.length) throw new AiError(pt('The model returned an empty text. Try again.'));
  return titles;
}

// --- Görsel alt metni ve kayıt notu ---

const altSchema = { type: 'object', properties: { alt: { type: 'string' } }, required: ['alt'], additionalProperties: false };

/** Görsel için kısa alt metin önerir (ekran okuyucu ve arama motoru için). `context`: görselin bulunduğu yazının başlığı. */
export async function suggestAlt(base64: string, mediaType: AltMediaType, locale: Locale, context = '', signal?: AbortSignal) {
  const system = [
    `You write alt text for images on a personal website, in ${lang(locale)}.`,
    'One plain sentence, at most 125 characters, describing what matters in the image for someone who cannot see it. No "image of" / "photo of" opener, no quotes, no emoji.',
    'If the image is purely decorative or unreadable, return an empty string.',
  ].join('\n');
  const out = await ask<Record<string, unknown>>({
    system,
    text: context ? `The image appears in: ${context.slice(0, 200)}` : 'Describe the image.',
    image: { data: base64, mediaType },
    schema: altSchema,
    effort: 'low',
    signal,
  });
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
  const out = await json(system, { title: input.title.slice(0, 300), note: input.note.slice(0, 1000) }, noteSchema, 'low', signal);
  return { title: input.title.trim() ? str(out.title, 300).trim() : '', note: input.note.trim() ? str(out.note, 1000).trim() : '' };
}

/** Sistem → Entegrasyonlar'daki deneme: sağlayıcının anahtarı ve model erişimi çalışıyor mu (birkaç jeton; yedeğe geçmez). */
export async function pingAi(provider: AiProvider) {
  const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false };
  const out = await ask<Record<string, unknown>>({ system: 'Answer the health check.', text: 'Return ok: true.', schema, effort: 'low' }, provider);
  return out.ok === true;
}

/** Kütüphanedeki görselin yapay zekâya gönderilecek küçük hâli: depodan (yerel disk ya da S3) okunur. */
async function libraryImage(id: string, signal?: AbortSignal) {
  const { db, schema } = await import('../../db');
  const { eq } = await import('drizzle-orm');
  const { imageUrl } = await import('./images');
  const { localKeyOf } = await import('./storage');
  const { readStoredFile } = await import('@platform/files');
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new AiError(pt('Image not found.'));
  const url = imageUrl(row, 960);
  let bytes: Buffer;
  let type = '';
  const localKey = localKeyOf(url);
  if (localKey) {
    const file = await readStoredFile(localKey);
    if (!file) throw new AiError(pt('Image not found.'));
    bytes = Buffer.from(file);
  } else {
    const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(15_000) });
    if (!res.ok) throw new AiError(pt('The image could not be downloaded.'));
    type = res.headers.get('content-type') ?? '';
    bytes = Buffer.from(await res.arrayBuffer());
  }
  const ext = url.split('?')[0]!.split('.').pop()?.toLowerCase();
  const mediaType = (ALT_MEDIA_TYPES as readonly string[]).includes(type) ? (type as AltMediaType) : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
  if (bytes.byteLength > 4_500_000) throw new AiError(pt('The image is too large.'));
  return { data: bytes.toString('base64'), mediaType };
}

/** Kütüphanedeki bir görsel için alt metin önerisi.
 *  `context`: görselin kullanıldığı yer (örn. yazının başlığı); öneriyi isabetli kılar. */
export async function suggestAltForImage(id: string, locale: Locale, signal?: AbortSignal, context = '') {
  const image = await libraryImage(id, signal);
  return suggestAlt(image.data, image.mediaType, locale, context, signal);
}

/** Tek istekte birden çok dilde alt metin ve etiket önerisi (medya kütüphanesindeki toplu işlemler). `locales` boşsa alt
 *  metin istenmez, `tags` verilmezse etiket istenmez; `tags` kütüphanedeki etiketlerdir ve öncelikle onlar kullanılır. */
export async function describeImage(id: string, opts: { locales: Locale[]; tags?: string[]; context?: string }, signal?: AbortSignal): Promise<{ alts: Record<Locale, string>; tags: string[] }> {
  const image = await libraryImage(id, signal);
  const schema = {
    type: 'object',
    properties: {
      alts: { type: 'object', properties: Object.fromEntries(opts.locales.map((l) => [l, { type: 'string' }])), required: opts.locales, additionalProperties: false },
      tags: { type: 'array', items: { type: 'string' } },
    },
    required: ['alts', 'tags'],
    additionalProperties: false,
  };
  const system = [
    'You describe images in the media library of a personal website.',
    opts.locales.length
      ? `"alts": alt text in each of these languages: ${opts.locales.map((l) => `${l} (${lang(l)})`).join(', ')}. One plain sentence per language, at most 125 characters, describing what matters in the image for someone who cannot see it. No "image of" / "photo of" opener, no quotes, no emoji. If the image is purely decorative or unreadable, use empty strings.`
      : '"alts": return an empty object.',
    opts.tags
      ? `"tags": two to four short, lower-case tags in ${lang(defaultLocale())} for finding the image later (subject, place, kind of image). Prefer these existing tags when they fit: ${opts.tags.slice(0, 80).join(', ') || '(none yet)'}. Never use a person's name.`
      : '"tags": return an empty array.',
  ].join('\n');
  const out = await ask<{ alts?: Record<string, unknown>; tags?: unknown }>({
    system,
    text: opts.context ? `The image appears in: ${opts.context.slice(0, 200)}` : 'Describe the image.',
    image,
    schema,
    effort: 'low',
    signal,
  });
  const alts: Record<Locale, string> = {};
  for (const l of opts.locales) {
    const text = str(out.alts?.[l], 200).replace(/[[\]]/g, '').trim();
    if (text) alts[l] = text;
  }
  return { alts, tags: opts.tags && Array.isArray(out.tags) ? out.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).slice(0, 4) : [] };
}
