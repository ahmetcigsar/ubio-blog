// Panelin metinleri. Kaynak dil İngilizcedir ve metnin kendisi anahtardır: pt('Save'). Diğer dillerin karşılıkları
// src/panel-text/<dil>.json dosyalarındadır; karşılığı olmayan metin İngilizce görünür.
//
// Sunucuda dil ve sözlük süreç genelinde tektir (tek yöneticili panel) ve her istekte ayardan eşitlenir
// (bkz. server/panel-locale). Tarayıcıda panel düzeninin sayfadan önce yüklediği betikten gelir. Dil çalışırken
// değişebildiği için modül düzeyinde pt(...) çağrılmaz: orada `get label() { return pt('…'); }` yazılır.
import { intlTag, type Locale } from './locale';

type Value = string | number | null | undefined | false;
interface State { locale: Locale; messages: Record<string, string> }
const store = globalThis as { __panelText?: State };

export function setPanelText(locale: Locale, messages: Record<string, string>) {
  store.__panelText = { locale, messages };
}
/** Panelin dili. */
export const panelLocale = (): Locale => store.__panelText?.locale ?? 'en';
/** Panelin tarih ve sayı biçimleri için Intl etiketi. */
export const panelTag = (): string => intlTag(panelLocale());

/** Yüzde, panelin dilindeki yazımıyla: 42% ya da %42. */
export const panelPercent = (n: number) => new Intl.NumberFormat(panelTag(), { style: 'percent' }).format(n / 100);

/** Çoğul biçimi seçen sayı: biçimlenmiş sayıdan da okunur ("1.234"). */
const toNumber = (v: Value) => (typeof v === 'number' ? v : /^\d+$/.test(String(v)) ? Number(v) : /^[\d.,\s]+$/.test(String(v)) ? Number(String(v).replace(/\D/g, '')) : 0);
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

/** `{ad}` yerlerini doldurur. `{n|post|posts}` n'ye göre biçim seçer: iki biçimde tekil ve çoğul; dilin çoğul sınıfı
 *  daha fazlaysa (Arapça) altısı sırayla yazılır: zero|one|two|few|many|other. */
export function fillText(message: string, values: Record<string, Value>, locale: Locale) {
  return message.replace(/\{(\w+)(\|[^{}]*)?\}/g, (whole, key: string, forms?: string) => {
    if (!(key in values)) return whole;
    const value = values[key];
    if (forms === undefined) return value === null || value === undefined || value === false ? '' : String(value);
    const list = forms.slice(1).split('|');
    const rule = new Intl.PluralRules(intlTag(locale)).select(toNumber(value));
    return (list.length === 6 ? list[FORMS.indexOf(rule)] : list[rule === 'one' ? 0 : 1]) ?? list.at(-1)!;
  });
}

/** Panel metni. Aynı İngilizce sözcüğün iki anlamı ` ##açıklama` ekiyle ayrılır ("Light ##weight"); ek gösterilmez. */
export function pt(message: string, values?: Record<string, Value>): string {
  const state = store.__panelText;
  const translated = state?.messages[message];
  const text = translated ?? message.replace(/ ##\w+$/, '');
  return values ? fillText(text, values, translated === undefined ? 'en' : state!.locale) : text;
}

/** `<0>…</0>` biçimindeki öğeleri ayırır (bkz. components/admin/Rich). */
export function richParts(text: string): { tag: number | null; text: string }[] {
  const out: { tag: number | null; text: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(/<(\d+)>([\s\S]*?)<\/\1>/g)) {
    if (m.index > last) out.push({ tag: null, text: text.slice(last, m.index) });
    out.push({ tag: Number(m[1]), text: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ tag: null, text: text.slice(last) });
  return out;
}
