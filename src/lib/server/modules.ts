// Modüllerin açık/kapalı durumu ve ayarları. Tanımlar lib/modules'tadır; burada yalnızca kayıtlı değerler okunur ve yazılır.
// Her modül `settings` tablosunda tek satırdır: module:review → {"enabled":true,"settings":{"ratings":true,…}}
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { MODULES, moduleDef, normalizeSettings, type ModuleKey, type ModuleSettings } from '../modules';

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
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    /* bozuk kayıt: varsayılanlar kullanılır */
  }
  // Kaydı olmayan modül açıktır: modüller eklenmeden önceki davranış korunur.
  return { enabled: parsed.enabled !== false, settings: normalizeSettings(def, parsed.settings) };
}

export function moduleState(key: ModuleKey): ModuleState {
  let state = cache.get(key);
  if (!state) cache.set(key, (state = read(key)));
  return state;
}

export const moduleOn = (key: ModuleKey) => moduleState(key).enabled;

/** Modül açıksa ayarın değeri; kapalıysa false (ayarın etkisi modülle birlikte kalkar). */
export const moduleFlag = (key: ModuleKey, field: string) => {
  const s = moduleState(key);
  return s.enabled && s.settings[field] === true;
};

/** Review modülünün sitede gösterdikleri. Kartlar, kayıt sayfası, RSS ve paylaşım görselleri buna bakar. */
export const reviewShows = () => ({ ratings: moduleFlag('review', 'ratings'), favorites: moduleFlag('review', 'favorites') });

/** Kapalı modüllerin sayfaları: menüden ve site haritasından çıkar (adresleri 404 verir). */
export const moduleHiddenPages = (): string[] => (moduleOn('review') ? [] : ['now', 'stats']);

export class ModuleError extends Error {}

/** Açık/kapalı ve ayarlar birlikte ya da ayrı ayrı değiştirilebilir; verilmeyen değer korunur. */
export function saveModule(key: unknown, input: { enabled?: unknown; settings?: unknown }) {
  const def = typeof key === 'string' ? moduleDef(key) : null;
  if (!def) throw new ModuleError('Modül bulunamadı.');
  const current = moduleState(def.key);
  const next: ModuleState = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
    settings: normalizeSettings(def, input.settings, current.settings),
  };
  const value = JSON.stringify(next);
  db.insert(settings).values({ key: rowKey(def.key), value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  cache.delete(def.key);
  return { def, before: current, after: moduleState(def.key) };
}

/** Modüller sayfasının satırları. */
export const moduleRows = () => MODULES.map((m) => ({ key: m.key, ...moduleState(m.key) }));
export type ModuleRow = ReturnType<typeof moduleRows>[number];
