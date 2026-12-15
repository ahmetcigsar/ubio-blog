// Paylaşım kartlarında Latin dışı yazıların tipleri (Noto Sans; SIL OFL 1.1). Dosyalar büyüktür (Çince 10 MB) ve çoğu site
// hiç kullanmaz: depoya konmaz, bir yazı ilk kez gerektiğinde ya da dil açılınca Google Fonts'tan bir kez indirilir ve
// veritabanının yanındaki fonts klasöründe durur. Google'a kart metni ya da ziyaretçi bilgisi gönderilmez.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { env } from './env';

const FAMILIES = { arabic: 'Noto Sans Arabic', hebrew: 'Noto Sans Hebrew', thai: 'Noto Sans Thai', devanagari: 'Noto Sans Devanagari', sc: 'Noto Sans SC', jp: 'Noto Sans JP', kr: 'Noto Sans KR', general: 'Noto Sans' } as const;
export type Script = keyof typeof FAMILIES;
const MAX_FILE = 20 * 1024 * 1024;

/** Metnin, sitenin kendi yazı tipinde (Latin) bulunmayan yazıları. Çin kökenli harflerin biçimi dile göre değişir. */
export function scriptsOf(text: string, locale: string): Script[] {
  const out = new Set<Script>();
  if (/\p{Script=Arabic}/u.test(text)) out.add('arabic');
  if (/\p{Script=Hebrew}/u.test(text)) out.add('hebrew');
  if (/\p{Script=Thai}/u.test(text)) out.add('thai');
  if (/\p{Script=Devanagari}/u.test(text)) out.add('devanagari');
  if (/[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(text)) out.add('general');
  if (/\p{Script=Hangul}/u.test(text)) out.add('kr');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) out.add('jp');
  if (/\p{Script=Han}/u.test(text)) out.add(locale.startsWith('ja') ? 'jp' : locale.startsWith('ko') ? 'kr' : out.has('jp') ? 'jp' : 'sc');
  return [...out];
}

const fileOf = (s: Script) => join(dirname(resolve(env.databasePath)), 'fonts', `${FAMILIES[s].toLowerCase().replace(/ /g, '-')}-700.ttf`);

async function get(url: string) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60_000), redirect: 'error' });
  if (!res.ok) throw new Error(`Google Fonts yanıt vermedi (${res.status})`);
  return res;
}

async function download(s: Script, file: string) {
  // Güncel bir tarayıcı gibi sorulmayınca yanıt, bölünmemiş tek bir TTF dosyasıdır (çizim motoru woff2 okuyamaz).
  const css = await (await get(`https://fonts.googleapis.com/css2?family=${FAMILIES[s].replace(/ /g, '+')}:wght@700`)).text();
  const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/.exec(css)?.[1];
  if (!url) throw new Error('beklenen dosya adresi yok');
  const data = Buffer.from(await (await get(url)).arrayBuffer());
  if (data.length > MAX_FILE || data.readUInt32BE(0) !== 0x00010000) throw new Error('dosya geçerli bir yazı tipi değil');
  mkdirSync(dirname(file), { recursive: true });
  // Yarım kalan indirme geçerli dosya sanılmasın.
  writeFileSync(`${file}.yeni`, data);
  renameSync(`${file}.yeni`, file);
}

const pending = new Map<Script, Promise<string | null>>();
let retryAt = 0;

/** Yazının dosyası; yoksa indirir. İndirilemezse null döner ve bir süre yeniden denenmez (her kart isteği beklemesin). */
export function ensureScript(s: Script): Promise<string | null> {
  const file = fileOf(s);
  if (existsSync(file)) return Promise.resolve(file);
  let job = pending.get(s);
  if (!job) {
    if (Date.now() < retryAt) return Promise.resolve(null);
    job = download(s, file).then(
      () => file,
      (err) => {
        console.warn(`[og] ${FAMILIES[s]} indirilemedi: ${(err as Error).message}`);
        retryAt = Date.now() + 10 * 60_000;
        return null;
      },
    ).finally(() => pending.delete(s));
    pending.set(s, job);
  }
  return job;
}

/** Dil sitede açılınca yazı tipi arka planda hazırlanır; ilk paylaşılan kart beklemez. */
export function prepareLanguage(code: string, nativeName: string) {
  for (const s of scriptsOf(nativeName, code)) void ensureScript(s);
}
