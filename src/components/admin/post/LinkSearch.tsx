import { pt } from '@/lib/pt';
import { useEffect, useMemo, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Download, FileText, Link2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { Kbd } from '@/components/admin/ui/kbd';
import { cn } from '@/lib/utils';
import type { LinkTarget } from './SeoPanel';

export interface LinkPick {
  title: string;
  path: string;
  kind: 'post' | 'page' | 'url' | 'download';
  /** İndirme dosyasının tam adresi: metinde tek başına bir satırda kart olur. */
  url?: string;
  /** Adın yanında görünen kısa bilgi (dosya boyutu, gizli bağlantı…). */
  hint?: string;
}

const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** İç bağlantı arama (WordPress'in bağlantı penceresi gibi): düzenleyicinin bildiği yazılar anında, diğerleri sitedeki
 *  aramayla sunucudan bulunur. */
export function LinkSearch({ open, only, locale, pool, initial, onPick, onClose }: {
  open: boolean;
  /** 'downloads': yalnızca İndirmeler'deki dosyalar ("Dosya ekle"); arama boşken son değişenler listelenir. */
  only?: 'downloads';
  locale: string;
  pool: LinkTarget[];
  /** Arama kutusunun ilk değeri (seçili metin). */
  initial: string;
  onPick: (p: LinkPick) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [remote, setRemote] = useState<(LinkPick & { cover: string | null })[]>([]);

  // Dosya listesi yüklenene ya da modülün kapalı olduğu anlaşılana dek boş listede ne yazacağı.
  const [note, setNote] = useState<'loading' | 'off' | null>(null);

  useEffect(() => {
    if (open) setQ(initial);
  }, [open, initial]);

  useEffect(() => {
    if (!open || (!only && q.trim().length < 2)) return setRemote([]);
    if (only) setNote('loading');
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/admin/link-search?dil=${locale}&q=${encodeURIComponent(q)}${only ? `&what=${only}` : ''}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((j) => {
          setRemote(j.items);
          setNote(j.off ? 'off' : null);
        })
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, open, locale, only]);

  const local = useMemo(() => {
    if (only) return [];
    const terms = fold(q).split(/\s+/).filter(Boolean);
    return pool
      .filter((p) => p.locale === locale && terms.every((t) => fold(`${p.title} ${p.tags.join(' ')}`).includes(t)))
      .slice(0, 8)
      .map((p) => ({ kind: p.postId < 0 ? ('page' as const) : ('post' as const), title: p.title, path: p.path, cover: null }));
  }, [q, pool, locale, only]);

  // Sayfalar eksi kimlikle gelir (bkz. page-admin → pageLinkPool); yazıların altında ayrı listelenir.
  const posts = local.filter((p) => p.kind === 'post');
  const pages = local.filter((p) => p.kind === 'page');
  const seen = new Set(local.map((p) => p.path));
  const others = remote.filter((r) => r.kind !== 'download' && !seen.has(r.path));
  const files = remote.filter((r) => r.kind === 'download');
  const isUrl = !only && /^(https?:\/\/|mailto:|\/)\S+$/.test(q.trim());

  const item = 'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm select-none data-[selected=true]:bg-accent [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';
  const group = '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent showCloseButton={false} className="top-[14dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">{only ? pt('Insert a file') : pt('Add a link')}</DialogTitle>
        <DialogDescription className="sr-only">{only ? pt('Choose a file from Downloads.') : pt('Search for a post, page or file, or paste an address.')}</DialogDescription>
        <CommandPrimitive shouldFilter={false} loop label={pt('Search links')} className="flex flex-col">
          <div className="flex h-12 items-center gap-2.5 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <CommandPrimitive.Input
              value={q}
              onValueChange={setQ}
              // Komut paleti de ⌘K dinler: pencere açıkken tetiklenmesin.
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && (e.preventDefault(), e.stopPropagation())}
              placeholder={only ? pt('Search files…') : pt('Search for a post, page or file, or paste an address…')}
              className="h-full flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-muted-foreground"
            />
            <Kbd>esc</Kbd>
          </div>
          <CommandPrimitive.List className="max-h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain p-2">
            <CommandPrimitive.Empty className="py-8 text-center text-sm text-muted-foreground">
              {only ? (note === 'loading' ? '…' : note === 'off' ? pt('The Downloads module is switched off.') : q.trim() ? pt('No results.') : pt('No file can be inserted yet. Closed files do not appear here.')) : q.trim().length < 2 ? pt('Type to search.') : pt('No results.')}
            </CommandPrimitive.Empty>
            {isUrl && (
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
            {pages.length > 0 && (
              <CommandPrimitive.Group heading={pt('Pages')} className={group}>
                {pages.map((p) => (
                  <CommandPrimitive.Item key={p.path} value={p.path} onSelect={() => onPick(p)} className={item}>
                    <FileText /><span className="min-w-0 flex-1 truncate">{p.title}</span>
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            )}
            {files.length > 0 && (
              <CommandPrimitive.Group heading={pt('Downloads')} className={group}>
                {files.map((p) => (
                  <CommandPrimitive.Item key={p.path} value={p.path} onSelect={() => onPick(p)} className={item}>
                    <Download /><span className="min-w-0 flex-1 truncate">{p.title}</span>
                    {p.hint && <span className="shrink-0 text-xs text-muted-foreground">{p.hint}</span>}
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            )}
            {others.length > 0 && (
              <CommandPrimitive.Group heading={pt('Other')} className={group}>
                {others.map((p) => (
                  <CommandPrimitive.Item key={p.path} value={p.path} onSelect={() => onPick(p)} className={item}>
                    {p.cover ? <img src={p.cover} alt="" className="size-7 shrink-0 rounded object-cover" /> : <FileText />}
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <span className={cn('adres shrink-0 truncate text-xs text-muted-foreground')}>{p.path}</span>
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            )}
          </CommandPrimitive.List>
          <div className="hidden items-center gap-4 border-t px-4 py-2.5 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> {pt('navigate')}</span>
            <span className="flex items-center gap-1.5"><Kbd>↵</Kbd> {only ? pt('insert') : pt('link')}</span>
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
