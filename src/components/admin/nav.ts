/** Yönetim menüsü: yan menü, mobil menü ve ⌘K paleti aynı listeyi kullanır. */
import { pt } from '@/lib/pt';
import { adm } from '../../lib/admin-path';
import { Blocks, ChartColumn, Download, Folder, Images, SearchCheck, FileText, Files, FolderTree, Globe, Inbox, Languages, LayoutDashboard, Library, Link2, ListOrdered, MailCheck, Server, ShieldCheck, type LucideIcon } from 'lucide-react';

export type NavKey = 'ozet' | 'istatistikler' | 'yazilar' | 'yazi-kategorileri' | 'medya' | 'gorseller' | 'koleksiyonlar' | 'listeler' | 'indirmeler' | 'indirme-koleksiyonlari' | 'sayfalar' | 'gelen' | 'aboneler' | 'site' | 'seo' | 'moduller' | 'diller' | 'baglantilar' | 'sistem' | 'guvenlik';
/** `parent`: bir üst öğenin altında, girintili gösterilen alt sayfa (Yazılar → Kategoriler, Kayıtlar → Koleksiyonlar).
 *  Aynı sayfanın sekmesi de olabilir (İndirmeler → Koleksiyonlar); sekme değişince menüdeki seçim `setNavCurrent` ile güncellenir. */
export interface NavItem { key: NavKey; href: string; label: string; icon: LucideIcon; keywords?: string; parent?: NavKey }
export interface NavGroup { label: string | null; items: NavItem[] }

// Adresler panel içi yollardır ('' = Özet); panelin adresi istek anında eklenir (bkz. nav, settingLinks).
const NAV_ITEMS: NavGroup[] = [
  {
    label: null,
    items: [
      { key: 'ozet', href: '', get label() { return pt('Overview'); }, icon: LayoutDashboard, get keywords() { return pt('home page panel dashboard'); } },
      { key: 'istatistikler', href: '/stats', get label() { return pt('Statistics'); }, icon: ChartColumn, get keywords() { return pt('visits views traffic analytics page clicks subscribers activity'); } },
    ],
  },
  {
    get label() { return pt('Content'); },
    items: [
      { key: 'yazilar', href: '/posts', get label() { return pt('Posts'); }, icon: FileText, get keywords() { return pt('blog post draft'); } },
      { key: 'yazi-kategorileri', href: '/posts/categories', get label() { return pt('Categories'); }, icon: Folder, parent: 'yazilar' },
      { key: 'medya', href: '/entries', get label() { return pt('Entries'); }, icon: Library, get keywords() { return pt('film series book music watched read listened entry'); } },
      { key: 'koleksiyonlar', href: '/collections', get label() { return pt('Collections'); }, icon: FolderTree, parent: 'medya', get keywords() { return pt('collection category section address slug title review rating menu'); } },
      { key: 'gorseller', href: '/media', get label() { return pt('Media'); }, icon: Images, get keywords() { return pt('media library image picture photo upload alt text unused delete clean gallery file'); } },
      { key: 'listeler', href: '/lists', get label() { return pt('Lists'); }, icon: ListOrdered, get keywords() { return pt('list ranking best favourite collection'); } },
      { key: 'indirmeler', href: '/downloads', get label() { return pt('Downloads'); }, icon: Download, get keywords() { return pt('download file share upload password link collection zip version attachment'); } },
      { key: 'indirme-koleksiyonlari', href: '/downloads?view=collections', get label() { return pt('Collections'); }, icon: FolderTree, parent: 'indirmeler' },
      { key: 'sayfalar', href: '/pages', get label() { return pt('Pages'); }, icon: Files, get keywords() { return pt('page custom resume cv uses projects now intro text about privacy gdpr portrait'); } },
    ],
  },
  {
    get label() { return pt('Engagement'); },
    items: [
      { key: 'gelen', href: '/inbox', get label() { return pt('Inbox'); }, icon: Inbox, get keywords() { return pt('comment message approval spam contact email reply'); } },
      { key: 'aboneler', href: '/subscribers', get label() { return pt('Newsletter'); }, icon: MailCheck, get keywords() { return pt('newsletter subscriber subscribers email announcement notification weekly digest issue clicks import csv'); } },
    ],
  },
  {
    get label() { return pt('Settings'); },
    items: [
      { key: 'site', href: '/site', get label() { return pt('Site'); }, icon: Globe, get keywords() { return pt('identity profile name tagline appearance theme typeface font icon favicon layout menu announcement footer publishing rss maintenance password comment spam notification contact'); } },
      { key: 'seo', href: '/seo', label: 'SEO', icon: SearchCheck, get keywords() { return pt('seo search engine google title meta description robots sitemap redirect 404 schema verification search console indexnow rank math'); } },
      { key: 'moduller', href: '/modules', get label() { return pt('Modules'); }, icon: Blocks, get keywords() { return pt('module plugin feature review rating favourite newsletter on off disabled'); } },
      { key: 'diller', href: '/languages', get label() { return pt('Languages'); }, icon: Languages, get keywords() { return pt('language translation i18n english german localisation'); } },
      { key: 'baglantilar', href: '/links', get label() { return pt('Links'); }, icon: Link2, get keywords() { return pt('social media instagram followers link in bio'); } },
      { key: 'sistem', href: '/system', get label() { return pt('System'); }, icon: Server, get keywords() { return pt('integration backup export download zip r2 email tmdb spotify youtube turnstile server error log status'); } },
      { key: 'guvenlik', href: '/security', get label() { return pt('Security'); }, icon: ShieldCheck, get keywords() { return pt('passkey session activity log sign in sign out'); } },
    ],
  },
];

/** ⌘K paletinde ayarların kendisi: sayfa adını bilmeden "favicon", "bakım modu" gibi aramalarla bölüme gidilir. */
export interface SettingLink { href: string; label: string; keywords: string }
const SETTING_ITEMS: SettingLink[] = [
  { href: '/site?section=identity', get label() { return pt('Site → Identity'); }, get keywords() { return pt('name title job profession tagline profile picture avatar site icon favicon'); } },
  { href: '/site?section=appearance', get label() { return pt('Site → Appearance'); }, get keywords() { return pt('theme themes upload zip design dark light colour accent typeface font family weight size google fonts heading'); } },
  { href: '/site?section=layout', get label() { return pt('Site → Menu and home page'); }, get keywords() { return pt('menu order sort hide extra link home page tile bento announcement bar footer'); } },
  { href: '/site?section=posts', get label() { return pt('Site → Posts'); }, get keywords() { return pt('posts per page pagination rss feed full text summary table of contents share buttons reading time related posts'); } },
  { href: '/site?section=access', get label() { return pt('Site → Access'); }, get keywords() { return pt('coming soon password protected private site access close'); } },
  { href: '/modules/maintenance', get label() { return pt('Modules → Maintenance mode'); }, get keywords() { return pt('maintenance mode maintenance page template countdown estimated return close site coming soon'); } },
  { href: '/pages/contact', get label() { return pt('Pages → Contact'); }, get keywords() { return pt('contact form introduction message notification email'); } },
  { href: '/modules/comments', get label() { return pt('Modules → Comments'); }, get keywords() { return pt('comments on off close days approval trusted spam words link limit block blocked notification email'); } },
  { href: '/pages/about', get label() { return pt('Pages → About'); }, get keywords() { return pt('about page biography text portrait photo'); } },
  { href: '/pages/privacy', get label() { return pt('Pages → Privacy'); }, get keywords() { return pt('privacy gdpr notice text cookies'); } },
  { href: '/system?section=integrations', get label() { return pt('System → Integrations'); }, get keywords() { return pt('integration test r2 storage email turnstile bot protection tmdb spotify youtube open library analytics ai key environment variable'); } },
  { href: '/system?section=backup', get label() { return pt('System → Backup and data'); }, get keywords() { return pt('backup back up database restore download export zip markdown json csv'); } },
  { href: '/system?section=connections', get label() { return pt('System → Webhooks and API'); }, get keywords() { return pt('webhook api key token automation zapier n8n shortcut integration'); } },
  { href: '/system?section=backup#saklama', get label() { return pt('System → Data retention'); }, get keywords() { return pt('retention period days delete old data privacy gdpr spam ip statistics activity log'); } },
  { href: '/system?section=status', get label() { return pt('System → Status'); }, get keywords() { return pt('server error errors log scheduled background jobs problem'); } },
  { href: '/system?section=server', get label() { return pt('System → Server'); }, get keywords() { return pt('version update node database size compact integrity disk memory environment variable'); } },
  { href: '/media?filter=unused', get label() { return pt('Media → Unused images'); }, get keywords() { return pt('unused image clean delete storage space'); } },
  { href: '/modules/newsletter', get label() { return pt('Modules → Newsletter'); }, get keywords() { return pt('newsletter sign-up form on off announce to subscribers new post email default'); } },
  { href: '/modules/review', get label() { return pt('Modules → Review'); }, get keywords() { return pt('review rating favourite status show hide on site'); } },
  { href: '/modules/ai', get label() { return pt('Modules → AI assistance'); }, get keywords() { return pt('ai artificial intelligence claude chatgpt openai gemini provider translation summary fallback'); } },
  { href: '/modules/downloads', get label() { return pt('Modules → Downloads'); }, get keywords() { return pt('downloads page public file list menu on off'); } },
  { href: '/modules/webmention', get label() { return pt('Modules → Webmention'); }, get keywords() { return pt('webmention mention indieweb backlink'); } },
];

/** Menü, panelin geçerli adresiyle. Modül yüklenirken değil her kullanımda hesaplanır: adres sonradan değişebilir. */
export const nav = (): NavGroup[] => NAV_ITEMS.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, href: adm(i.href) })) }));
export const settingLinks = (): SettingLink[] => SETTING_ITEMS.map((x) => ({ ...x, href: adm(x.href) }));

/** Hızlı ekleme menüsü ve paletteki "Yeni" eylemleri: yazı, fikir, her kategori için kayıt ve liste.
 *  Fikir bir sayfa değil: #fikir adresi panelin her sayfasında hızlı fikir penceresini açar (bkz. layouts/Admin.astro). */
export interface CreateItem { href: string; label: string; tone: string; kind: 'post' | 'idea' | 'record' | 'list' }
export const IDEA_HASH = '#fikir';
export const createItems = (categories: { id: number; title: string; tone: string }[]): CreateItem[] => [
  { href: adm('/posts/new'), label: pt('New post'), tone: 'write', kind: 'post' },
  { href: IDEA_HASH, label: pt('Jot down an idea'), tone: 'caution', kind: 'idea' },
  ...categories.map((c) => ({ href: adm(`/entries/new?category=${c.id}`), label: c.title, tone: c.tone, kind: 'record' as const })),
  { href: adm('/lists/new'), label: pt('List'), tone: 'signal', kind: 'list' },
];

/** Menüde seçili öğeyi sayfa yenilenmeden değiştirir (aynı sayfadaki sekmeler için). Görünüm `aria-current`'a bağlıdır. */
export function setNavCurrent(key: NavKey) {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-nav]')) {
    if (a.dataset.nav === key) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
