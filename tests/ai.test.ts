// Yapay zekâ sağlayıcıları: sağlayıcı seçimi, yedeğe geçiş ve ChatGPT/Gemini akışlarının okunması.
// Gerçek istek gönderilmez: fetch sahte olay akışları döndürür.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveModule } from '../src/lib/server/modules';
import * as ai from '../src/lib/server/ai';

const sse = (events: unknown[], status = 200) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status, headers: { 'Content-Type': 'text/event-stream' } });
const openaiOk = (text: string) => [
  { type: 'response.created' },
  ...[...text].map((c) => ({ type: 'response.output_text.delta', delta: c })),
  { type: 'response.completed', response: { status: 'completed' } },
];
const geminiOk = (text: string, finishReason = 'STOP') => [
  { candidates: [{ content: { parts: [{ text: 'düşünce', thought: true }, { text: text.slice(0, 5) }] } }] },
  { candidates: [{ content: { parts: [{ text: text.slice(5) }] }, finishReason }] },
];
const draft = ai.cleanDraft({ title: 'Merhaba', body: 'Kısa bir yazı.' });
const translated = JSON.stringify({ ...draft, title: 'Hello', body: 'A short post.' });

let fetchMock: ReturnType<typeof vi.fn>;
/** Anahtarlar ortam değişkeninden okunur (bkz. server/keys); boş değer tanımsız sayılır. */
const setKeys = (k: { claude?: string; openai?: string; gemini?: string }) => {
  for (const [name, value] of [['ANTHROPIC_API_KEY', k.claude], ['OPENAI_API_KEY', k.openai], ['GEMINI_API_KEY', k.gemini], ['ANTHROPIC_MODEL', ''], ['OPENAI_MODEL', ''], ['GEMINI_MODEL', '']] as const) vi.stubEnv(name, value ?? '');
};

beforeEach(() => {
  setKeys({ openai: 'sk-test', gemini: 'g-test' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('sağlayıcı seçimi', () => {
  it('Otomatik: anahtarı tanımlı ilk sağlayıcı; seçilenin anahtarı yoksa ilk tanımlı', () => {
    saveModule('ai', { enabled: true, settings: { provider: 'auto', fallback: true } });
    expect(ai.activeProvider()).toBe('openai');
    saveModule('ai', { enabled: true, settings: { provider: 'gemini', fallback: true } });
    expect(ai.activeProvider()).toBe('gemini');
    saveModule('ai', { enabled: true, settings: { provider: 'claude', fallback: true } });
    expect(ai.activeProvider()).toBe('openai');
    expect(ai.aiReady()).toBe(true);
  });
  it('hiç anahtar yoksa ya da modül kapalıysa kapalıdır', () => {
    setKeys({});
    saveModule('ai', { enabled: true, settings: {} });
    expect(ai.aiReady()).toBe(false);
    vi.stubEnv('GEMINI_API_KEY', 'g');
    saveModule('ai', { enabled: false, settings: {} });
    expect(ai.aiReady()).toBe(false);
  });
});

describe('ChatGPT', () => {
  beforeEach(() => saveModule('ai', { enabled: true, settings: { provider: 'openai', fallback: false } }));
  it('yapılandırılmış çıktıyı akıştan toplar; isteği doğru biçimde gönderir', async () => {
    fetchMock.mockResolvedValue(sse(openaiOk(translated)));
    const out = await ai.translateDraft(draft, 'tr', 'en');
    expect(out.title).toBe('Hello');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/responses');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: 'gpt-6.3-astra', stream: true, store: false, reasoning: { effort: 'medium' }, text: { format: { type: 'json_schema', strict: true } } });
    expect(init.headers.Authorization).toBe('Bearer sk-test');
  });
  it('görseli veri adresi olarak gönderir', async () => {
    fetchMock.mockResolvedValue(sse(openaiOk('{"alt":"Masada bir fincan kahve"}')));
    expect(await ai.suggestAlt('QUJD', 'image/png', 'tr')).toBe('Masada bir fincan kahve');
    const content = JSON.parse(fetchMock.mock.calls[0]![1].body).input[1].content;
    expect(content[0]).toEqual({ type: 'input_image', image_url: 'data:image/png;base64,QUJD' });
  });
  it('yarıda kalan, reddedilen ve geçersiz anahtarlı yanıtları Türkçe hataya çevirir', async () => {
    fetchMock.mockResolvedValueOnce(sse([{ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }]));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/çok uzun/);
    fetchMock.mockResolvedValueOnce(sse([{ type: 'response.refusal.delta', delta: 'no' }, { type: 'response.completed', response: {} }]));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/reddetti/);
    fetchMock.mockResolvedValueOnce(new Response('{"error":{"message":"Incorrect API key"}}', { status: 401 }));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/OPENAI_API_KEY/);
    fetchMock.mockResolvedValueOnce(sse(openaiOk(translated).slice(0, 3)));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/yarıda kesildi/);
  });
});

describe('Gemini', () => {
  beforeEach(() => saveModule('ai', { enabled: true, settings: { provider: 'gemini', fallback: false } }));
  it('düşünce parçalarını atlayıp metni birleştirir; isteği doğru biçimde gönderir', async () => {
    fetchMock.mockResolvedValue(sse(geminiOk(translated)));
    expect((await ai.translateDraft(draft, 'tr', 'en')).body).toBe('A short post.');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse');
    expect(init.headers['x-goog-api-key']).toBe('g-test');
    expect(JSON.parse(init.body).generationConfig).toMatchObject({ responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'MEDIUM' } });
  });
  it('model adı ortam değişkeninden değiştirilebilir', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-3.5-flash-lite');
    fetchMock.mockResolvedValue(sse(geminiOk('{"text":"Düzeltilmiş metin burada."}')));
    await ai.rewriteText('Duzeltilmis metin burada.', 'proofread', 'tr', '');
    expect(fetchMock.mock.calls[0]![0]).toContain('/models/gemini-3.5-flash-lite:');
  });
  it('güvenlik ve uzunluk sonlarını ayırır', async () => {
    fetchMock.mockResolvedValueOnce(sse(geminiOk(translated, 'MAX_TOKENS')));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/çok uzun/);
    fetchMock.mockResolvedValueOnce(sse([{ promptFeedback: { blockReason: 'SAFETY' } }]));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/reddetti/);
  });
});

describe('metin işlemleri', () => {
  beforeEach(() => saveModule('ai', { enabled: true, settings: { provider: 'gemini', fallback: false } }));
  const sent = () => JSON.stringify(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)));
  it('kendi yönergesi yalnızca o işlemde gönderilir; baştaki ve sondaki boşluk korunur', async () => {
    fetchMock.mockResolvedValue(sse(geminiOk('{"text":"Yeni metin."}')));
    expect(await ai.rewriteText('\n\nEski metin burada.\n', 'custom', 'tr', '', undefined, 'örnek ekle')).toBe('\n\nYeni metin.\n');
    expect(sent()).toContain('örnek ekle');
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(sse(geminiOk('{"text":"Yeni metin."}')));
    await ai.rewriteText('Eski metin burada.', 'formal', 'tr', '', undefined, 'örnek ekle');
    expect(sent()).not.toContain('örnek ekle');
    expect(sent()).toContain('[!DETAILS]');
  });
  it('yazının devamında metnin sonu gider, boş yanıt hatadır', async () => {
    fetchMock.mockResolvedValue(sse(geminiOk('{"text":" Devamı. "}')));
    expect(await ai.continueText({ title: 'T', before: `BAŞ${'x'.repeat(9000)}SON`, after: '' }, 'tr')).toBe('Devamı.');
    expect(sent()).toContain('SON');
    expect(sent()).not.toContain('BAŞ');
    fetchMock.mockResolvedValue(sse(geminiOk('{"text":"  "}')));
    await expect(ai.continueText({ title: '', before: 'bir iki', after: '' }, 'tr')).rejects.toThrow(ai.AiError);
  });
  it('başlık önerilerinden bugünkü başlık, yinelenen ve tırnaklar ayıklanır', async () => {
    fetchMock.mockResolvedValue(sse(geminiOk(JSON.stringify({ titles: ['Merhaba', '“Yeni başlık”', 'yeni başlık', '', 'Öteki'] }))));
    expect(await ai.suggestTitles(draft, 'tr')).toEqual(['Yeni başlık', 'Öteki']);
  });
});

describe('yedeğe geçiş', () => {
  it('etkin sağlayıcı geçici hata verirse sıradakine geçer', async () => {
    saveModule('ai', { enabled: true, settings: { provider: 'openai', fallback: true } });
    fetchMock.mockResolvedValueOnce(new Response('overloaded', { status: 503 })).mockResolvedValueOnce(sse(geminiOk(translated)));
    expect((await ai.translateDraft(draft, 'tr', 'en')).title).toBe('Hello');
    expect(fetchMock.mock.calls[1]![0]).toContain('generativelanguage.googleapis.com');
  });
  it('ret ve geçersiz anahtarda geçmez; yedek kapalıysa hiç geçmez', async () => {
    saveModule('ai', { enabled: true, settings: { provider: 'openai', fallback: true } });
    fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/anahtarı geçersiz/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    saveModule('ai', { enabled: true, settings: { provider: 'openai', fallback: false } });
    fetchMock.mockResolvedValueOnce(new Response('', { status: 429 }));
    await expect(ai.translateDraft(draft, 'tr', 'en')).rejects.toThrow(/istek sınırına/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
