import { pt } from '@/lib/pt';
import { adm } from '../../lib/admin-path';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Download, ExternalLink, FileText, Monitor, Moon, Plus, Search, Settings2, Sun } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { Kbd } from '@/components/admin/ui/kbd';
import { cn } from '@/lib/utils';
import { ADD_EVENT, nav, settingLinks, type CreateItem } from './nav';
import type { ModuleKey } from '@/lib/modules';
import { applyTheme } from './theme';

interface Index {
  posts: { id: number; title: string; status: 'draft' | 'published' | 'scheduled'; alt: string[] }[];
  files: { id: number; title: string; file: string | null }[];
  pages: { id: number; title: string; status: 'draft' | 'published' | 'scheduled'; alt: string[] }[];
}
interface Entry { id: string; group: string; label: string; hint?: string; haystack: string; icon?: React.ReactNode; run: () => void }

/** Türkçe harfleri ve aksanları sadeleştirir: "Işık" ile "isik" eşleşir. */
const norm = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Son açılanlar bu tarayıcıda durur; yalnızca kayıt kimlikleri saklanır, başlıklar açılınca sunucudan gelir. */
const RECENT = 'yonetim-son';
const RECENT_MAX = 8;
function recentIds(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
/** Açık sayfanın paletteki kimliği: yazı, sayfa ya da menüdeki bir bölüm. Özet her zaman bir dokunuş uzakta olduğu için yazılmaz. */
function pageId(off: ModuleKey[]): string | null {
  const here = location.pathname.replace(/\/$/, '');
  const kind = here.match(/\/(posts|pages)\/(\d+)$/);
  if (kind) return `${kind[1] === 'posts' ? 'post' : 'page'}-${kind[2]}`;
  const item = nav(off).flatMap((g) => g.items).find((n) => n.href === here && n.href !== adm('/'));
  return item ? `nav-${item.key}` : null;
}

const go = (href: string) => () => { location.href = href; };

function score(e: Entry, q: string) {
  if (!q) return 1;
  const label = norm(e.label);
  if (label.startsWith(q)) return 3;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  return e.haystack.includes(q) ? 1 : 0;
}

/**
 * ⌘K / Ctrl+K komut paleti: sayfalar, "yeni" eylemleri, tema ve tüm yazılar içinde arama.
 * Sayfadaki [data-komut] düğmeleri de paleti açar.
 */
const NONE: ModuleKey[] = [];

export default function CommandPalette({ create, off = NONE }: { create: CreateItem[]; /** Kapalı modüller: sayfaları "Kapalı" notuyla listelenir. */ off?: ModuleKey[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<Index | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest('[data-komut]')) setOpen(true);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    document.querySelectorAll('[data-komut]').forEach((b) => b.removeAttribute('aria-disabled'));
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, []);

  // Bu sayfa son açılanların başına yazılır; palette o an açık olan sayfa gösterilmez.
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    const now = pageId(off);
    const rest = recentIds().filter((x) => x !== now);
    setRecent(rest);
    if (now) localStorage.setItem(RECENT, JSON.stringify([now, ...rest].slice(0, RECENT_MAX)));
  }, [off]);

  useEffect(() => {
    if (!open || index) return;
    // Önceki açılışta yüklenemediyse bu açılışta yeniden denenir.
    setFailed(false);
    fetch('/api/admin/indexing')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setIndex)
      .catch(() => setFailed(true));
  }, [open, index]);

  const onOpenChange = useCallback((o: boolean) => {
    setOpen(o);
    if (!o) setQuery('');
  }, []);

  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = [];
    for (const g of nav(off))
      for (const n of g.items.filter((n) => !n.off))
        list.push({ id: `nav-${n.key}`, group: pt('Pages'), label: n.label, haystack: norm(`${n.label} ${n.keywords ?? ''}`), icon: <n.icon />, run: go(n.href) });
    for (const x of settingLinks())
      list.push({ id: `ayar-${x.href}`, group: pt('Settings'), label: x.label, haystack: norm(`${x.label} ${x.keywords}`), icon: <Settings2 />, run: go(x.href) });
    for (const c of create) {
      list.push({ id: `new-${c.href}`, group: pt('Add'), label: c.label, haystack: norm(pt('add new {v1} {label}', { v1: c.kind === 'idea' ? pt('idea note draft') : c.kind === 'review' ? pt('review rating stars') : c.kind === 'page' ? pt('page custom resume template') : c.kind === 'file' ? pt('download file share upload password link collection zip version attachment') : pt('Posts'), label: c.label })), icon: <Plus style={{ color: `var(--${c.tone})` }} />, run: go(c.href) });
    }
    list.push(
      { id: 'site', group: pt('Other'), label: pt('Open the site in a new tab'), haystack: norm(pt('open site home page')), icon: <ExternalLink />, run: () => window.open('/', '_blank', 'noopener') },
      { id: 'tema-sistem', group: pt('Other'), label: pt('Theme: system'), haystack: norm(pt('theme system automatic')), icon: <Monitor />, run: () => applyTheme('system') },
      { id: 'tema-acik', group: pt('Other'), label: pt('Theme: light'), haystack: norm(pt('theme light bright')), icon: <Sun />, run: () => applyTheme('light') },
      { id: 'tema-koyu', group: pt('Other'), label: pt('Theme: dark'), haystack: norm(pt('theme dark night')), icon: <Moon />, run: () => applyTheme('dark') },
    );
    if (index) {
      for (const p of index.posts)
        list.push({
          id: `post-${p.id}`, group: pt('Posts'), label: p.title, hint: p.status === 'draft' ? pt('Draft') : p.status === 'scheduled' ? pt('Scheduled') : undefined,
          haystack: norm(`${p.title} ${p.alt.join(' ')}`), icon: <FileText style={{ color: 'var(--write)' }} />, run: go(adm(`/posts/${p.id}`)),
        });
      for (const f of index.files)
        list.push({
          id: `file-${f.id}`, group: pt('Downloads'), label: f.title, hint: f.file ?? undefined,
          haystack: norm(`${f.title} ${f.file ?? ''}`), icon: <Download style={{ color: 'var(--signal)' }} />, run: go(adm(`/downloads?file=${f.id}`)),
        });
      for (const p of index.pages)
        list.push({
          id: `page-${p.id}`, group: pt('Site pages'), label: p.title, hint: p.status === 'draft' ? pt('Draft') : p.status === 'scheduled' ? pt('Scheduled') : undefined,
          haystack: norm(`${p.title} ${p.alt.join(' ')}`), icon: <FileText style={{ color: 'var(--listen)' }} />, run: go(adm(`/pages/${p.id}`)),
        });
    }
    return list;
  }, [index, create, off]);

  // Arama boşken menü yinelenmez: son açılanlar, ekleme eylemleri ve son birkaç yazı görünür.
  const groups = useMemo(() => {
    const q = norm(query.trim());
    const out = new Map<string, Entry[]>();
    const limit: Record<string, number> = { [pt('Posts')]: q ? 8 : 4, [pt('Site pages')]: q ? 6 : 0, [pt('Downloads')]: q ? 6 : 0 };
    const ranked = entries
      .map((e) => ({ e, s: score(e, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);
    for (const { e } of ranked) {
      const arr = out.get(e.group) ?? [];
      if (arr.length >= (limit[e.group] ?? Infinity)) continue;
      arr.push(e);
      out.set(e.group, arr);
    }
    const last = recent.map((id) => entries.find((e) => e.id === id)).filter((e): e is Entry => e !== undefined).slice(0, 5);
    if (!q && last.length) {
      out.set(pt('Recently opened'), last);
      // Aynı yazı iki kümede birden durmaz.
      out.set(pt('Posts'), (out.get(pt('Posts')) ?? []).filter((e) => !last.includes(e)));
    }
    const order = q ? [pt('Posts'), pt('Site pages'), pt('Downloads'), pt('Pages'), pt('Settings'), pt('Add'), pt('Other')] : [pt('Recently opened'), pt('Add'), pt('Posts'), pt('Other')];
    const text = query.trim();
    // Aranan şey sitede yoksa buradan eklenebilir: yazılan ad ekleme kutusuna taşınır.
    if (text.length > 1)
      out.set(pt('Add'), [
        { id: 'add-query', group: pt('Add'), label: pt('Add “{title}”…', { title: text }), haystack: '', icon: <Plus />, run: () => void setTimeout(() => window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: text })), 60) },
        ...(out.get(pt('Add')) ?? []),
      ]);
    return order.filter((g) => out.get(g)?.length).map((g) => [g, out.get(g)!] as const);
  }, [entries, query, recent]);

  const run = (e: Entry) => {
    onOpenChange(false);
    e.run();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="top-[12dvh] max-sm:top-2 max-sm:max-w-[calc(100%-1rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">{pt('Command palette')}</DialogTitle>
        <DialogDescription className="sr-only">{pt('Search for a page, action or post.')}</DialogDescription>
        <CommandPrimitive shouldFilter={false} loop className="flex flex-col" label={pt('Command palette')}>
          <div className="flex h-13 items-center gap-2.5 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              placeholder={pt('Search or type a command…')}
              className="h-full flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <Kbd>esc</Kbd>
          </div>
          <CommandPrimitive.List className="max-h-[min(26rem,60dvh)] scroll-py-2 overflow-y-auto overscroll-contain p-2">
            <CommandPrimitive.Empty className="py-10 text-center text-sm text-muted-foreground">
              {failed ? pt('The content index could not be loaded.') : pt('No results.')}
            </CommandPrimitive.Empty>
            {open && !index && !failed && !query && (
              <div className="grid gap-3 px-2.5 py-3" role="status">
                <span className="sr-only">{pt('Loading…')}</span>
                {[0, 1, 2].map((i) => <span key={i} className="iskelet h-5" />)}
              </div>
            )}
            {groups.map(([name, items]) => (
              <CommandPrimitive.Group
                key={name}
                heading={name}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {items.map((e) => (
                  <CommandPrimitive.Item
                    key={e.id}
                    value={e.id}
                    onSelect={() => run(e)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm select-none pointer-coarse:min-h-11',
                      'data-[selected=true]:bg-accent [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
                    )}
                  >
                    {e.icon}
                    <span className="min-w-0 flex-1 truncate">{e.label}</span>
                    {e.hint && <span className="shrink-0 truncate text-xs text-muted-foreground">{e.hint}</span>}
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            ))}
          </CommandPrimitive.List>
          <div className="hidden items-center gap-4 border-t px-4 py-2.5 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> {pt('navigate')}</span>
            <span className="flex items-center gap-1.5"><Kbd>↵</Kbd> {pt('open')}</span>
            <span className="ms-auto flex items-center gap-1.5"><Kbd>{typeof navigator !== 'undefined' && !/Mac|iPhone|iPad/.test(navigator.platform) ? 'Ctrl' : '⌘'}</Kbd><Kbd>K</Kbd> {pt('open / close')}</span>
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
