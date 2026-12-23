/** Yönetim menüsü: yan menü, mobil menü ve ⌘K paleti aynı listeyi kullanır. */
import { pt } from '@/lib/pt';
import { adm } from '../../lib/admin-path';
import { MODULES, type ModuleKey } from '../../lib/modules';
import { Blocks, ChartColumn, Download, Images, SearchCheck, FileText, Files, Globe, Inbox, Languages, LayoutDashboard, Link2, MailCheck, Palette, Server, ShieldCheck, Star, type LucideIcon } from 'lucide-react';

export type NavKey = 'ozet' | 'istatistikler' | 'yazilar' | 'incelemeler' | 'gorseller' | 'indirmeler' | 'sayfalar' | 'gelen' | 'aboneler' | 'site' | 'gorunum' | 'seo' | 'moduller' | 'diller' | 'baglantilar' | 'sistem' | 'guvenlik';
export interface NavItem { key: NavKey; href: string; label: string; icon: LucideIcon; keywords?: string; /** Sayfanın modülü (varsa) ve kapalı olup olmadığı: kapalıyken menüde ve paletteki sayfalarda gizlenir. */ module?: ModuleKey; off?: boolean }
export interface NavGroup { label: string | null; items: NavItem[] }

// Gruplar sırayla: her gün bakılanlar, içerik, okurlara ulaşma ve ayarlar. Son grup menüde kapalı durur (bkz. layouts/Admin).
// Adresler panel içi yollardır ('' = Özet); panelin adresi istek anında eklenir (bkz. nav, settingLinks).
const NAV_ITEMS: NavGroup[] = [
  {
    label: null,
    items: [
      { key: 'ozet', href: '', get label() { return pt('Overview'); }, icon: LayoutDashboard, get keywords() { return pt('home page panel dashboard'); } },
      { key: 'gelen', href: '/inbox', get label() { return pt('Inbox'); }, icon: Inbox, get keywords() { return pt('comment message approval spam contact email reply'); } },
      { key: 'istatistikler', href: '/stats', get label() { return pt('Statistics'); }, icon: ChartColumn, get keywords() { return pt('visits views traffic analytics page clicks subscribers activity'); } },
    ],
  },
  {
    get label() { return pt('Content'); },
    items: [
      { key: 'yazilar', href: '/posts', get label() { return pt('Posts'); }, icon: FileText, get keywords() { return pt('blog post draft'); } },
      { key: 'incelemeler', href: '/reviews', get label() { return pt('Reviews'); }, icon: Star, get keywords() { return pt('review rating stars score category subcategory criteria'); } },
      { key: 'sayfalar', href: '/pages', get label() { return pt('Pages'); }, icon: Files, get keywords() { return pt('page custom resume cv uses projects now intro text about privacy gdpr portrait'); } },
      { key: 'gorseller', href: '/media', get label() { return pt('Media'); }, icon: Images, get keywords() { return pt('media library image picture photo upload alt text unused delete clean gallery file'); } },
      { key: 'indirmeler', href: '/downloads', get label() { return pt('Downloads'); }, icon: Download, get keywords() { return pt('download file share upload password link collection zip version attachment'); } },
    ],
  },
  {
    get label() { return pt('Audience'); },
    items: [
      { key: 'aboneler', href: '/subscribers', get label() { return pt('Newsletter'); }, icon: MailCheck, get keywords() { return pt('newsletter subscriber subscribers email announcement notification weekly digest issue clicks import csv'); } },
      { key: 'baglantilar', href: '/links', get label() { return pt('Links'); }, icon: Link2, get keywords() { return pt('social media instagram followers link in bio'); } },
      { key: 'seo', href: '/seo', label: 'SEO', icon: SearchCheck, get keywords() { return pt('seo search engine google title meta description robots sitemap redirect 404 schema verification search console indexnow rank math'); } },
    ],
  },
  {
    get label() { return pt('Settings'); },
    items: [
      { key: 'site', href: '/site', get label() { return pt('Site'); }, icon: Globe, get keywords() { return pt('identity profile name tagline icon favicon layout menu announcement footer publishing rss maintenance password comment spam notification contact'); } },
      { key: 'gorunum', href: '/appearance', get label() { return pt('Appearance'); }, icon: Palette, get keywords() { return `${pt('theme themes upload zip design dark light colour accent css')} ${pt('typeface font family weight size google fonts heading')} ${pt('login sign in page design background picture photo colour theme personalise')}`; } },
      { key: 'moduller', href: '/modules', get label() { return pt('Modules'); }, icon: Blocks, get keywords() { return pt('module plugin feature newsletter on off disabled'); } },
      { key: 'diller', href: '/languages', get label() { return pt('Languages'); }, icon: Languages, get keywords() { return pt('language translation i18n english german localisation'); } },
      { key: 'sistem', href: '/system', get label() { return pt('System'); }, icon: Server, get keywords() { return pt('integration backup export download zip r2 email spotify youtube turnstile server error log status'); } },
      { key: 'guvenlik', href: '/security', get label() { return pt('Security'); }, icon: ShieldCheck, get keywords() { return pt('passkey session activity log sign in sign out'); } },
    ],
  },
];

/** ⌘K paletinde ayarların kendisi: sayfa adını bilmeden "favicon", "bakım modu" gibi aramalarla bölüme gidilir. */
export interface SettingLink { href: string; label: string; keywords: string }
const SETTING_ITEMS: SettingLink[] = [
  // Menüde yeri olmayan alt sayfalar: kendi sayfalarının içinden açılır, paletten doğrudan gidilir.
  { href: '/posts/categories', get label() { return `${pt('Posts')} → ${pt('Categories')}`; }, keywords: '' },
  { href: '/posts/tags', get label() { return `${pt('Posts')} → ${pt('Tags')}`; }, keywords: '' },
  { href: '/downloads?view=collections', get label() { return `${pt('Downloads')} → ${pt('Collections')}`; }, keywords: '' },
  { href: '/site?section=identity', get label() { return pt('Site → Identity'); }, get keywords() { return pt('name title job profession tagline profile picture avatar site icon favicon'); } },
  { href: '/site?section=layout', get label() { return pt('Site → Menu and home page'); }, get keywords() { return pt('menu order sort hide extra link home page tile bento announcement bar footer'); } },
  { href: '/site?section=posts', get label() { return pt('Site → Posts'); }, get keywords() { return pt('posts per page pagination rss feed full text summary table of contents share buttons reading time related posts'); } },
  { href: '/site?section=access', get label() { return pt('Site → Access'); }, get keywords() { return pt('coming soon password protected private site access close'); } },
  { href: '/appearance?section=theme', get label() { return pt('Appearance → Theme'); }, get keywords() { return pt('theme themes upload zip design dark light colour accent css'); } },
  { href: '/appearance?section=typefaces', get label() { return pt('Appearance → Typefaces'); }, get keywords() { return pt('typeface font family weight size google fonts heading'); } },
  { href: '/appearance?section=sign-in', get label() { return pt('Appearance → Sign-in page'); }, get keywords() { return pt('login sign in page design background picture photo colour theme personalise'); } },
  { href: '/pages/contact', get label() { return pt('Pages → Contact'); }, get keywords() { return pt('contact form introduction message notification email'); } },
  { href: '/pages/about', get label() { return pt('Pages → About'); }, get keywords() { return pt('about page biography text portrait photo'); } },
  { href: '/pages/privacy', get label() { return pt('Pages → Privacy'); }, get keywords() { return pt('privacy gdpr notice text cookies'); } },
  { href: '/system?section=integrations', get label() { return pt('System → Integrations'); }, get keywords() { return pt('integration test r2 storage email turnstile bot protection spotify youtube analytics ai key environment variable'); } },
  { href: '/system?section=backup', get label() { return pt('System → Backup and data'); }, get keywords() { return pt('backup back up database restore download export zip markdown json csv'); } },
  { href: '/system?section=connections', get label() { return pt('System → Webhooks and API'); }, get keywords() { return pt('webhook api key token automation zapier n8n shortcut integration'); } },
  { href: '/system?section=backup#saklama', get label() { return pt('System → Data retention'); }, get keywords() { return pt('retention period days delete old data privacy gdpr spam ip statistics activity log'); } },
  { href: '/system?section=status', get label() { return pt('System → Status'); }, get keywords() { return pt('server error errors log scheduled background jobs problem'); } },
  { href: '/system?section=server', get label() { return pt('System → Server'); }, get keywords() { return pt('version update node database size compact integrity disk memory environment variable'); } },
  { href: '/media?filter=unused', get label() { return pt('Media → Unused images'); }, get keywords() { return pt('unused image clean delete storage space'); } },
];

/** Menü, panelin geçerli adresiyle. Modül yüklenirken değil her kullanımda hesaplanır: adres sonradan değişebilir. */
/** Menüdeki sayfanın modülü (tanımdaki `panel.nav`): modül kapalıyken sayfa menüde gizlenir. */
const moduleOfNav = (key: NavKey) => MODULES.find((m) => m.panel?.nav === key)?.key;
/** `off`: kapalı modüller (sunucuda bilinir; adacıklara düzenden gelir). */
export const nav = (off: readonly ModuleKey[] = []): NavGroup[] =>
  NAV_ITEMS.map((g) => ({ ...g, items: g.items.map((i) => {
    const module = moduleOfNav(i.key);
    return { ...i, href: adm(i.href), module, off: module !== undefined && off.includes(module) };
  }) }));
/** Her modülün sayfası da bir kısayoldur: adı ve anahtar kelimeleri tanımından gelir (ayarları kendi sayfasında olan hariç). */
const moduleLinks = (): SettingLink[] => MODULES.filter((m) => !m.settingsHref).map((m) => ({ href: `/modules/${m.slug}`, label: `${pt('Modules')} → ${m.title}`, keywords: m.keywords }));
export const settingLinks = (): SettingLink[] => [...SETTING_ITEMS, ...moduleLinks()].map((x) => ({ ...x, href: adm(x.href) }));

/** Hızlı ekleme menüsü ve paletteki "Yeni" eylemleri: yazı, inceleme, sayfa, dosya ve fikir.
 *  Fikir bir sayfa değil: #fikir adresi panelin her sayfasında hızlı fikir penceresini açar (bkz. layouts/Admin.astro). */
export interface CreateItem { href: string; label: string; tone: string; kind: 'post' | 'review' | 'page' | 'file' | 'idea' }
export const IDEA_HASH = '#fikir';
/** Ekleme kutusunu açan olay; `detail` kutuya yazılacak metindir (⌘K'da aranan ad). Düğmeler `data-ekle` ile açar (bkz. AddBox). */
export const ADD_EVENT = 'panel-ekle';
/** `off`: kapalı modüller. "Yeni inceleme" yalnızca Reviews modülü açıkken vardır: yeni yazıyı "Bu bir inceleme" açık başlatır. */
export const createItems = (off: readonly ModuleKey[] = []): CreateItem[] => [
  { href: adm('/posts/new'), label: pt('New post'), tone: 'write', kind: 'post' },
  ...(off.includes('reviews') ? [] : [{ href: adm('/posts/new?review=1'), label: pt('New review'), tone: 'watch', kind: 'review' as const }]),
  { href: adm('/pages/new'), label: pt('New page'), tone: 'listen', kind: 'page' },
  ...(off.includes('downloads') ? [] : [{ href: adm('/downloads?upload=1'), label: pt('Upload a file'), tone: 'signal', kind: 'file' as const }]),
  { href: IDEA_HASH, label: pt('Jot down an idea'), tone: 'caution', kind: 'idea' },
];
