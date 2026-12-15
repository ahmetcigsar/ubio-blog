/** Yönetim menüsü: yan menü, mobil menü ve ⌘K paleti aynı listeyi kullanır. */
import { adm } from '../../lib/admin-path';
import { Blocks, ChartColumn, Images, SearchCheck, FileText, Files, FolderTree, Globe, Inbox, Languages, LayoutDashboard, Library, Link2, ListOrdered, MailCheck, Server, ShieldCheck, type LucideIcon } from 'lucide-react';

export type NavKey = 'ozet' | 'istatistikler' | 'yazilar' | 'medya' | 'gorseller' | 'kategoriler' | 'listeler' | 'sayfalar' | 'gelen' | 'aboneler' | 'site' | 'seo' | 'moduller' | 'diller' | 'baglantilar' | 'sistem' | 'guvenlik';
export interface NavItem { key: NavKey; href: string; label: string; icon: LucideIcon; keywords?: string }
export interface NavGroup { label: string | null; items: NavItem[] }

// Adresler panel içi yollardır ('' = Özet); panelin adresi istek anında eklenir (bkz. nav, settingLinks).
const NAV_ITEMS: NavGroup[] = [
  {
    label: null,
    items: [
      { key: 'ozet', href: '', label: 'Özet', icon: LayoutDashboard, keywords: 'ana sayfa panel dashboard' },
      { key: 'istatistikler', href: '/stats', label: 'İstatistikler', icon: ChartColumn, keywords: 'ziyaret görüntüleme trafik analiz sayfa tıklama abone etkinlik' },
    ],
  },
  {
    label: 'İçerik',
    items: [
      { key: 'yazilar', href: '/posts', label: 'Yazılar', icon: FileText, keywords: 'blog post taslak' },
      { key: 'medya', href: '/entries', label: 'Kayıtlar', icon: Library, keywords: 'film dizi kitap müzik izlediklerim okuduklarım dinlediklerim kayıt' },
      { key: 'gorseller', href: '/media', label: 'Medya', icon: Images, keywords: 'medya kütüphanesi görsel resim fotoğraf yükle alt metin kullanılmayan sil temizle galeri dosya' },
      { key: 'kategoriler', href: '/categories', label: 'Kategoriler', icon: FolderTree, keywords: 'kategori bölüm adres slug başlık review puan menü' },
      { key: 'listeler', href: '/lists', label: 'Listeler', icon: ListOrdered, keywords: 'liste sıralama en iyi en sevdiğim koleksiyon' },
      { key: 'sayfalar', href: '/pages', label: 'Sayfalar', icon: Files, keywords: 'sayfa serbest özgeçmiş cv kullandıklarım uses projeler şu sıralar now giriş metni hakkımda gizlilik kvkk portre' },
    ],
  },
  {
    label: 'Etkileşim',
    items: [
      { key: 'gelen', href: '/inbox', label: 'Gelen kutusu', icon: Inbox, keywords: 'yorum mesaj onay spam iletişim e-posta yanıt' },
      { key: 'aboneler', href: '/subscribers', label: 'E-bülten', icon: MailCheck, keywords: 'e-bülten ebülten bülten newsletter abone aboneler e-posta duyuru bildirim haftalık özet gönderim tıklama içe aktar csv' },
    ],
  },
  {
    label: 'Ayarlar',
    items: [
      { key: 'site', href: '/site', label: 'Site', icon: Globe, keywords: 'kimlik profil ad tanıtım görünüm tema yazı tipi font simge favicon düzen menü duyuru alt bilgi yayın rss bakım parola yorum spam bildirim iletişim' },
      { key: 'seo', href: '/seo', label: 'SEO', icon: SearchCheck, keywords: 'seo arama motoru google başlık meta açıklama robots site haritası sitemap yönlendirme redirect 404 şema schema doğrulama search console indexnow rank math' },
      { key: 'moduller', href: '/modules', label: 'Modüller', icon: Blocks, keywords: 'modül eklenti özellik review puan favori e-bülten bülten newsletter aç kapat pasif' },
      { key: 'diller', href: '/languages', label: 'Diller', icon: Languages, keywords: 'dil çeviri i18n ingilizce almanca language translation yerelleştirme' },
      { key: 'baglantilar', href: '/links', label: 'Bağlantılar', icon: Link2, keywords: 'sosyal medya instagram takipçi link in bio' },
      { key: 'sistem', href: '/system', label: 'Sistem', icon: Server, keywords: 'entegrasyon yedek dışa aktar indir zip r2 e-posta tmdb spotify youtube turnstile sunucu hata günlük durum' },
      { key: 'guvenlik', href: '/security', label: 'Güvenlik', icon: ShieldCheck, keywords: 'passkey oturum hareket kaydı giriş çıkış' },
    ],
  },
];

/** ⌘K paletinde ayarların kendisi: sayfa adını bilmeden "favicon", "bakım modu" gibi aramalarla bölüme gidilir. */
export interface SettingLink { href: string; label: string; keywords: string }
const SETTING_ITEMS: SettingLink[] = [
  { href: '/site?section=identity', label: 'Site → Kimlik', keywords: 'ad isim unvan meslek tanıtım cümlesi profil görseli avatar site simgesi favicon ikon' },
  { href: '/site?section=appearance', label: 'Site → Görünüm', keywords: 'tema koyu açık renk vurgu yazı tipi font aile kalınlık boyut google fonts başlık' },
  { href: '/site?section=layout', label: 'Site → Düzen', keywords: 'menü sıra sırala gizle ek bağlantı ana sayfa karo bento duyuru bandı alt bilgi footer' },
  { href: '/site?section=publishing', label: 'Site → Yayın', keywords: 'yakında parola parolalı gizli site erişim kapat sayfa başına yazı sayfalama rss akış tam metin özet' },
  { href: '/modules/maintenance', label: 'Modüller → Bakım modu', keywords: 'bakım modu bakım sayfası şablon geri sayım tahmini dönüş site kapat yakında' },
  { href: '/site?section=comments', label: 'Site → Yorumlar ve iletişim', keywords: 'yorum kapat gün onay güvenilen spam kelime bağlantı sınırı engel engellenen bildirim e-posta iletişim formu' },
  { href: '/pages/about', label: 'Sayfalar → Hakkımda', keywords: 'hakkımda sayfası biyografi metin portre fotoğraf' },
  { href: '/pages/privacy', label: 'Sayfalar → Gizlilik', keywords: 'gizlilik kvkk aydınlatma metni çerez' },
  { href: '/system?section=integrations', label: 'Sistem → Entegrasyonlar', keywords: 'entegrasyon dene r2 depolama e-posta turnstile bot koruması tmdb spotify youtube open library analytics yapay zekâ anahtar ortam değişkeni' },
  { href: '/system?section=backup', label: 'Sistem → Yedek ve dışa aktarma', keywords: 'yedek yedekle veritabanı geri yükle indir dışa aktar zip markdown json csv' },
  { href: '/system?section=status', label: 'Sistem → Durum', keywords: 'sunucu hata hatalar günlük log node sürüm veritabanı boyutu ortam' },
  { href: '/media?filter=unused', label: 'Medya → Kullanılmayan görseller', keywords: 'kullanılmayan görsel temizle sil depolama yer' },
  { href: '/modules/newsletter', label: 'Modüller → E-bülten', keywords: 'e-bülten ebülten bülten newsletter abonelik formu aç kapat abonelere duyur yeni yazı e-posta varsayılan' },
  { href: '/modules/review', label: 'Modüller → Review', keywords: 'review puan favori durum sitede göster gizle' },
  { href: '/modules/ai', label: 'Modüller → Yapay zekâ yardımı', keywords: 'yapay zekâ ai claude chatgpt openai gemini sağlayıcı çeviri özet yedek' },
  { href: '/modules/webmention', label: 'Modüller → Webmention', keywords: 'webmention bahsetme indieweb geri bağlantı' },
];

/** Menü, panelin geçerli adresiyle. Modül yüklenirken değil her kullanımda hesaplanır: adres sonradan değişebilir. */
export const nav = (): NavGroup[] => NAV_ITEMS.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, href: adm(i.href) })) }));
export const settingLinks = (): SettingLink[] => SETTING_ITEMS.map((x) => ({ ...x, href: adm(x.href) }));

/** Hızlı ekleme menüsü ve paletteki "Yeni" eylemleri: yazı, fikir, her kategori için kayıt ve liste.
 *  Fikir bir sayfa değil: #fikir adresi panelin her sayfasında hızlı fikir penceresini açar (bkz. layouts/Admin.astro). */
export interface CreateItem { href: string; label: string; tone: string; kind: 'post' | 'idea' | 'record' | 'list' }
export const IDEA_HASH = '#fikir';
export const createItems = (categories: { id: number; title: string; tone: string }[]): CreateItem[] => [
  { href: adm('/posts/new'), label: 'Yeni yazı', tone: 'write', kind: 'post' },
  { href: IDEA_HASH, label: 'Fikir not al', tone: 'caution', kind: 'idea' },
  ...categories.map((c) => ({ href: adm(`/entries/new?category=${c.id}`), label: c.title, tone: c.tone, kind: 'record' as const })),
  { href: adm('/lists/new'), label: 'Liste', tone: 'signal', kind: 'list' },
];
