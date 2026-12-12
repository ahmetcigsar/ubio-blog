/** Yönetim menüsü: yan menü, mobil menü ve ⌘K paleti aynı listeyi kullanır. */
import { Blocks, ChartColumn, SearchCheck, FileText, FolderTree, Globe, Inbox, Languages, LayoutDashboard, Library, Link2, ListOrdered, MailCheck, Server, ShieldCheck, type LucideIcon } from 'lucide-react';

export type NavKey = 'ozet' | 'istatistikler' | 'yazilar' | 'medya' | 'kategoriler' | 'listeler' | 'gelen' | 'aboneler' | 'site' | 'seo' | 'moduller' | 'diller' | 'baglantilar' | 'sistem' | 'guvenlik';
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
      { key: 'kategoriler', href: '/yonetim/kategoriler', label: 'Kategoriler', icon: FolderTree, keywords: 'kategori bölüm adres slug başlık review puan menü' },
      { key: 'listeler', href: '/yonetim/listeler', label: 'Listeler', icon: ListOrdered, keywords: 'liste sıralama en iyi en sevdiğim koleksiyon' },
    ],
  },
  {
    label: 'Etkileşim',
    items: [
      { key: 'gelen', href: '/yonetim/gelen', label: 'Gelen kutusu', icon: Inbox, keywords: 'yorum mesaj onay spam iletişim e-posta yanıt' },
      { key: 'aboneler', href: '/yonetim/aboneler', label: 'Aboneler', icon: MailCheck, keywords: 'abone e-posta bülten duyuru bildirim' },
    ],
  },
  {
    label: 'Ayarlar',
    items: [
      { key: 'site', href: '/yonetim/site', label: 'Site', icon: Globe, keywords: 'profil ad tanıtım hakkımda gizlilik kvkk sayfa' },
      { key: 'seo', href: '/yonetim/seo', label: 'SEO', icon: SearchCheck, keywords: 'seo arama motoru google başlık meta açıklama robots site haritası sitemap yönlendirme redirect 404 şema schema doğrulama search console indexnow rank math' },
      { key: 'moduller', href: '/yonetim/moduller', label: 'Modüller', icon: Blocks, keywords: 'modül eklenti özellik review puan favori aç kapat pasif' },
      { key: 'diller', href: '/yonetim/diller', label: 'Diller', icon: Languages, keywords: 'dil çeviri i18n ingilizce almanca language translation yerelleştirme' },
      { key: 'baglantilar', href: '/yonetim/baglantilar', label: 'Bağlantılar', icon: Link2, keywords: 'sosyal medya instagram takipçi link in bio' },
      { key: 'sistem', href: '/yonetim/sistem', label: 'Sistem', icon: Server, keywords: 'entegrasyon yedek r2 e-posta tmdb spotify görsel temizle' },
      { key: 'guvenlik', href: '/yonetim/guvenlik', label: 'Güvenlik', icon: ShieldCheck, keywords: 'passkey oturum hareket kaydı giriş çıkış' },
    ],
  },
];

/** Hızlı ekleme menüsü ve paletteki "Yeni" eylemleri: yazı, her kategori için kayıt ve liste. */
export interface CreateItem { href: string; label: string; tone: string; kind: 'post' | 'record' | 'list' }
export const createItems = (categories: { id: number; title: string; tone: string }[]): CreateItem[] => [
  { href: '/yonetim/yazilar/yeni', label: 'Yeni yazı', tone: 'write', kind: 'post' },
  ...categories.map((c) => ({ href: `/yonetim/medya/yeni?kategori=${c.id}`, label: c.title, tone: c.tone, kind: 'record' as const })),
  { href: '/yonetim/listeler/yeni', label: 'Liste', tone: 'signal', kind: 'list' },
];
