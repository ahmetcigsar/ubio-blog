// Yapay zekâ trafiği (SEO → Yapay zekâ): siteyi okuyan botlar ve bir asistandan gelen ziyaretçiler.
// - Botlar sunucuda, tarayıcı bilgisinden (user-agent) tanınır; betik çalıştırmadıkları için sayfa sayacı onları görmez.
//   Aradaki önbellekten (Cloudflare) sunulan istekler sunucuya ulaşmadığından sayı gerçek ziyaretin alt sınırıdır.
// - Asistandan gelen ziyaretçi, tarayıcıdaki sayaç bildiriminde gelen yönlendiren alan adından ya da utm_source'tan tanınır.
// Yalnızca "hangi bot ya da asistan, hangi adres, hangi gün, kaç kez" saklanır; IP ya da ziyaretçi bilgisi yazılmaz.
// Tarayıcı bilgisi taklit edilebilir: sayılar eğilimi göstermek içindir.
import { pt } from '../pt';
import { and, desc, eq, gte, lt, sql, sum } from 'drizzle-orm';
import { db, schema } from '../../db';
import { daysAgo, dayOf, counterDays } from './traffic';

const { aiTraffic } = schema;

export type BotGroup = 'training' | 'search' | 'user' | 'engine';
export interface BotInfo { key: string; label: string; owner: string; group: BotGroup; test: RegExp }

/** Tanınan botlar. `engine`: karşılaştırma için klasik arama motorları (ChatGPT araması Bing'in dizinini de kullanır). */
export const BOTS: BotInfo[] = [
  { key: 'gptbot', label: 'GPTBot', owner: 'OpenAI', group: 'training', test: /\bGPTBot\b/i },
  { key: 'oai-searchbot', label: 'OAI-SearchBot', owner: 'OpenAI', group: 'search', test: /\bOAI-SearchBot\b/i },
  { key: 'chatgpt-user', label: 'ChatGPT-User', owner: 'OpenAI', group: 'user', test: /\bChatGPT-User\b/i },
  { key: 'claudebot', label: 'ClaudeBot', owner: 'Anthropic', group: 'training', test: /\bClaudeBot\b/i },
  { key: 'claude-searchbot', label: 'Claude-SearchBot', owner: 'Anthropic', group: 'search', test: /\bClaude-SearchBot\b/i },
  { key: 'claude-user', label: 'Claude-User', owner: 'Anthropic', group: 'user', test: /\bClaude-User\b/i },
  { key: 'perplexitybot', label: 'PerplexityBot', owner: 'Perplexity', group: 'search', test: /\bPerplexityBot\b/i },
  { key: 'perplexity-user', label: 'Perplexity-User', owner: 'Perplexity', group: 'user', test: /\bPerplexity-User\b/i },
  { key: 'duckassistbot', label: 'DuckAssistBot', owner: 'DuckDuckGo', group: 'search', test: /\bDuckAssistBot\b/i },
  { key: 'mistralai-user', label: 'MistralAI-User', owner: 'Mistral', group: 'user', test: /\bMistralAI-User\b/i },
  { key: 'meta-externalfetcher', label: 'meta-externalfetcher', owner: 'Meta', group: 'user', test: /\bmeta-externalfetcher\b/i },
  { key: 'meta-externalagent', label: 'meta-externalagent', owner: 'Meta', group: 'training', test: /\bmeta-externalagent\b/i },
  { key: 'ccbot', label: 'CCBot', owner: 'Common Crawl', group: 'training', test: /\bCCBot\b/i },
  { key: 'bytespider', label: 'Bytespider', owner: 'ByteDance', group: 'training', test: /\bBytespider\b/i },
  { key: 'amazonbot', label: 'Amazonbot', owner: 'Amazon', group: 'training', test: /\bAmazonbot\b/i },
  { key: 'cohere', label: 'cohere-ai', owner: 'Cohere', group: 'training', test: /\bcohere-(ai|training-data-crawler)\b/i },
  { key: 'googlebot', label: 'Googlebot', owner: 'Google', group: 'engine', test: /\bGooglebot\b/i },
  { key: 'bingbot', label: 'Bingbot', owner: 'Microsoft', group: 'engine', test: /\bbingbot\b/i },
  { key: 'applebot', label: 'Applebot', owner: 'Apple', group: 'engine', test: /\bApplebot\b/i },
];
const BOT_BY_KEY = new Map(BOTS.map((b) => [b.key, b]));
export const botInfo = (key: string) => BOT_BY_KEY.get(key);

export const GROUP_LABEL: Record<BotGroup, string> = {
  get training() { return pt('Training'); },
  get search() { return pt('AI search'); },
  get user() { return pt('At a user’s request'); },
  get engine() { return pt('Search engines'); },
};

/** Tarayıcı bilgisinden bot. */
export function detectBot(ua: string | null): BotInfo | null {
  if (!ua) return null;
  return BOTS.find((b) => b.test.test(ua)) ?? null;
}

export interface SourceInfo { key: string; label: string; hosts: string[] }
/** Ziyaretçi gönderen asistanlar: yönlendiren alan adı (ya da utm_source) bunlardan biriyse sayılır. */
export const SOURCES: SourceInfo[] = [
  { key: 'chatgpt', label: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'] },
  { key: 'perplexity', label: 'Perplexity', hosts: ['perplexity.ai'] },
  { key: 'claude', label: 'Claude', hosts: ['claude.ai'] },
  { key: 'gemini', label: 'Gemini', hosts: ['gemini.google.com', 'bard.google.com'] },
  { key: 'copilot', label: 'Copilot', hosts: ['copilot.microsoft.com', 'copilot.cloud.microsoft'] },
  { key: 'deepseek', label: 'DeepSeek', hosts: ['chat.deepseek.com', 'deepseek.com'] },
  { key: 'grok', label: 'Grok', hosts: ['grok.com'] },
  { key: 'meta', label: 'Meta AI', hosts: ['meta.ai'] },
  { key: 'mistral', label: 'Le Chat', hosts: ['chat.mistral.ai'] },
  { key: 'you', label: 'You.com', hosts: ['you.com'] },
];
const SOURCE_BY_KEY = new Map(SOURCES.map((s) => [s.key, s]));
export const sourceInfo = (key: string) => SOURCE_BY_KEY.get(key);

/** Yönlendiren alan adı ya da utm_source değerinden asistan: "www.perplexity.ai" → perplexity. */
export function detectSource(raw: unknown): SourceInfo | null {
  if (typeof raw !== 'string' || !raw) return null;
  const host = raw.trim().toLowerCase().slice(0, 100).replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '');
  if (!host) return null;
  return SOURCES.find((s) => s.hosts.some((h) => host === h || host.endsWith(`.${h}`))) ?? null;
}

// --- Kayıt ---

/** Bir günde ilk kez görülen (tür, ad, adres) sayısının üst sınırı: uydurma adreslerle tablo şişirilemesin. */
const NEW_ROWS_PER_DAY = 3000;
let newToday = { day: '', n: 0 };
let lastPrune = 0;

/** Sayılmayan adresler: derleme dosyaları, görseller, yazı tipleri, simgeler. */
const SKIP = /^\/(_astro|_image|og|media|dev-media|yazi-tipi|theme-files|api|admin|yonetim)(\/|$)|^\/(favicon|apple-touch-icon|icon-|manifest)|\.(png|jpe?g|webp|avif|gif|svg|ico|woff2?|css|js|map)$/i;

function record(kind: 'bot' | 'ref', name: string, rawPath: string) {
  const path = rawPath.replace(/(.)\/$/, '$1');
  if (!/^\/[A-Za-z0-9\-/._]{0,200}$/.test(path) || SKIP.test(path)) return;
  const day = dayOf();
  if (newToday.day !== day) newToday = { day, n: 0 };
  const where = and(eq(aiTraffic.kind, kind), eq(aiTraffic.name, name), eq(aiTraffic.path, path), eq(aiTraffic.day, day));
  if (!db.select({ n: aiTraffic.n }).from(aiTraffic).where(where).get()) {
    if (newToday.n >= NEW_ROWS_PER_DAY) return;
    newToday.n++;
  }
  db.insert(aiTraffic)
    .values({ kind, name, path, day, n: 1 })
    .onConflictDoUpdate({ target: [aiTraffic.kind, aiTraffic.name, aiTraffic.path, aiTraffic.day], set: { n: sql`${aiTraffic.n} + 1` } })
    .run();
  if (Date.now() - lastPrune > 86_400_000) {
    lastPrune = Date.now();
    db.delete(aiTraffic).where(lt(aiTraffic.day, daysAgo(counterDays()))).run();
  }
}

/** Ara katmandan: başarılı yanıt alan bir botun isteği. */
export function recordBotVisit(ua: string | null, path: string) {
  const bot = detectBot(ua);
  if (!bot) return;
  try {
    record('bot', bot.key, path);
  } catch (err) {
    console.error('[ai traffic]', err);
  }
}

/** Sayaç bildiriminden: bir asistandan gelen ziyaretçinin açtığı sayfa. `path` sayfa sayacının kabul ettiği adrestir. */
export function recordAiReferral(ref: unknown, path: string) {
  const source = detectSource(ref);
  if (source) record('ref', source.key, path);
}

// --- Okuma (panel) ---

const since = (days: number) => gte(aiTraffic.day, daysAgo(days - 1));

/** Son `days` günde ad başına toplam, çoktan aza. */
export function totalsByName(kind: 'bot' | 'ref', days = 30) {
  return db
    .select({ name: aiTraffic.name, n: sum(aiTraffic.n) })
    .from(aiTraffic)
    .where(and(eq(aiTraffic.kind, kind), since(days)))
    .groupBy(aiTraffic.name)
    .orderBy(desc(sum(aiTraffic.n)))
    .all()
    .map((r) => ({ name: r.name, n: Number(r.n ?? 0) }));
}

/** Son `days` günün günlük toplamları (boş günler sıfır), eskiden yeniye. `pick`: yalnızca bu adlar. */
export function dailyTotals(kind: 'bot' | 'ref', days = 30, pick?: (name: string) => boolean) {
  const rows = db
    .select({ day: aiTraffic.day, name: aiTraffic.name, n: sum(aiTraffic.n) })
    .from(aiTraffic)
    .where(and(eq(aiTraffic.kind, kind), since(days)))
    .groupBy(aiTraffic.day, aiTraffic.name)
    .all();
  const map = new Map<string, number>();
  for (const r of rows) if (!pick || pick(r.name)) map.set(r.day, (map.get(r.day) ?? 0) + Number(r.n ?? 0));
  return Array.from({ length: days }, (_, i) => {
    const day = daysAgo(days - 1 - i);
    return { day, n: map.get(day) ?? 0 };
  });
}

/** Son `days` günde en çok okunan / ziyaret edilen adresler. `pick`: yalnızca bu adlar. */
export function topPaths(kind: 'bot' | 'ref', days = 30, limit = 8, pick?: (name: string) => boolean) {
  const rows = db
    .select({ path: aiTraffic.path, name: aiTraffic.name, n: sum(aiTraffic.n) })
    .from(aiTraffic)
    .where(and(eq(aiTraffic.kind, kind), since(days)))
    .groupBy(aiTraffic.path, aiTraffic.name)
    .all();
  const map = new Map<string, number>();
  for (const r of rows) if (!pick || pick(r.name)) map.set(r.path, (map.get(r.path) ?? 0) + Number(r.n ?? 0));
  return [...map].map(([path, n]) => ({ path, n })).sort((a, b) => b.n - a.n).slice(0, limit);
}

/** Bir botun en son görüldüğü gün. */
export function lastSeen(kind: 'bot' | 'ref') {
  const rows = db.select({ name: aiTraffic.name, day: sql<string>`max(${aiTraffic.day})` }).from(aiTraffic).where(eq(aiTraffic.kind, kind)).groupBy(aiTraffic.name).all();
  return new Map(rows.map((r) => [r.name, r.day]));
}
