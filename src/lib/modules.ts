// Modüller: sitenin açılıp kapatılabilen özellikleri. Panel → Modüller bu listeyi gösterir.
// Yeni bir modül eklemek için buraya bir tanım ekleyin; açık/kapalı durumu ve ayarları
// `settings` tablosunda `module:<anahtar>` altında JSON olarak tutulur (bkz. lib/server/modules).
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type ModuleKey = 'review' | 'seo' | 'newsletter';

/** Modül ayarı. Şimdilik iki biçim yeter: aç/kapa ve seçenek listesi. */
export type ModuleField =
  | { key: string; type: 'boolean'; label: string; hint?: string; default: boolean }
  | { key: string; type: 'select'; label: string; hint?: string; default: string; options: { value: string; label: string }[] };

export type ModuleSettings = Record<string, boolean | string>;

export interface ModuleDef {
  key: ModuleKey;
  title: string;
  /** Modülün ne yaptığı, tek cümle. */
  summary: string;
  /** Kapatılınca ne olur: veri silinmez, yalnızca gizlenir. */
  offNote: string;
  fields: ModuleField[];
  /** Ayarları kendi sayfasında olan modül (örn. SEO): kartta o sayfaya bağlantı verilir. */
  settingsHref?: string;
}

export const MODULES: ModuleDef[] = [
  {
    key: 'review',
    title: 'Review',
    summary: 'Kategorilerdeki kayıtlara puan, durum (bitti, şu sıralar, listemde), tekrar sayısı, favori, yıl ve “kim” alanı ekler; Şu sıralar ve İstatistik sayfalarını besler.',
    offNote: 'Kapalıyken bu alanlar panelde ve sitede gizlenir, Şu sıralar ve İstatistik sayfaları yayından kalkar. Puanlar ve diğer bilgiler silinmez; modül yeniden açılınca geri gelir.',
    fields: [
      { key: 'ratings', type: 'boolean', label: 'Puanları sitede göster', hint: 'Kapalıyken puanlar yalnızca panelde görünür: kartlarda, kayıt sayfasında, paylaşım görselinde, RSS’te ve İstatistik’te yer almaz.', default: true },
      { key: 'favorites', type: 'boolean', label: 'Favorileri sitede göster', hint: 'Kapalıyken kartlardaki kalp işareti, kayıt sayfasındaki “Favori” etiketi ve kategori sayfasındaki Favoriler süzgeci gizlenir.', default: true },
    ],
  },
  {
    key: 'seo',
    title: 'SEO',
    summary: 'Başlık şablonları, dizin kuralları, robots.txt, site haritası, yapılandırılmış veri, paylaşım kartları, doğrulama kodları, yönlendirmeler, 404 izleyici ve IndexNow tek yerden yönetilir.',
    offNote: 'Pasifken site yerleşik varsayılanlarla çalışır: özel başlık şablonları, dizin kuralları, robots.txt eklemeleri, bağlantı ayarları ve 404 kaydı devre dışı kalır. Doğrulama kodları ve yönlendirmeler çalışmaya devam eder; ayarlar silinmez.',
    fields: [],
    settingsHref: '/yonetim/seo',
  },
  {
    key: 'newsletter',
    title: 'E-bülten',
    summary: 'Ziyaretçiler e-postalarıyla abone olur (çift onaylı); yeni bir yazı yayımlandığında onaylı abonelere e-postayla duyurulur. Abonelik formu yazıların sonunda, alt bilgide ve abonelik sayfasında durur.',
    offNote: 'Pasifken abonelik formu sitede görünmez, yeni yazılar abonelere duyurulmaz ve düzenleyicideki “Abonelere duyur” anahtarı gizlenir. Aboneler silinmez; e-postalarındaki çıkış bağlantısı çalışmaya devam eder.',
    fields: [
      { key: 'announceDefault', type: 'boolean', label: 'Yeni yazılarda “Abonelere duyur” açık başlasın', hint: 'Kapalıyken her yazıda duyuruyu düzenleyiciden ayrıca açarsınız. Duyuru, yazı yayımlandıktan 10–15 dakika sonra bir kez gider.', default: false },
    ],
  },
];

/** Review: kayıt "Şu sıralar"a (başladım) ya da "Bitti"ye (bitirdim) geçince tarihi o güne çekilir;
 *  böylece arşivde doğru yılda ve "Son bitenler"de görünür. "Listemde"ye geçiş tarihi değiştirmez. */
export const statusMovesDate = (from: string, to: string) => from !== to && to !== 'planned';

export const moduleDef = (key: string) => MODULES.find((m) => m.key === key) ?? null;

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
