// Modüllerin açık/kapalı durumu ve ayarları. Tanımlar lib/modules'tadır; burada yalnızca kayıtlı değerler okunur ve yazılır.
// Her modül `settings` tablosunda tek satırdır: module:review → {"enabled":true,"settings":{"ratings":true,…},"changedAt":…}
// Tanımında `setting` olan ayarlar bu satırda değil, kendi satırlarındadır (yorum kuralları, hoş geldin e-postası).
import { pt } from '../pt';
import { UserError } from './http';
import { memo } from '../../db';
import { adminLanguages, settingKey } from '../i18n';
import { defaultSettings, MODULES, moduleDef, normalizeSettings, type FlagOf, type LocalizedText, type ModuleDef, type ModuleField, type ModuleKey, type ModuleSettings, type SettingsOf } from '../modules';
import { getSettings, setSetting } from './content';
import { commentRules, setSiteMode, siteMode } from './site-settings';
import { seoChanged } from './seo-config';

export interface ModuleState<K extends ModuleKey = ModuleKey> {
  enabled: boolean;
  settings: SettingsOf<K>;
  /** Açık/kapalı durumunun ya da bir ayarın panelden son değiştiği an; hiç değişmediyse null. */
  changedAt: number | null;
}
/** Tipi anahtara bağlı olmayan biçim: listeler ve genel kod (panel, kayıt) bunu kullanır. */
type AnyState = Omit<ModuleState, 'settings'> & { settings: ModuleSettings };

/** Modüle özgü davranış. `isOn` / `toggle`: açık/kapalı durumu modülün satırında değil başka bir yerde duruyorsa
 *  (bakım modu sitenin erişim durumudur; iletişim formu modüllerden önce de bir ayardı). `changed`: her kayıttan sonra. */
interface Hooks { isOn?: () => boolean; toggle?: (on: boolean) => void; changed?: () => void }
const HOOKS: Partial<Record<ModuleKey, Hooks>> = {
  // Özet'teki durum düğmesi ve Site → Erişim de aynı değeri değiştirir; tahmini dönüş geçince site kendiliğinden açılabilir.
  maintenance: { isOn: () => siteMode() === 'maintenance', toggle: (on) => setSiteMode(on ? 'maintenance' : 'open', { restore: true }) },
  contact: { isOn: () => commentRules().contactForm, toggle: (on) => setSetting('contactForm', on ? 'on' : 'off') },
  // SEO ayarlarına bağlı önbellekler (markdown çıktısı) modül açılıp kapanınca da tazelenir.
  seo: { changed: () => seoChanged() },
};

const rowKey = (key: ModuleKey) => `module:${key}`;
type All = Record<string, string | undefined>;

/** Kendi satırında duran ayarın değeri; satır yoksa `undefined` (varsayılan kullanılır). */
function fromSetting(f: ModuleField & { setting: string }, all: All): unknown {
  if ((f.type === 'text' || f.type === 'textarea') && f.localized) return Object.fromEntries(adminLanguages().map(({ code }) => [code, all[settingKey(f.setting, code)] ?? '']));
  const v = all[f.setting];
  if (f.type === 'boolean') return v === 'on' ? true : v === 'off' ? false : undefined;
  if (f.type === 'number') return v === undefined || v === '' ? undefined : Number(v);
  return v;
}

function toSetting(f: ModuleField & { setting: string }, value: ModuleSettings[string], before: ModuleSettings[string]) {
  if (typeof value === 'object') {
    // Yalnızca sitenin dilleri yazılır; başka bir kod gelirse yok sayılır.
    for (const { code } of adminLanguages()) if (value[code] !== undefined && value[code] !== (before as LocalizedText)[code]) setSetting(settingKey(f.setting, code), value[code]);
  } else if (value !== before) setSetting(f.setting, typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value));
}

const backed = (f: ModuleField): f is ModuleField & { setting: string } => Boolean(f.setting);

function read(key: ModuleKey): AnyState {
  const def = moduleDef(key)!;
  const all = getSettings();
  const raw = all[rowKey(key)];
  let parsed: { enabled?: unknown; settings?: unknown; changedAt?: unknown } = {};
  try {
    parsed = raw ? JSON.parse(raw) : raw === undefined ? legacy(key, all) : {};
  } catch {
    /* bozuk kayıt: varsayılanlar kullanılır */
  }
  const stored: Record<string, unknown> = parsed.settings && typeof parsed.settings === 'object' ? { ...parsed.settings } : {};
  for (const f of def.fields) if (backed(f)) stored[f.key] = fromSetting(f, all);
  return {
    // Kaydı olmayan modül açıktır: modüller eklenmeden önceki davranış korunur.
    // (İsteğe bağlı, sonradan eklenen modüller ise kapalı başlar.)
    enabled: parsed.enabled === undefined ? !def.defaultOff : parsed.enabled !== false,
    settings: normalizeSettings(def, stored),
    changedAt: typeof parsed.changedAt === 'number' ? parsed.changedAt : null,
  };
}

/** Modülden önceki ayarlar: E-bülten, Aboneler sayfasındaki aç/kapat ("newsletter") ve Site → Yayın'daki
 *  "announceDefault" satırlarından başlar. Modül bir kez kaydedilince yalnızca kendi satırı okunur. */
function legacy(key: ModuleKey, all: All): { enabled?: unknown; settings?: unknown } {
  if (key !== 'newsletter') return {};
  return { enabled: all.newsletter !== 'off', settings: { announceDefault: all.announceDefault === 'on' } };
}

// Modül durumu her sayfada (kategori listesi, kartlar) okunur: veri değişene kadar bellekte tutulur. Damgaya bağlı
// olduğu için ayar satırları dışarıdan değiştiğinde de (yedekten dönüş, kurulum sihirbazı) kendiliğinden tazelenir.
const cache = new Map<string, { stamp: string; at: number; value: AnyState }>();

function stateOf(key: ModuleKey): AnyState {
  const state = memo(cache, key, () => read(key));
  const isOn = HOOKS[key]?.isOn;
  return isOn ? { ...state, enabled: isOn() } : state;
}

export const moduleState = <K extends ModuleKey>(key: K) => stateOf(key) as unknown as ModuleState<K>;

/** Önbelleği boşaltır (testler). */
export const forgetModules = () => cache.clear();

export const moduleOn = (key: ModuleKey) => stateOf(key).enabled;

/** Modül açıksa aç/kapa ayarının değeri; kapalıysa false (ayarın etkisi modülle birlikte kalkar). */
export const moduleFlag = <K extends ModuleKey>(key: K, field: FlagOf<K>) => {
  const s = stateOf(key);
  return s.enabled && s.settings[field] === true;
};

/** Review modülünün sitede gösterdikleri. Kartlar, kayıt sayfası, RSS ve paylaşım görselleri buna bakar. */
export const reviewShows = () => ({ ratings: moduleFlag('review', 'ratings'), favorites: moduleFlag('review', 'favorites') });

/** Yeni yazıda "Abonelere duyur" açık mı başlasın. Modül kapalıyken de ayarın kendisine bakılır:
 *  o sırada açılan yazılar, modül yeniden açıldığında ayara uygun durumda olsun. */
export const announceDefault = () => moduleState('newsletter').settings.announceDefault;

/** Modülün sitede o an yayımladığı sayfalar (tanımındaki `pages`; modül kapalıyken yalnızca `stays` olanlar). */
export function modulePages(def: ModuleDef & { key: ModuleKey }): string[] {
  const s = stateOf(def.key);
  return (def.pages ?? []).filter((p) => p.stays || (s.enabled && (!p.when || s.settings[p.when] === true))).map((p) => p.page);
}

/** Kapalı modüllerin sayfaları: menüden ve site haritasından çıkar (adresleri 404 verir). */
export const moduleHiddenPages = (): string[] => MODULES.flatMap((m) => {
  const live = modulePages(m);
  return (m.pages ?? []).map((p) => p.page).filter((p) => !live.includes(p));
});

export class ModuleError extends UserError {}

/** Açık/kapalı ve ayarlar birlikte ya da ayrı ayrı değiştirilebilir; verilmeyen değer korunur.
 *  `reset`: anahtarlar, seçimler ve sayılar varsayılanına döner (metinler kalır). */
export function saveModule(key: unknown, input: { enabled?: unknown; settings?: unknown; reset?: unknown }) {
  const def = typeof key === 'string' ? moduleDef(key) : null;
  if (!def) throw new ModuleError(pt('Module not found.'));
  const hooks = HOOKS[def.key];
  const current = stateOf(def.key);
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : current.enabled;
  const settings = normalizeSettings(def, input.settings, input.reset === true ? defaultSettings(def, current.settings) : current.settings);
  const changed = enabled !== current.enabled || def.fields.some((f) => JSON.stringify(settings[f.key]) !== JSON.stringify(current.settings[f.key]));
  if (enabled !== current.enabled) hooks?.toggle?.(enabled);
  for (const f of def.fields) if (backed(f)) toSetting(f, settings[f.key]!, current.settings[f.key]!);
  const own = Object.fromEntries(def.fields.filter((f) => !backed(f)).map((f) => [f.key, settings[f.key]]));
  setSetting(rowKey(def.key), JSON.stringify({ enabled, settings: own, changedAt: changed ? Date.now() : current.changedAt }));
  hooks?.changed?.();
  return { def, before: current, after: stateOf(def.key) };
}

/** Modüller sayfasının satırları. */
export const moduleRows = () => MODULES.map((m) => ({ key: m.key, ...stateOf(m.key) }));
export type ModuleRow = ReturnType<typeof moduleRows>[number];
