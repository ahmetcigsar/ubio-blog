import { adm } from '../../lib/admin-path';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { ExternalLink, FileText, Monitor, Moon, Plus, Search, Settings2, Sun } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { Kbd } from '@/components/admin/ui/kbd';
import { cn } from '@/lib/utils';
import { nav, settingLinks, type CreateItem } from './nav';
import { applyTheme } from './theme';

interface Index {
  posts: { id: number; title: string; status: 'draft' | 'published' | 'scheduled'; alt: string[] }[];
  media: { id: number; category: string; tone: string; title: string; creator: string | null; year: number | null }[];
}
interface Entry { id: string; group: string; label: string; hint?: string; haystack: string; icon?: React.ReactNode; run: () => void }

/** Türkçe harfleri ve aksanları sadeleştirir: "Işık" ile "isik" eşleşir. */
const norm = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

const go = (href: string) => () => { location.href = href; };

function score(e: Entry, q: string) {
  if (!q) return 1;
  const label = norm(e.label);
  if (label.startsWith(q)) return 3;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  return e.haystack.includes(q) ? 1 : 0;
}

/**
 * ⌘K / Ctrl+K komut paleti: sayfalar, "yeni" eylemleri, tema ve tüm yazı/kayıtlar içinde arama.
 * Sayfadaki [data-komut] düğmeleri de paleti açar.
 */
export default function CommandPalette({ create }: { create: CreateItem[] }) {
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
    for (const g of nav())
      for (const n of g.items)
        list.push({ id: `nav-${n.key}`, group: 'Sayfalar', label: n.label, haystack: norm(`${n.label} ${n.keywords ?? ''}`), icon: <n.icon />, run: go(n.href) });
    for (const x of settingLinks())
      list.push({ id: `ayar-${x.href}`, group: 'Ayarlar', label: x.label, haystack: norm(`${x.label} ${x.keywords}`), icon: <Settings2 />, run: go(x.href) });
    for (const c of create) {
      const label = c.kind === 'post' || c.kind === 'idea' ? c.label : c.kind === 'list' ? 'Liste ekle' : `${c.label}: kayıt ekle`;
      list.push({ id: `new-${c.href}`, group: 'Ekle', label, haystack: norm(`yeni ekle ${c.kind === 'idea' ? 'fikir not taslak' : 'kayıt'} ${c.label}`), icon: <Plus style={{ color: `var(--${c.tone})` }} />, run: go(c.href) });
    }
    list.push(
      { id: 'site', group: 'Diğer', label: 'Siteyi yeni sekmede aç', haystack: norm('site aç ana sayfa'), icon: <ExternalLink />, run: () => window.open('/', '_blank', 'noopener') },
      { id: 'tema-sistem', group: 'Diğer', label: 'Tema: sistem', haystack: norm('tema sistem otomatik'), icon: <Monitor />, run: () => applyTheme('system') },
      { id: 'tema-acik', group: 'Diğer', label: 'Tema: açık', haystack: norm('tema açık aydınlık light'), icon: <Sun />, run: () => applyTheme('light') },
      { id: 'tema-koyu', group: 'Diğer', label: 'Tema: koyu', haystack: norm('tema koyu karanlık dark'), icon: <Moon />, run: () => applyTheme('dark') },
    );
    if (index) {
      for (const p of index.posts)
        list.push({
          id: `post-${p.id}`, group: 'Yazılar', label: p.title, hint: p.status === 'draft' ? 'Taslak' : p.status === 'scheduled' ? 'Zamanlandı' : undefined,
          haystack: norm(`${p.title} ${p.alt.join(' ')}`), icon: <FileText style={{ color: 'var(--write)' }} />, run: go(adm(`/posts/${p.id}`)),
        });
      for (const m of index.media) {
        list.push({
          id: `media-${m.id}`, group: 'Kayıtlar', label: m.title, hint: [m.category, m.creator, m.year].filter(Boolean).join(' · '),
          haystack: norm(`${m.title} ${m.creator ?? ''} ${m.year ?? ''} ${m.category}`),
          icon: <span aria-hidden className="mx-[0.3rem] size-2 rounded-full" style={{ background: `var(--${m.tone})` }} />,
          run: go(adm(`/entries/${m.id}`)),
        });
      }
    }
    return list;
  }, [index, create]);

  // Arama boşken yalnızca sayfalar, eylemler ve son birkaç içerik görünür; binlerce kayıt listeyi boğmasın.
  const groups = useMemo(() => {
    const q = norm(query.trim());
    const out = new Map<string, Entry[]>();
    const limit: Record<string, number> = q ? { Yazılar: 8, Kayıtlar: 12 } : { Yazılar: 4, Kayıtlar: 0 };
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
    const order = q ? ['Yazılar', 'Kayıtlar', 'Sayfalar', 'Ayarlar', 'Ekle', 'Diğer'] : ['Sayfalar', 'Ekle', 'Yazılar', 'Diğer'];
    return order.filter((g) => out.get(g)?.length).map((g) => [g, out.get(g)!] as const);
  }, [entries, query]);

  const run = (e: Entry) => {
    onOpenChange(false);
    e.run();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="top-[12dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">Komut paleti</DialogTitle>
        <DialogDescription className="sr-only">Sayfa, eylem, yazı ya da kayıt arayın.</DialogDescription>
        <CommandPrimitive shouldFilter={false} loop className="flex flex-col" label="Komut paleti">
          <div className="flex h-13 items-center gap-2.5 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Ara ya da bir komut yaz…"
              className="h-full flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-muted-foreground"
            />
            <Kbd>esc</Kbd>
          </div>
          <CommandPrimitive.List className="max-h-[min(26rem,60dvh)] scroll-py-2 overflow-y-auto overscroll-contain p-2">
            <CommandPrimitive.Empty className="py-10 text-center text-sm text-muted-foreground">
              {failed ? 'İçerik dizini yüklenemedi.' : 'Sonuç yok.'}
            </CommandPrimitive.Empty>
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
                      'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm select-none',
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
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> gezin</span>
            <span className="flex items-center gap-1.5"><Kbd>↵</Kbd> aç</span>
            <span className="ml-auto flex items-center gap-1.5"><Kbd>{typeof navigator !== 'undefined' && !/Mac|iPhone|iPad/.test(navigator.platform) ? 'Ctrl' : '⌘'}</Kbd><Kbd>K</Kbd> aç / kapat</span>
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
