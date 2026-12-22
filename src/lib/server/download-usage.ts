// İndirmelerin sitenin geri kalanıyla bağı: bir dosyanın nerede bağlantılandığı (silmeden ya da kapatmadan önce
// gösterilir) ve düzenleyicideki "Dosya ekle" ile bağlantı aramasının listesi.
import { asc, desc, isNull } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import { adm } from '../admin-path';
import { formatBytes } from '../downloads';
import { allLanguages, defaultLocale, path, type Locale } from '../i18n';
import { panelTag, pt } from '../pt';
import { downloadTitle } from './downloads';
import { env } from './env';
import { activePages, pageTitle } from './pages';
import { fold } from './search';

export interface DownloadUse { label: string; href?: string }
/** Anahtar: "f12" (dosya) ya da "c3" (koleksiyon). */
type Usage = Map<string, DownloadUse[]>;

const lastPart = (p: string) => {
  const raw = p.replace(/\/+$/, '').split('/').pop() ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

const cache = new Map<string, { stamp: string; at: number; value: Usage }>();
/** Veri değişene kadar bir kez çıkarılır. Dönen harita değiştirilmemelidir. */
export const downloadUsage = () => memo(cache, 'usage', build);

function build(): Usage {
  const usage: Usage = new Map();
  const targets = new Map<string, string>();
  for (const r of db.select({ id: schema.downloadCollections.id, slug: schema.downloadCollections.slug, token: schema.downloadCollections.token }).from(schema.downloadCollections).all()) targets.set(r.slug, `c${r.id}`).set(r.token, `c${r.id}`);
  for (const r of db.select({ id: schema.downloads.id, slug: schema.downloads.slug, token: schema.downloads.token }).from(schema.downloads).all()) targets.set(r.slug, `f${r.id}`).set(r.token, `f${r.id}`);
  if (!targets.size) return usage;
  // Adresin dile göre değişen bölümü: downloads, indirilenler…
  const bases = [...new Set(allLanguages().map((l) => lastPart(path(l.code, 'downloads'))))];
  // Eski adresle verilmiş bağlantılar da çalışır (301): onlar da kullanımdır.
  for (const r of db.select({ from: schema.redirects.fromPath, to: schema.redirects.toPath }).from(schema.redirects).all()) {
    const target = bases.some((b) => r.to.includes(`/${b}/`)) ? targets.get(lastPart(r.to)) : undefined;
    if (target && !targets.has(lastPart(r.from))) targets.set(lastPart(r.from), target);
  }
  const link = new RegExp(`/(?:${bases.map((b) => b.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')).join('|')}|api/download)/([^\\s/?#)"'<>\\]]+)`, 'g');
  const scan = (text: string | null | undefined, use: DownloadUse) => {
    for (const m of (text ?? '').matchAll(link)) {
      const target = targets.get(lastPart(m[1]!.replace(/[.,;:!*_]+$/, '')));
      if (!target) continue;
      const list = usage.get(target);
      if (!list) usage.set(target, [use]);
      else if (!list.some((u) => u.label === use.label && u.href === use.href)) list.push(use);
    }
  };

  const live = new Set(db.select({ id: schema.posts.id }).from(schema.posts).where(isNull(schema.posts.deletedAt)).all().map((r) => r.id));
  const trs = db.select({ postId: schema.postTranslations.postId, locale: schema.postTranslations.locale, title: schema.postTranslations.title, body: schema.postTranslations.body }).from(schema.postTranslations).all().filter((r) => live.has(r.postId));
  const titles = new Map<number, string>();
  for (const r of trs) if (!titles.has(r.postId) || r.locale === defaultLocale()) titles.set(r.postId, r.title || pt('Untitled post'));
  for (const r of trs) scan(r.body, { label: pt('Post: {v1}{v2}', { v1: titles.get(r.postId)!, v2: '' }), href: adm(`/posts/${r.postId}`) });
  for (const r of db.select({ key: schema.pages.key, title: schema.pages.title, body: schema.pages.body }).from(schema.pages).all()) {
    const own = r.key === 'about' || r.key === 'privacy';
    scan(r.body, { label: r.key === 'about' ? pt('About page') : r.key === 'privacy' ? pt('Privacy page') : pt('Page: {v1}', { v1: r.title || r.key }), href: own ? adm(`/pages/${r.key}`) : undefined });
  }
  const pages = new Map(activePages().map((p) => [p.id, pageTitle(p)]));
  for (const r of db.select({ pageId: schema.sitePageTranslations.pageId, body: schema.sitePageTranslations.body }).from(schema.sitePageTranslations).all()) {
    if (pages.has(r.pageId)) scan(r.body, { label: pt('Page: {v1}', { v1: pages.get(r.pageId)! }), href: adm(`/pages/${r.pageId}`) });
  }
  for (const r of db.select({ label: schema.links.label, url: schema.links.url, i18n: schema.links.i18n }).from(schema.links).all()) {
    scan([r.url, ...Object.values(r.i18n).map((t) => t.url)].join('\n'), { label: pt('Link: {label}', { label: r.label }), href: adm('/links') });
  }
  for (const r of db.select({ id: schema.newsletterIssues.id, subject: schema.newsletterIssues.subject, body: schema.newsletterIssues.body }).from(schema.newsletterIssues).all()) {
    scan(r.body, { label: pt('Newsletter: {v1}', { v1: r.subject || pt('No subject') }), href: adm(`/newsletter/${r.id}`) });
  }
  // Menüye eklenen bağlantılar, duyuru çubuğu ve diğer ayarlar.
  for (const r of db.select({ key: schema.settings.key, value: schema.settings.value }).from(schema.settings).all()) scan(r.value, { label: pt('Site settings'), href: adm('/site') });
  return usage;
}

export interface DownloadTarget { kind: 'download'; title: string; path: string; /** Metne yazılan tam adres: tek başına bir satırda kart olur. */ url: string; hint: string; cover: null }

/** Metne eklenebilecek dosyalar ve koleksiyonlar: kapalı olmayanlar. Gizli bağlantılı olanlar belirteçli adresleriyle gelir. */
export function downloadTargets(locale: Locale, query: string, limit = 12): DownloadTarget[] {
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  const versions = new Map(db.select().from(schema.downloadVersions).all().map((v) => [v.id, v]));
  const rows = [
    ...db.select().from(schema.downloads).where(isNull(schema.downloads.deletedAt)).orderBy(desc(schema.downloads.updatedAt)).all().map((r) => {
      const v = r.versionId ? versions.get(r.versionId) : undefined;
      return { row: r, text: v?.fileName ?? '', hint: v ? formatBytes(v.size, panelTag()) : '', ready: Boolean(v) };
    }),
    ...db.select().from(schema.downloadCollections).orderBy(asc(schema.downloadCollections.position)).all().map((r) => ({ row: r, text: '', hint: pt('Collection'), ready: true })),
  ];
  return rows
    .filter(({ row, text, ready }) => ready && row.visibility !== 'closed' && terms.every((t) => fold(`${row.title} ${downloadTitle(row, locale)} ${text}`).includes(t)))
    .slice(0, limit)
    .map(({ row, hint }) => {
      const p = path(locale, 'downloads', row.visibility === 'unlisted' ? row.token : row.slug);
      const access = row.visibility === 'unlisted' ? pt('Hidden link') : row.visibility === 'password' ? pt('Password ##download') : '';
      return { kind: 'download', title: downloadTitle(row, locale), path: p, url: env.siteUrl + p, hint: [hint, access].filter(Boolean).join(' · '), cover: null };
    });
}
