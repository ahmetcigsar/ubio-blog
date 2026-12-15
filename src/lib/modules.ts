import { adm } from './admin-path';
// Modüller: sitenin açılıp kapatılabilen özellikleri. Panel → Modüller bu listeyi gösterir.
// Yeni bir modül eklemek için buraya bir tanım ekleyin; açık/kapalı durumu ve ayarları
// `settings` tablosunda `module:<anahtar>` altında JSON olarak tutulur (bkz. lib/server/modules).
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type ModuleKey = 'review' | 'seo' | 'newsletter' | 'webmention' | 'ai' | 'maintenance';

/** Modül ayarı. Şimdilik iki biçim yeter: aç/kapa ve seçenek listesi. */
export type ModuleField =
  | { key: string; type: 'boolean'; label: string; hint?: string; default: boolean; when?: FieldWhen }
  | { key: string; type: 'select'; label: string; hint?: string; default: string; options: { value: string; label: string }[]; when?: FieldWhen };

/** Ayar yalnızca başka bir ayar bu değerdeyken anlamlıysa (örn. özet günü yalnızca haftalık özette). */
export interface FieldWhen { field: string; value: string | boolean }

export type ModuleSettings = Record<string, boolean | string>;

export interface ModuleDef {
  key: ModuleKey;
  /** Paneldeki adresi: /yonetim/moduller/<slug>. */
  slug: string;
  title: string;
  /** Listede adın altındaki kısa tanım. */
  short: string;
  /** Modülün ne yaptığı (modül sayfasında). */
  summary: string;
  /** Kapatılınca ne olur: veri silinmez, yalnızca gizlenir. */
  offNote: string;
  fields: ModuleField[];
  /** Ayarları kendi sayfasında olan modül (örn. SEO): listedeki satırı o sayfaya gider. */
  settingsHref?: string;
  /** Hiç kaydedilmemişken kapalı başlar (sonradan eklenen, isteğe bağlı modüller). */
  defaultOff?: boolean;
}

export const MODULES: ModuleDef[] = [
  {
    key: 'review',
    slug: 'review',
    title: 'Review',
    short: 'Kayıtlara puan, durum ve favori',
    summary: 'Kategorilerdeki kayıtlara puan, durum (bitti, şu sıralar, listemde), tekrar sayısı, favori, yıl ve “kim” alanı ekler; Şu sıralar ve İstatistik sayfalarını besler.',
    offNote: 'Bu alanlar panelde ve sitede gizli, Şu sıralar ve İstatistik sayfaları yayında değil. Puanlar ve diğer bilgiler silinmedi; modül açılınca geri gelir.',
    fields: [
      { key: 'ratings', type: 'boolean', label: 'Puanları sitede göster', hint: 'Kapalıyken puanlar yalnızca panelde görünür.', default: true },
      { key: 'favorites', type: 'boolean', label: 'Favorileri sitede göster', hint: 'Kapalıyken kalp işareti ve Favoriler süzgeci gizlenir.', default: true },
    ],
  },
  {
    key: 'seo',
    slug: 'seo',
    title: 'SEO',
    short: 'Başlıklar ve site haritası',
    summary: 'Başlık şablonları, dizin kuralları, robots.txt, site haritası, yapılandırılmış veri, paylaşım kartları, doğrulama kodları, yönlendirmeler, 404 izleyici ve IndexNow tek yerden yönetilir.',
    offNote: 'Site yerleşik varsayılanlarla çalışıyor: özel başlık şablonları, dizin kuralları, robots.txt eklemeleri ve 404 kaydı devre dışı. Doğrulama kodları ve yönlendirmeler çalışıyor; ayarlar silinmedi.',
    fields: [],
    settingsHref: '/seo',
  },
  {
    key: 'newsletter',
    slug: 'e-bulten',
    title: 'E-bülten',
    short: 'Abonelik ve bülten gönderimi',
    summary: 'Ziyaretçiler e-postalarıyla abone olur (çift onaylı). Yeni yazılar abonelere tek tek ya da haftalık özetle duyurulur; panelden ayrıca bülten yazıp gönderebilirsiniz.',
    offNote: 'Abonelik formu sitede görünmüyor, yeni yazılar duyurulmuyor ve süren gönderimler durdu. Aboneler ve gönderimler silinmedi; modül açılınca gönderim kaldığı yerden sürer.',
    fields: [
      {
        key: 'frequency', type: 'select', label: 'Yeni yazılar nasıl duyurulsun', default: 'each',
        hint: 'Haftalık özette o haftanın yazıları tek e-postada toplanır.',
        options: [{ value: 'each', label: 'Her yazı ayrı' }, { value: 'weekly', label: 'Haftalık özet' }],
      },
      {
        key: 'digestDay', type: 'select', label: 'Haftalık özetin günü', default: '1',
        hint: 'Özet o gün sitenin saat dilimiyle 09.00’da gider.', when: { field: 'frequency', value: 'weekly' },
        options: [
          { value: '1', label: 'Pazartesi' }, { value: '2', label: 'Salı' }, { value: '3', label: 'Çarşamba' }, { value: '4', label: 'Perşembe' },
          { value: '5', label: 'Cuma' }, { value: '6', label: 'Cumartesi' }, { value: '0', label: 'Pazar' },
        ],
      },
      { key: 'announceDefault', type: 'boolean', label: 'Yeni yazılarda “Abonelere duyur” açık başlasın', default: false },
      { key: 'archive', type: 'boolean', label: 'Gönderilen bültenleri sitede yayımla', hint: 'Panelden yazdığınız bültenler /bulten adresinde okunur.', default: false },
    ],
  },
  {
    key: 'webmention',
    slug: 'webmention',
    title: 'Webmention',
    short: 'Başka sitelerden bahsetmeler',
    summary: 'Başka bir site (blog, IndieWeb) yazınıza bağlantı verip bunu webmention ile bildirdiğinde, bahsetme yorumlarla birlikte onayınıza düşer; onaylarsanız yazının altında bağlantısıyla görünür.',
    offNote: 'Webmention adresi sayfalarda yok ve gelen bildirimler kabul edilmiyor. Onaylanmış bahsetmeler yorum olarak duruyor.',
    fields: [],
    defaultOff: true,
  },
  {
    key: 'ai',
    slug: 'yapay-zeka',
    title: 'Yapay zekâ yardımı',
    short: 'Çeviri, özet ve metin önerileri',
    summary: 'Yazı düzenleyicisinde çeviri, özet ve SEO önerileri, seçili metni kısaltma, sadeleştirme ve imla düzeltme; kayıt notlarını çevirme ve görsellere alt metin önerme. Metin yalnızca düğmeye bastığınızda seçili sağlayıcıya gönderilir.',
    offNote: 'Yapay zekâ düğmeleri panelde yok ve hiçbir sağlayıcıya bir şey gönderilmiyor. Anahtarlar tanımlı kalabilir.',
    fields: [
      {
        key: 'provider', type: 'select', label: 'Sağlayıcı', default: 'auto',
        hint: 'Seçilenin anahtarı tanımlı değilse anahtarı olan ilk sağlayıcı kullanılır.',
        options: [
          { value: 'auto', label: 'Otomatik (Claude → ChatGPT → Gemini)' },
          { value: 'claude', label: 'Claude (Anthropic)' },
          { value: 'openai', label: 'ChatGPT (OpenAI)' },
          { value: 'gemini', label: 'Gemini (Google)' },
        ],
      },
      { key: 'fallback', type: 'boolean', label: 'Sağlayıcı yanıt vermezse diğerini dene', hint: 'Geçici bir hatada istek, anahtarı tanımlı sıradaki sağlayıcıyla yinelenir.', default: true },
    ],
  },
  {
    key: 'maintenance',
    slug: 'bakim-modu',
    title: 'Bakım modu',
    short: 'Siteyi geçici olarak kapatır',
    summary: 'Açıkken ziyaretçiler siteyi değil, seçtiğiniz şablondaki bakım sayfasını görür (503 ile: arama motorları sayfaları dizinden düşürmez). Siz oturum açıkken siteyi her zaman görürsünüz; panel açık kalır.',
    offNote: 'Site ziyaretçilere açık. Bakım sayfasının şablonu ve metinleri kayıtlı; modül açılınca hemen yayına girer.',
    fields: [],
    defaultOff: true,
  },
];

/** Review: kayıt "Şu sıralar"a (başladım) ya da "Bitti"ye (bitirdim) geçince tarihi o güne çekilir;
 *  böylece arşivde doğru yılda ve "Son bitenler"de görünür. "Listemde"ye geçiş tarihi değiştirmez. */
export const statusMovesDate = (from: string, to: string) => from !== to && to !== 'planned';

export const moduleDef = (key: string) => MODULES.find((m) => m.key === key) ?? null;
export const moduleBySlug = (slug: string) => MODULES.find((m) => m.slug === slug) ?? null;
/** Listedeki satırın gittiği yer: ayarları kendi sayfasında olan modülde o sayfa. */
export const moduleHref = (def: ModuleDef) => adm(def.settingsHref ?? `/moduller/${def.slug}`);

/** Kayıtlı değerleri tanımdaki ayarlarla birleştirir: bilinmeyen anahtarlar atılır, eksikler varsayılanı alır. */
export function normalizeSettings(def: ModuleDef, raw: unknown, base?: ModuleSettings): ModuleSettings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: ModuleSettings = {};
  for (const f of def.fields) {
    const v = f.key in input ? input[f.key] : base?.[f.key];
    if (f.type === 'boolean') out[f.key] = typeof v === 'boolean' ? v : f.default;
    else out[f.key] = typeof v === 'string' && f.options.some((o) => o.value === v) ? v : f.default;
  }
  return out;
}
