// Modüllerin açık/kapalı durumu ve ayarları. Tanımlar lib/modules'tadır; burada yalnızca kayıtlı değerler okunur ve yazılır.
// Her modül `settings` tablosunda tek satırdır: module:review → {"enabled":true,"settings":{"ratings":true,…}}
import { pt } from '../pt';
import { UserError } from './http';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { MODULES, moduleDef, normalizeSettings, type ModuleKey, type ModuleSettings } from '../modules';
import { setSiteMode, siteMode } from './site-settings';

const { settings } = schema;

export interface ModuleState { enabled: boolean; settings: ModuleSettings }

// Modül durumu her sayfada (kategori listesi, kartlar) okunur: bellekte tutulur, kayıtta tazelenir.
const cache = new Map<ModuleKey, ModuleState>();
const rowKey = (key: ModuleKey) => `module:${key}`;

function read(key: ModuleKey): ModuleState {
  const def = moduleDef(key)!;
  const raw = db.select().from(settings).where(eq(settings.key, rowKey(key))).get()?.value;
  let parsed: { enabled?: unknown; settings?: unknown } = {};
  try {
    parsed = raw ? JSON.parse(raw) : raw === undefined ? legacy(key) : {};
  } catch {
    /* bozuk kayıt: varsayılanlar kullanılır */
  }
  // Kaydı olmayan modül açıktır: modüller eklenmeden önceki davranış korunur.
  // (İsteğe bağlı, sonradan eklenen modüller ise kapalı başlar.)
  return { enabled: parsed.enabled === undefined ? !def.defaultOff : parsed.enabled !== false, settings: normalizeSettings(def, parsed.settings) };
}

/** Modülden önceki ayarlar: E-bülten, Aboneler sayfasındaki aç/kapat ("newsletter") ve Site → Yayın'daki
 *  "announceDefault" satırlarından başlar. Modül bir kez kaydedilince yalnızca kendi satırı okunur. */
function legacy(key: ModuleKey): { enabled?: unknown; settings?: unknown } {
  if (key !== 'newsletter') return {};
  const old = (k: string) => db.select().from(settings).where(eq(settings.key, k)).get()?.value;
  return { enabled: old('newsletter') !== 'off', settings: { announceDefault: old('announceDefault') === 'on' } };
}

export function moduleState(key: ModuleKey): ModuleState {
  let state = cache.get(key);
  if (!state) cache.set(key, (state = read(key)));
  // Bakım modu kendi satırını değil, sitenin erişim durumunu okur: Özet'teki durum düğmesi ve Site → Yayın da
  // aynı değeri değiştirir, tahmini dönüş geçince site kendiliğinden açılabilir.
  if (key === 'maintenance') return { ...state, enabled: siteMode() === 'maintenance' };
  return state;
}

/** Önbelleği boşaltır: ayar satırları dışarıdan (yedekten dönüş, testler) değiştiğinde. */
export const forgetModules = () => cache.clear();

export const moduleOn = (key: ModuleKey) => moduleState(key).enabled;

/** Modül açıksa ayarın değeri; kapalıysa false (ayarın etkisi modülle birlikte kalkar). */
export const moduleFlag = (key: ModuleKey, field: string) => {
  const s = moduleState(key);
  return s.enabled && s.settings[field] === true;
};

/** Review modülünün sitede gösterdikleri. Kartlar, kayıt sayfası, RSS ve paylaşım görselleri buna bakar. */
export const reviewShows = () => ({ ratings: moduleFlag('review', 'ratings'), favorites: moduleFlag('review', 'favorites') });

/** Yeni yazıda "Abonelere duyur" açık mı başlasın. Modül kapalıyken de ayarın kendisine bakılır:
 *  o sırada açılan yazılar, modül yeniden açıldığında ayara uygun durumda olsun. */
export const announceDefault = () => moduleState('newsletter').settings.announceDefault === true;

/** Kapalı modüllerin sayfaları: menüden ve site haritasından çıkar (adresleri 404 verir). */
export const moduleHiddenPages = (): string[] => [
  ...(moduleOn('review') ? [] : ['now', 'stats']),
  // Bülten arşivi yalnızca E-bülten modülü açık ve arşiv ayarı seçiliyken yayındadır.
  ...(moduleOn('newsletter') && moduleState('newsletter').settings.archive === true ? [] : ['newsletter']),
  // İndirilenler sayfası yalnızca modül açık ve liste ayarı seçiliyken yayındadır.
  ...(moduleFlag('downloads', 'listing') ? [] : ['downloads']),
];

export class ModuleError extends UserError {}

/** Açık/kapalı ve ayarlar birlikte ya da ayrı ayrı değiştirilebilir; verilmeyen değer korunur. */
export function saveModule(key: unknown, input: { enabled?: unknown; settings?: unknown }) {
  const def = typeof key === 'string' ? moduleDef(key) : null;
  if (!def) throw new ModuleError(pt('Module not found.'));
  const current = moduleState(def.key);
  const next: ModuleState = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
    settings: normalizeSettings(def, input.settings, current.settings),
  };
  if (def.key === 'maintenance' && next.enabled !== current.enabled) setSiteMode(next.enabled ? 'maintenance' : 'open', { restore: true });
  const value = JSON.stringify(next);
  db.insert(settings).values({ key: rowKey(def.key), value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  cache.delete(def.key);
  return { def, before: current, after: moduleState(def.key) };
}

/** Modüller sayfasının satırları. */
export const moduleRows = () => MODULES.map((m) => ({ key: m.key, ...moduleState(m.key) }));
export type ModuleRow = ReturnType<typeof moduleRows>[number];
