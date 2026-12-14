/** Yönetim menüsü: yan menü, mobil menü ve ⌘K paleti aynı listeyi kullanır. */
import { Blocks, ChartColumn, Images, SearchCheck, FileText, Files, FolderTree, Globe, Inbox, Languages, LayoutDashboard, Library, Link2, ListOrdered, MailCheck, Server, ShieldCheck, type LucideIcon } from 'lucide-react';

export type NavKey = 'ozet' | 'istatistikler' | 'yazilar' | 'medya' | 'gorseller' | 'kategoriler' | 'listeler' | 'sayfalar' | 'gelen' | 'aboneler' | 'site' | 'seo' | 'moduller' | 'diller' | 'baglantilar' | 'sistem' | 'guvenlik';
export interface NavItem { key: NavKey; href: string; label: string; icon: LucideIcon; keywords?: string }
export interface NavGroup { label: string | null; items: NavItem[] }

export const NAV: NavGroup[] = [
  {
    label: null,
    items: [
      { key: 'ozet', href: '/yonetim', label: 'Özet', icon: LayoutDashboard, keywords: 'ana sayfa panel dashboard' },
      { key: 'istatistikler', href: '/yonetim/istatistikler', label: 'İstatistikler', icon: ChartColumn, keywords: 'ziyaret görüntüleme trafik analiz sayfa tıklama abone etkinlik' },
    ],
  },
  {
    label: 'İçerik',
    items: [
      { key: 'yazilar', href: '/yonetim/yazilar', label: 'Yazılar', icon: FileText, keywords: 'blog post taslak' },
      { key: 'medya', href: '/yonetim/medya', label: 'Kayıtlar', icon: Library, keywords: 'film dizi kitap müzik izlediklerim okuduklarım dinlediklerim kayıt' },
      { key: 'gorseller', href: '/yonetim/gorseller', label: 'Medya', icon: Images, keywords: 'medya kütüphanesi görsel resim fotoğraf yükle alt metin kullanılmayan sil temizle galeri dosya' },
      { key: 'kategoriler', href: '/yonetim/kategoriler', label: 'Kategoriler', icon: FolderTree, keywords: 'kategori bölüm adres slug başlık review puan menü' },
      { key: 'listeler', href: '/yonetim/listeler', label: 'Listeler', icon: ListOrdered, keywords: 'liste sıralama en iyi en sevdiğim koleksiyon' },
      { key: 'sayfalar', href: '/yonetim/sayfalar', label: 'Sayfalar', icon: Files, keywords: 'sayfa serbest özgeçmiş cv kullandıklarım uses projeler şu sıralar now giriş metni hakkımda gizlilik kvkk portre' },
    ],
  },
  {
    label: 'Etkileşim',
    items: [
      { key: 'gelen', href: '/yonetim/gelen', label: 'Gelen kutusu', icon: Inbox, keywords: 'yorum mesaj onay spam iletişim e-posta yanıt' },
      { key: 'aboneler', href: '/yonetim/aboneler', label: 'E-bülten', icon: MailCheck, keywords: 'e-bülten ebülten bülten newsletter abone aboneler e-posta duyuru bildirim haftalık özet gönderim tıklama içe aktar csv' },
    ],
  },
  {
    label: 'Ayarlar',
    items: [
      { key: 'site', href: '/yonetim/site', label: 'Site', icon: Globe, keywords: 'kimlik profil ad tanıtım görünüm tema yazı tipi font simge favicon düzen menü duyuru alt bilgi yayın rss bakım parola yorum spam bildirim iletişim' },
      { key: 'seo', href: '/yonetim/seo', label: 'SEO', icon: SearchCheck, keywords: 'seo arama motoru google başlık meta açıklama robots site haritası sitemap yönlendirme redirect 404 şema schema doğrulama search console indexnow rank math' },
      { key: 'moduller', href: '/yonetim/moduller', label: 'Modüller', icon: Blocks, keywords: 'modül eklenti özellik review puan favori e-bülten bülten newsletter aç kapat pasif' },
      { key: 'diller', href: '/yonetim/diller', label: 'Diller', icon: Languages, keywords: 'dil çeviri i18n ingilizce almanca language translation yerelleştirme' },
      { key: 'baglantilar', href: '/yonetim/baglantilar', label: 'Bağlantılar', icon: Link2, keywords: 'sosyal medya instagram takipçi link in bio' },
      { key: 'sistem', href: '/yonetim/sistem', label: 'Sistem', icon: Server, keywords: 'entegrasyon yedek dışa aktar indir zip r2 e-posta tmdb spotify youtube turnstile sunucu hata günlük durum' },
      { key: 'guvenlik', href: '/yonetim/guvenlik', label: 'Güvenlik', icon: ShieldCheck, keywords: 'passkey oturum hareket kaydı giriş çıkış' },
    ],
  },
];

/** ⌘K paletinde ayarların kendisi: sayfa adını bilmeden "favicon", "bakım modu" gibi aramalarla bölüme gidilir. */
export interface SettingLink { href: string; label: string; keywords: string }
export const SETTING_LINKS: SettingLink[] = [
  { href: '/yonetim/site?bolum=kimlik', label: 'Site → Kimlik', keywords: 'ad isim unvan meslek tanıtım cümlesi profil görseli avatar site simgesi favicon ikon' },
  { href: '/yonetim/site?bolum=gorunum', label: 'Site → Görünüm', keywords: 'tema koyu açık renk vurgu yazı tipi font aile kalınlık boyut google fonts başlık' },
  { href: '/yonetim/site?bolum=duzen', label: 'Site → Düzen', keywords: 'menü sıra sırala gizle ek bağlantı ana sayfa karo bento duyuru bandı alt bilgi footer' },
  { href: '/yonetim/site?bolum=yayin', label: 'Site → Yayın', keywords: 'yakında parola parolalı gizli site erişim kapat sayfa başına yazı sayfalama rss akış tam metin özet' },
  { href: '/yonetim/moduller/bakim-modu', label: 'Modüller → Bakım modu', keywords: 'bakım modu bakım sayfası şablon geri sayım tahmini dönüş site kapat yakında' },
  { href: '/yonetim/site?bolum=yorumlar', label: 'Site → Yorumlar ve iletişim', keywords: 'yorum kapat gün onay güvenilen spam kelime bağlantı sınırı engel engellenen bildirim e-posta iletişim formu' },
  { href: '/yonetim/sayfalar/hakkimda', label: 'Sayfalar → Hakkımda', keywords: 'hakkımda sayfası biyografi metin portre fotoğraf' },
  { href: '/yonetim/sayfalar/gizlilik', label: 'Sayfalar → Gizlilik', keywords: 'gizlilik kvkk aydınlatma metni çerez' },
  { href: '/yonetim/sistem?bolum=entegrasyonlar', label: 'Sistem → Entegrasyonlar', keywords: 'entegrasyon dene r2 depolama e-posta turnstile bot koruması tmdb spotify youtube open library analytics yapay zekâ anahtar ortam değişkeni' },
  { href: '/yonetim/sistem?bolum=yedek', label: 'Sistem → Yedek ve dışa aktarma', keywords: 'yedek yedekle veritabanı geri yükle indir dışa aktar zip markdown json csv' },
  { href: '/yonetim/sistem?bolum=durum', label: 'Sistem → Durum', keywords: 'sunucu hata hatalar günlük log node sürüm veritabanı boyutu ortam' },
  { href: '/yonetim/gorseller?f=unused', label: 'Medya → Kullanılmayan görseller', keywords: 'kullanılmayan görsel temizle sil depolama yer' },
  { href: '/yonetim/moduller/e-bulten', label: 'Modüller → E-bülten', keywords: 'e-bülten ebülten bülten newsletter abonelik formu aç kapat abonelere duyur yeni yazı e-posta varsayılan' },
  { href: '/yonetim/moduller/review', label: 'Modüller → Review', keywords: 'review puan favori durum sitede göster gizle' },
  { href: '/yonetim/moduller/yapay-zeka', label: 'Modüller → Yapay zekâ yardımı', keywords: 'yapay zekâ ai claude chatgpt openai gemini sağlayıcı çeviri özet yedek' },
  { href: '/yonetim/moduller/webmention', label: 'Modüller → Webmention', keywords: 'webmention bahsetme indieweb geri bağlantı' },
];

/** Hızlı ekleme menüsü ve paletteki "Yeni" eylemleri: yazı, fikir, her kategori için kayıt ve liste.
 *  Fikir bir sayfa değil: #fikir adresi panelin her sayfasında hızlı fikir penceresini açar (bkz. layouts/Admin.astro). */
export interface CreateItem { href: string; label: string; tone: string; kind: 'post' | 'idea' | 'record' | 'list' }
export const IDEA_HASH = '#fikir';
export const createItems = (categories: { id: number; title: string; tone: string }[]): CreateItem[] => [
  { href: '/yonetim/yazilar/yeni', label: 'Yeni yazı', tone: 'write', kind: 'post' },
  { href: IDEA_HASH, label: 'Fikir not al', tone: 'caution', kind: 'idea' },
  ...categories.map((c) => ({ href: `/yonetim/medya/yeni?kategori=${c.id}`, label: c.title, tone: c.tone, kind: 'record' as const })),
  { href: '/yonetim/listeler/yeni', label: 'Liste', tone: 'signal', kind: 'list' },
];
