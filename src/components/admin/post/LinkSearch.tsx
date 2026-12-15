import { pt } from '@/lib/pt';
import { useEffect, useMemo, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { FileText, Library, Link2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { Kbd } from '@/components/admin/ui/kbd';
import { cn } from '@/lib/utils';
import type { LinkTarget } from './SeoPanel';

export interface LinkPick {
  title: string;
  path: string;
  kind: 'post' | 'media' | 'url';
  /** Kaydın görseli (kayıt sonuçlarında). */
  image?: { id: string; url: string; alt: string } | null;
}

const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** İç bağlantı arama (WordPress'in bağlantı penceresi gibi): yayındaki yazılar anında, kayıtlar sunucudan aranır.
 *  `embed` kipinde seçilen adres kendi satırına yazılır ve sitede kart olarak gösterilir. */
export function LinkSearch({ open, mode, locale, pool, initial, onPick, onClose }: {
  open: boolean;
  mode: 'link' | 'embed';
  locale: string;
  pool: LinkTarget[];
  /** Arama kutusunun ilk değeri (seçili metin). */
  initial: string;
  onPick: (p: LinkPick) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [remote, setRemote] = useState<(LinkPick & { cover: string | null })[]>([]);

  useEffect(() => {
    if (open) setQ(initial);
  }, [open, initial]);

  useEffect(() => {
    if (!open || q.trim().length < 2) return setRemote([]);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/admin/link-search?dil=${locale}&q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((j) => setRemote(j.items))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, open, locale]);

  const local = useMemo(() => {
    const terms = fold(q).split(/\s+/).filter(Boolean);
    return pool
      .filter((p) => p.locale === locale && terms.every((t) => fold(`${p.title} ${p.tags.join(' ')}`).includes(t)))
      .slice(0, 8)
      .map((p) => ({ kind: 'post' as const, title: p.title, path: p.path, cover: null }));
  }, [q, pool, locale]);

  const posts = mode === 'embed' ? [] : local;
  const seen = new Set(posts.map((p) => p.path));
  const others = remote.filter((r) => !seen.has(r.path) && (mode === 'link' || r.kind === 'media'));
  const isUrl = /^(https?:\/\/|mailto:|\/)\S+$/.test(q.trim());

  const item = 'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm select-none data-[selected=true]:bg-accent [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';
  const group = '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent showCloseButton={false} className="top-[14dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">{mode === 'embed' ? pt('Embed an entry') : pt('Add a link')}</DialogTitle>
        <DialogDescription className="sr-only">{pt('Search for a post or entry, or paste an address.')}</DialogDescription>
        <CommandPrimitive shouldFilter={false} loop label={pt('Search links')} className="flex flex-col">
          <div className="flex h-12 items-center gap-2.5 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <CommandPrimitive.Input
              value={q}
              onValueChange={setQ}
              // Komut paleti de ⌘K dinler: pencere açıkken tetiklenmesin.
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && (e.preventDefault(), e.stopPropagation())}
              placeholder={mode === 'embed' ? pt('Search for the entry to embed…') : pt('Search for a post or entry, or paste an address…')}
              className="h-full flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-muted-foreground"
            />
            <Kbd>esc</Kbd>
          </div>
          <CommandPrimitive.List className="max-h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain p-2">
            <CommandPrimitive.Empty className="py-8 text-center text-sm text-muted-foreground">
              {q.trim().length < 2 ? pt('Type to search.') : pt('No results.')}
            </CommandPrimitive.Empty>
            {isUrl && mode === 'link' && (
              <CommandPrimitive.Item value={`url:${q}`} onSelect={() => onPick({ kind: 'url', title: '', path: q.trim() })} className={item}>
                <Link2 /><span className="min-w-0 flex-1 truncate">{q.trim()}</span><span className="text-xs text-muted-foreground">{pt('address')}</span>
              </CommandPrimitive.Item>
            )}
            {posts.length > 0 && (
              <CommandPrimitive.Group heading={pt('Posts')} className={group}>
                {posts.map((p) => (
                  <CommandPrimitive.Item key={p.path} value={p.path} onSelect={() => onPick(p)} className={item}>
                    <FileText /><span className="min-w-0 flex-1 truncate">{p.title}</span>
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            )}
            {others.length > 0 && (
              <CommandPrimitive.Group heading={mode === 'embed' ? pt('Entries') : pt('Other')} className={group}>
                {others.map((p) => (
                  <CommandPrimitive.Item key={p.path} value={p.path} onSelect={() => onPick(p)} className={item}>
                    {p.cover ? <img src={p.cover} alt="" className="size-7 shrink-0 rounded object-cover" /> : p.kind === 'post' ? <FileText /> : <Library />}
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <span className={cn('adres shrink-0 truncate text-xs text-muted-foreground')}>{p.path}</span>
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            )}
          </CommandPrimitive.List>
          <div className="hidden items-center gap-4 border-t px-4 py-2.5 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> {pt('navigate')}</span>
            <span className="flex items-center gap-1.5"><Kbd>↵</Kbd> {mode === 'embed' ? pt('embed') : pt('link')}</span>
            {mode === 'embed' && <span className="ms-auto">{pt('Shown on the site as a card with its cover.')}</span>}
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
