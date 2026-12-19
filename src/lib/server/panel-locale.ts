// Panelin dili (Panel → Diller → Panelin dili). Sitenin dillerinden bağımsızdır. Metinler kodda İngilizcedir; burada
// diğer dillerin karşılıkları vardır (bkz. src/panel-text, lib/pt). Diller kurulum sihirbazınınkilerle aynıdır
// (lib/panel-i18n).
import { createHash } from 'node:crypto';
import ar from '../../panel-text/ar.json';
import es from '../../panel-text/es.json';
import ja from '../../panel-text/ja.json';
import ko from '../../panel-text/ko.json';
import th from '../../panel-text/th.json';
import tr from '../../panel-text/tr.json';
import zhHans from '../../panel-text/zh-Hans.json';
import { SETUP_KEY } from '../../db/site-locale';
import { defaultLocale, formerLocales, type Locale } from '../locale';
import { PANEL_LOCALES } from '../panel-i18n';
import { panelLocale, setPanelText } from '../pt';
import { setSetting } from './content';
import { UserError } from './http';
import { getSetting } from './site-settings';

const KEY = 'panelLocale';
const CATALOGS: Record<Locale, Record<string, string>> = { en: {}, tr, ar, es, 'zh-Hans': zhHans, ja, ko, th };

/** Paneli çevrilmiş diller, kendi adlarıyla. */
export const panelLanguages = () => PANEL_LOCALES.filter((l) => l.code in CATALOGS);
export const hasPanelText = (code: unknown): code is Locale => typeof code === 'string' && Object.hasOwn(CATALOGS, code);

/** Ayar yoksa: yeni kurulumda sihirbazda seçilen dil, sihirbazdan önceki Türkçe sitelerde Türkçe, diğerlerinde İngilizce. */
function chosen(): Locale {
  const saved = getSetting(KEY);
  if (hasPanelText(saved)) return saved;
  const setup = /"locale":"([^"]+)"/.exec(getSetting(SETUP_KEY) ?? '')?.[1];
  if (setup) return hasPanelText(setup) ? setup : 'en';
  return [defaultLocale(), ...formerLocales()].includes('tr') ? 'tr' : 'en';
}

/** Bellekteki dili ayarla eşitler; ara katman her istekte çağırır. */
export function syncPanelLocale() {
  let locale: Locale = 'en';
  try {
    locale = chosen();
  } catch {
    // Veritabanı henüz hazır değilse (ilk göçten önce) İngilizce kalır.
  }
  setPanelText(locale, CATALOGS[locale]!);
  return locale;
}

/** `fn` çalışırken panel metinleri bu dilde okunur: kurulum sihirbazı kendi dilinde çizilir, panelin dili o sırada
 *  başka olabilir. `fn` eşzamanlı olmalıdır (dil süreç genelinde tektir). */
export function inPanelLocale<T>(locale: Locale, fn: () => T): T {
  const before = panelLocale();
  setPanelText(locale, CATALOGS[locale] ?? {});
  try {
    return fn();
  } finally {
    setPanelText(before, CATALOGS[before] ?? {});
  }
}

export function savePanelLocale(code: unknown) {
  if (!hasPanelText(code)) throw new UserError('The panel is not available in this language.');
  setSetting(KEY, code);
  syncPanelLocale();
}

const scripts = new Map<Locale, { body: string; version: string }>();
/** Tarayıcıya giden sözlük betiği: sayfanın diğer betiklerinden önce çalışır. */
export function panelTextScript(locale: Locale) {
  let s = scripts.get(locale);
  if (!s) {
    const body = `globalThis.__panelText=${JSON.stringify({ locale, messages: CATALOGS[locale] })};`;
    scripts.set(locale, (s = { body, version: createHash('sha256').update(body).digest('hex').slice(0, 12) }));
  }
  return s;
}
/** Panel sayfalarının <head> bölümündeki betiğin adresi; İngilizcede sözlük gerekmez. */
export const panelTextUrl = (locale: Locale) => (locale === 'en' ? null : `/api/admin/text/${locale}.js?v=${panelTextScript(locale).version}`);
