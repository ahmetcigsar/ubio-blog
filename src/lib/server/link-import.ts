// Bağlantıları toplu ekleme: yapıştırılan bir liste ya da bir Linktree sayfası.
// Önce ne ekleneceği gösterilir (previewImport), seçilenler sonra kaydedilir (importLinks).
import { db, schema } from '../../db';
import { pt } from '../pt';
import { describeLink, validLinkUrl } from '../social';
import { defaultLocale } from '../i18n';
import { nextLinkPosition } from './content';
import { UserError } from './http';

export interface ImportItem { label: string; url: string }
const MAX_ITEMS = 100;

const clean = (label: string, url: string): ImportItem | null => {
  const u = url.trim().replace(/[)>\].,;]+$/, '');
  if (!validLinkUrl(u) || u.startsWith('/')) return null;
  const seen = describeLink({ id: 0, label: '', url: u, followers: null }, defaultLocale());
  // Adı yoksa platformun adı (Instagram), o da yoksa alan adı.
  const name = label.replace(/\s+/g, ' ').trim().slice(0, 80) || (seen.platform === 'link' ? (seen.handle ?? u) : seen.name);
  return { label: name, url: u.slice(0, 500) };
};

/** Yapıştırılan metin: her satırda bir bağlantı. "Ad | adres", "Ad - adres", "Ad: adres", "[Ad](adres)" ya da yalnızca
 *  adres yazılabilir; {title, url} nesnelerinden oluşan bir JSON listesi de kabul edilir. */
export function parseLinkList(text: string): ImportItem[] {
  const out: ImportItem[] = [];
  const add = (label: string, url: string) => {
    const item = clean(label, url);
    if (item && !out.some((x) => x.url === item.url) && out.length < MAX_ITEMS) out.push(item);
  };
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(data) ? data : [data];
      for (const x of list) {
        if (!x || typeof x !== 'object') continue;
        const o = x as Record<string, unknown>;
        if (typeof o.url === 'string') add(String(o.title ?? o.label ?? o.name ?? ''), o.url);
      }
      if (out.length) return out;
    } catch {
      // JSON değil: satır satır okunur.
    }
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const md = /\[([^\]]*)\]\(\s*<?([^)\s>]+)/.exec(line);
    if (md) {
      add(md[1]!, md[2]!);
      continue;
    }
    const m = /(https?:\/\/\S+|mailto:\S+|(?:tel|sms):\+?[\d().-]+)/.exec(line);
    if (!m) continue;
    add(line.replace(m[0], ' ').replace(/^[\s\-*•|:,;]+|[\s\-|:,;]+$/g, ''), m[0]);
  }
  return out;
}

const LINKTREE = /^(?:https?:\/\/)?(?:www\.)?linktr\.ee\/([A-Za-z0-9_.]{1,60})\/?(?:\?\S*)?$/;
export const linktreeName = (text: string) => LINKTREE.exec(text.trim())?.[1] ?? null;

/** Linktree sayfasının gömülü verisinden (__NEXT_DATA__) düğmeler ve sosyal hesaplar. */
export function parseLinktree(html: string): ImportItem[] | null {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const page = (JSON.parse(m[1]!) as { props?: { pageProps?: { links?: unknown; socialLinks?: unknown } } }).props?.pageProps;
    if (!page || !Array.isArray(page.links)) return null;
    const rows = [...(Array.isArray(page.socialLinks) ? page.socialLinks : []), ...page.links] as Record<string, unknown>[];
    const out: ImportItem[] = [];
    for (const r of rows) {
      if (!r || typeof r.url !== 'string') continue;
      const item = clean(typeof r.title === 'string' ? r.title : '', r.url);
      if (item && !out.some((x) => x.url === item.url) && out.length < MAX_ITEMS) out.push(item);
    }
    return out;
  } catch {
    return null;
  }
}

/** Eklenecekler: metin tek bir Linktree adresiyse o sayfa okunur, değilse metin liste olarak çözülür.
 *  `known`: sitede zaten bulunan adres işaretlenir (yeniden eklenmez). */
export async function previewImport(text: string): Promise<{ items: (ImportItem & { known: boolean })[]; from: 'linktree' | 'list' }> {
  const name = linktreeName(text);
  let items: ImportItem[];
  if (name) {
    let html = '';
    try {
      const res = await fetch(`https://linktr.ee/${encodeURIComponent(name)}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; personal-site-import)', accept: 'text/html' }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
      if (res.ok) html = (await res.text()).slice(0, 3_000_000);
    } catch {
      // Aşağıda aynı iletiyle bildirilir.
    }
    const parsed = html ? parseLinktree(html) : null;
    if (!parsed) throw new UserError(pt('The Linktree page could not be read. Paste your links as a list instead: one per line, name and address.'));
    items = parsed;
  } else items = parseLinkList(text);
  const existing = new Set(db.select({ url: schema.links.url }).from(schema.links).all().map((l) => l.url));
  return { items: items.map((x) => ({ ...x, known: existing.has(x.url) })), from: name ? 'linktree' : 'list' };
}

/** Seçilen bağlantıları listenin sonuna (İletişim bloğu en alttaysa onun önüne) ekler; sitede zaten bulunan adres atlanır. Eklenen sayısını döndürür. */
export function importLinks(items: unknown): number {
  if (!Array.isArray(items)) return 0;
  const existing = new Set(db.select({ url: schema.links.url }).from(schema.links).all().map((l) => l.url));
  let added = 0;
  for (const raw of items.slice(0, MAX_ITEMS)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = clean(String((raw as ImportItem).label ?? ''), String((raw as ImportItem).url ?? ''));
    if (!item || existing.has(item.url)) continue;
    existing.add(item.url);
    db.insert(schema.links).values({ ...item, position: nextLinkPosition() }).run();
    added++;
  }
  return added;
}
