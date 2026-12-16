// Yapay zekâ sağlayıcıları: Claude (Anthropic), ChatGPT (OpenAI) ve Gemini (Google). Hepsi aynı işi yapar:
// bir sistem metni ve kullanıcı girdisi (isteğe bağlı tek görselle) alır, JSON şemasına uyan yanıtın metnini döndürür.
// Yanıtlar akışla alınır ki uzun çeviriler zaman aşımına uğramasın; istemci vazgeçerse istek de kesilir.
// Görevler (çeviri, öneri, alt metin…) ve sağlayıcı seçimi ai.ts'tedir.
import { pt } from '../pt';
import Anthropic from '@anthropic-ai/sdk';
import { UserError } from './http';
import { keyOf, type KeyName } from './keys';

export type AiProvider = 'claude' | 'openai' | 'gemini';
/** Otomatik seçimde ve yedeğe geçişte denenme sırası. */
export const PROVIDER_ORDER: AiProvider[] = ['claude', 'openai', 'gemini'];

const DEFAULT_MODEL: Record<AiProvider, string> = { claude: 'claude-opus-5-5', openai: 'gpt-6.3-astra', gemini: 'gemini-4-hydrogen' };
export const PROVIDER_INFO: Record<AiProvider, { label: string; envKey: KeyName; envModel: KeyName }> = {
  claude: { label: 'Claude', envKey: 'ANTHROPIC_API_KEY', envModel: 'ANTHROPIC_MODEL' },
  openai: { label: 'ChatGPT', envKey: 'OPENAI_API_KEY', envModel: 'OPENAI_MODEL' },
  gemini: { label: 'Gemini', envKey: 'GEMINI_API_KEY', envModel: 'GEMINI_MODEL' },
};

export const providerKey = (p: AiProvider) => keyOf(PROVIDER_INFO[p].envKey);
export const providerModel = (p: AiProvider) => keyOf(PROVIDER_INFO[p].envModel) ?? DEFAULT_MODEL[p];

export class AiError extends UserError {
  /** Sağlayıcı geçici olarak yanıt veremedi (bağlantı, istek sınırı, sunucu hatası): yedek sağlayıcı denenebilir. */
  readonly retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message, 502);
    this.retryable = retryable;
  }
}

export const ALT_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type AltMediaType = (typeof ALT_MEDIA_TYPES)[number];

export interface AiRequest {
  system: string;
  text: string;
  image?: { data: string; mediaType: AltMediaType };
  schema: Record<string, unknown>;
  effort: 'low' | 'medium';
  signal?: AbortSignal;
}

const MAX_TOKENS = 64_000;
const aborted = () => new AiError(pt('The request was cancelled.'));
const tooLong = () => new AiError(pt('The text is too long; the answer was cut short.'));
const refused = () => new AiError(pt('The model declined to process this text.'));

/** Sağlayıcıya göre isteği gönderir, yanıtın (JSON) metnini döndürür. */
export function callProvider(p: AiProvider, req: AiRequest): Promise<string> {
  if (!providerKey(p)) throw new AiError(pt('{name} has no key yet. Add it under System → Integrations.', { name: PROVIDER_INFO[p].label }));
  return { claude: callClaude, openai: callOpenAI, gemini: callGemini }[p](req);
}

// --- Claude ---

let claude: { key: string | undefined; client: Anthropic } | undefined;

async function callClaude({ system, text, image, schema, effort, signal }: AiRequest) {
  // Anahtar panelden değişebilir: istemci anahtarıyla birlikte saklanır.
  const key = providerKey('claude');
  if (claude?.key !== key || !claude) claude = { key, client: new Anthropic({ apiKey: key }) };
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [
    ...(image ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: image.mediaType, data: image.data } }] : []),
    { type: 'text', text },
  ];
  let msg;
  try {
    // Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında önerilen yedek modelle yeniden çalışır.
    msg = await claude.client.beta.messages
      .stream(
        {
          model: providerModel('claude'),
          max_tokens: MAX_TOKENS,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort, format: { type: 'json_schema', schema } },
          system,
          messages: [{ role: 'user', content }],
        },
        { signal },
      )
      .finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError || signal?.aborted) throw aborted();
    if (err instanceof Anthropic.AuthenticationError) throw new AiError(pt('The Claude API key is not valid. Check ANTHROPIC_API_KEY.'));
    if (err instanceof Anthropic.RateLimitError) throw new AiError(pt('The Claude rate limit was reached. Try again shortly.'), true);
    if (err instanceof Anthropic.APIConnectionError) throw new AiError(pt('Could not connect to the Claude API.'), true);
    if (err instanceof Anthropic.APIError) {
      console.error('[yz] claude', err.status, err.message);
      throw new AiError(pt('The Claude request failed.'), (err.status ?? 500) >= 500);
    }
    throw err;
  }
  if (msg.stop_reason === 'refusal') throw refused();
  if (msg.stop_reason === 'max_tokens') throw tooLong();
  return msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
}

// --- Ortak: HTTP isteği ve sunucu olay akışı (SSE) ---

async function post(p: AiProvider, url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
  const label = PROVIDER_INFO[p].label;
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  } catch (err) {
    if (signal?.aborted) throw aborted();
    console.error('[yz]', p, err);
    throw new AiError(pt('Could not connect to the {label} API.', { label }), true);
  }
  if (res.ok && res.body) return res;
  const detail = await res.text().catch(() => '');
  const invalidKey = res.status === 401 || res.status === 403 || /API_KEY_INVALID|invalid api key|incorrect api key/i.test(detail);
  if (invalidKey) throw new AiError(pt('The {label} API key is not valid. Check {envKey}.', { label, envKey: PROVIDER_INFO[p].envKey }));
  if (res.status === 429) throw new AiError(pt('The {label} rate limit was reached. Try again shortly.', { label }), true);
  console.error('[yz]', p, res.status, detail.slice(0, 500));
  if (res.status === 404) throw new AiError(pt('{label} model not found ({p}). Check {envModel}.', { label, p: providerModel(p), envModel: PROVIDER_INFO[p].envModel }));
  throw new AiError(pt('The {label} request failed.', { label }), res.status >= 500);
}

/** Olay akışını satır satır okur; her olayın `data:` gövdesini JSON olarak verir. */
async function* events(res: Response, p: AiProvider, signal?: AbortSignal): AsyncGenerator<Record<string, unknown>> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let cut;
      while ((cut = buf.search(/\r?\n\r?\n/)) >= 0) {
        const chunk = buf.slice(0, cut);
        buf = buf.slice(cut).replace(/^\r?\n\r?\n/, '');
        const data = chunk.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        if (!data || data === '[DONE]') continue;
        try {
          yield JSON.parse(data) as Record<string, unknown>;
        } catch {
          // yarım ya da tanınmayan olay: atlanır
        }
      }
    }
  } catch (err) {
    if (signal?.aborted) throw aborted();
    console.error('[yz]', p, err);
    throw new AiError(pt('The {label} answer was cut short.', { label: PROVIDER_INFO[p].label }), true);
  } finally {
    reader.releaseLock();
  }
}

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

// --- ChatGPT (OpenAI Responses API) ---

async function callOpenAI({ system, text, image, schema, effort, signal }: AiRequest) {
  const res = await post(
    'openai',
    'https://api.openai.com/v1/responses',
    { Authorization: `Bearer ${providerKey('openai')}` },
    {
      model: providerModel('openai'),
      // Yanıt OpenAI'da saklanmaz.
      store: false,
      stream: true,
      max_output_tokens: MAX_TOKENS,
      reasoning: { effort },
      text: { format: { type: 'json_schema', name: 'yanit', schema, strict: true } },
      input: [
        { role: 'system', content: system },
        {
          role: 'user',
          content: [
            ...(image ? [{ type: 'input_image', image_url: `data:${image.mediaType};base64,${image.data}` }] : []),
            { type: 'input_text', text },
          ],
        },
      ],
    },
    signal,
  );
  let out = '';
  let refusal = false;
  for await (const ev of events(res, 'openai', signal)) {
    switch (ev.type) {
      case 'response.output_text.delta':
        out += typeof ev.delta === 'string' ? ev.delta : '';
        break;
      case 'response.refusal.delta':
        refusal = true;
        break;
      case 'response.completed':
        if (refusal) throw refused();
        return out;
      case 'response.incomplete': {
        const reason = obj(obj(ev.response).incomplete_details).reason;
        throw reason === 'content_filter' ? refused() : tooLong();
      }
      case 'response.failed':
      case 'error': {
        const e = ev.type === 'error' ? ev : obj(obj(ev.response).error);
        console.error('[yz] openai', e.code, e.message);
        throw new AiError(pt('The ChatGPT request failed.'), true);
      }
    }
  }
  if (signal?.aborted) throw aborted();
  throw new AiError(pt('The ChatGPT answer was cut short.'), true);
}

// --- Gemini (Google generateContent) ---

const GEMINI_REFUSALS = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);

async function callGemini({ system, text, image, schema, effort, signal }: AiRequest) {
  const model = encodeURIComponent(providerModel('gemini'));
  const res = await post(
    'gemini',
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    { 'x-goog-api-key': providerKey('gemini')! },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [...(image ? [{ inlineData: { mimeType: image.mediaType, data: image.data } }] : []), { text }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: schema,
        maxOutputTokens: MAX_TOKENS,
        thinkingConfig: { thinkingLevel: effort.toUpperCase() },
      },
    },
    signal,
  );
  let out = '';
  let finish = '';
  for await (const ev of events(res, 'gemini', signal)) {
    if (obj(ev.promptFeedback).blockReason) throw refused();
    if (ev.error) {
      console.error('[yz] gemini', obj(ev.error).message);
      throw new AiError(pt('The Gemini request failed.'), true);
    }
    const cand = obj((ev.candidates as unknown[] | undefined)?.[0]);
    for (const part of (obj(cand.content).parts as Record<string, unknown>[] | undefined) ?? []) {
      if (!part.thought && typeof part.text === 'string') out += part.text;
    }
    if (typeof cand.finishReason === 'string') finish = cand.finishReason;
  }
  if (signal?.aborted) throw aborted();
  if (finish === 'STOP') return out;
  if (finish === 'MAX_TOKENS' || finish === 'CONTINUATION') throw tooLong();
  if (GEMINI_REFUSALS.has(finish)) throw refused();
  if (!finish) throw new AiError(pt('The Gemini answer was cut short.'), true);
  console.error('[ai] gemini finishReason', finish);
  throw new AiError(pt('The Gemini request failed.'));
}
