/** Yönetim menüsü: yan menü, mobil menü ve ⌘K paleti aynı listeyi kullanır. */
import {
  FileText,
  Globe,
  Inbox,
  LayoutDashboard,
  Library,
  Mail,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

export type NavKey = 'ozet' | 'yazilar' | 'medya' | 'yorumlar' | 'mesajlar' | 'site' | 'guvenlik';
export interface NavItem { key: NavKey; href: string; label: string; icon: LucideIcon; keywords?: string }
export interface NavGroup { label: string | null; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: null, items: [{ key: 'ozet', href: '/yonetim', label: 'Özet', icon: LayoutDashboard, keywords: 'ana sayfa panel dashboard' }] },
  {
    label: 'İçerik',
    items: [
      { key: 'yazilar', href: '/yonetim/yazilar', label: 'Yazılar', icon: FileText, keywords: 'blog post taslak' },
      { key: 'medya', href: '/yonetim/medya', label: 'Kayıtlar', icon: Library, keywords: 'film dizi kitap müzik izlediklerim okuduklarım dinlediklerim' },
    ],
  },
  {
    label: 'Gelen',
    items: [
      { key: 'yorumlar', href: '/yonetim/yorumlar', label: 'Yorumlar', icon: Inbox, keywords: 'onay spam' },
      { key: 'mesajlar', href: '/yonetim/mesajlar', label: 'Mesajlar', icon: Mail, keywords: 'iletişim e-posta' },
    ],
  },
  {
    label: 'Ayarlar',
    items: [
      { key: 'site', href: '/yonetim/site', label: 'Site', icon: Globe, keywords: 'hakkımda gizlilik bağlantılar sosyal takipçi profil' },
      { key: 'guvenlik', href: '/yonetim/guvenlik', label: 'Güvenlik', icon: ShieldCheck, keywords: 'passkey yedek oturum çıkış' },
    ],
  },
];

/** Hızlı ekleme menüsü ve paletteki "Yeni" eylemleri. */
export const CREATE = [
  { href: '/yonetim/yazilar/yeni', label: 'Yeni yazı', tone: 'write' },
  { href: '/yonetim/medya/yeni?tur=film', label: 'Film ya da dizi', tone: 'watch' },
  { href: '/yonetim/medya/yeni?tur=book', label: 'Kitap', tone: 'read' },
  { href: '/yonetim/medya/yeni?tur=music', label: 'Müzik', tone: 'listen' },
] as const;
