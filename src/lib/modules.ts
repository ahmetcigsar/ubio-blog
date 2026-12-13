// Modüller: sitenin açılıp kapatılabilen özellikleri. Panel → Modüller bu listeyi gösterir.
// Yeni bir modül eklemek için buraya bir tanım ekleyin; açık/kapalı durumu ve ayarları
// `settings` tablosunda `module:<anahtar>` altında JSON olarak tutulur (bkz. lib/server/modules).
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type ModuleKey = 'review' | 'seo' | 'newsletter' | 'webmention' | 'ai';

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
  /** Hiç kaydedilmemişken kapalı başlar (sonradan eklenen, isteğe bağlı modüller). */
  defaultOff?: boolean;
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
    summary: 'Ziyaretçiler e-postalarıyla abone olur (çift onaylı). Yeni yazılar abonelere tek tek ya da haftalık özetle duyurulur; panelden ayrıca bülten yazıp gönderebilirsiniz. Bağlantı tıklamaları kişiye bağlanmadan sayılır.',
    offNote: 'Pasifken abonelik formu sitede görünmez, yeni yazılar duyurulmaz, süren gönderimler durur ve düzenleyicideki “Abonelere duyur” anahtarı gizlenir. Aboneler ve gönderimler silinmez; modül açılınca gönderim kaldığı yerden sürer. Çıkış bağlantıları her zaman çalışır.',
    fields: [
      {
        key: 'frequency', type: 'select', label: 'Yeni yazılar nasıl duyurulsun', default: 'each',
        hint: 'Haftalık özette o hafta yayımlanan yazılar tek e-postada toplanır; sık yazdığınız dönemlerde abonelerin gelen kutusu dolmaz.',
        options: [{ value: 'each', label: 'Her yazı ayrı' }, { value: 'weekly', label: 'Haftalık özet' }],
      },
      {
        key: 'digestDay', type: 'select', label: 'Haftalık özetin günü', default: '1',
        hint: 'Özet o gün İstanbul saatiyle 09.00’da gider. Yalnızca “Haftalık özet” seçiliyken geçerlidir.',
        options: [
          { value: '1', label: 'Pazartesi' }, { value: '2', label: 'Salı' }, { value: '3', label: 'Çarşamba' }, { value: '4', label: 'Perşembe' },
          { value: '5', label: 'Cuma' }, { value: '6', label: 'Cumartesi' }, { value: '0', label: 'Pazar' },
        ],
      },
      { key: 'announceDefault', type: 'boolean', label: 'Yeni yazılarda “Abonelere duyur” açık başlasın', hint: 'Kapalıyken her yazıda duyuruyu düzenleyiciden ayrıca açarsınız.', default: false },
      { key: 'archive', type: 'boolean', label: 'Gönderilen bültenleri sitede yayımla', hint: 'Açıkken panelden yazıp gönderdiğiniz bültenler /bulten adresinde okunabilir (yazı duyuruları ve haftalık özetler zaten sitede olduğundan listelenmez). Abone olmayı düşünenler ne alacaklarını görür.', default: false },
    ],
  },
  {
    key: 'webmention',
    title: 'Webmention',
    summary: 'Başka bir site (blog, IndieWeb) yazınıza bağlantı verip bunu webmention ile bildirdiğinde, bahsetme yorumlarla birlikte onayınıza düşer; onaylarsanız yazının altında bağlantısıyla görünür. Sayfalara webmention adresi eklenir.',
    offNote: 'Kapalıyken webmention adresi sayfalardan kalkar ve gelen bildirimler kabul edilmez. Onaylanmış bahsetmeler yorum olarak kalır.',
    fields: [],
    defaultOff: true,
  },
  {
    key: 'ai',
    title: 'Yapay zekâ yardımı',
    summary: 'Yazı düzenleyicisinde çeviri, özet ve SEO önerileri, seçili metni kısaltma/sadeleştirme/imla düzeltme; kayıt notlarını çevirme ve görsellere alt metin önerme. Claude, ChatGPT ya da Gemini ile çalışır (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY); metin yalnızca düğmeye bastığınızda, seçili sağlayıcıya gönderilir.',
    offNote: 'Kapalıyken yapay zekâ düğmeleri panelden kalkar ve hiçbir sağlayıcıya bir şey gönderilmez. Anahtarlar tanımlı kalabilir.',
    fields: [
      {
        key: 'provider', type: 'select', label: 'Sağlayıcı', default: 'auto',
        hint: 'Seçilen sağlayıcının anahtarı tanımlı değilse anahtarı olan ilk sağlayıcı kullanılır. Hangi anahtarların tanımlı olduğunu Sistem → Entegrasyonlar’da görebilir, hepsini oradan deneyebilirsiniz.',
        options: [
          { value: 'auto', label: 'Otomatik (Claude → ChatGPT → Gemini)' },
          { value: 'claude', label: 'Claude (Anthropic)' },
          { value: 'openai', label: 'ChatGPT (OpenAI)' },
          { value: 'gemini', label: 'Gemini (Google)' },
        ],
      },
      { key: 'fallback', type: 'boolean', label: 'Sağlayıcı yanıt vermezse diğerini dene', hint: 'Bağlantı kurulamazsa, istek sınırı dolarsa ya da sağlayıcı geçici bir hata verirse istek, anahtarı tanımlı sıradaki sağlayıcıyla yeniden gönderilir. Model metni reddederse ya da anahtar geçersizse geçilmez.', default: true },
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
