import { adm } from '@/lib/admin-path';
import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useState } from 'react';
import { FilePlus2, Loader2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import { control } from './shared';
import { isPicture, type Asset } from './types';

interface Choice { id: number; title: string; status: string }

/** Seçilen görselleri bir yazıya götürür: metnin sonuna eklenir ya da (tek görselse) kapak olur. Yazı düzenleyicide
 *  açılır: taslağa eklenir, yayındaki yazıda "Güncelle" denene kadar site değişmez. */
export function PostPicker({ assets, onClose }: { assets: Asset[] | null; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Choice[] | null>(null);
  const [as, setAs] = useState<'body' | 'cover'>('body');
  const [error, setError] = useState('');
  const open = Boolean(assets?.length);
  const canCover = assets?.length === 1 && isPicture(assets[0]!);
  useEffect(() => {
    if (!open) {
      setQ('');
      setItems(null);
      setAs('body');
      return;
    }
    const stop = new AbortController();
    const t = setTimeout(() => {
      setError('');
      api<{ items: Choice[] }>(`/api/admin/post-choices?q=${encodeURIComponent(q.trim())}`, { signal: stop.signal }).then(
        (r) => setItems(r.items),
        (e: Error) => e.name !== 'AbortError' && setError(e.message),
      );
    }, q ? 250 : 0);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [open, q]);
  const to = (id: number | 'new') => adm(`/posts/${id}?image=${(assets ?? []).map((a) => a.id).join(',')}&as=${canCover ? as : 'body'}`);
  const row = 'flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm outline-none hover:bg-accent focus-visible:bg-accent';
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{assets && assets.length > 1 ? pt('Add {n} files to a post', { n: assets.length }) : pt('Add to a post')}</DialogTitle>
          <DialogDescription>{pt('The post opens in the editor with the file in place. Nothing is published until you say so there.')}</DialogDescription>
        </DialogHeader>
        {canCover && <Segmented value={as} onChange={setAs} label={pt('Add as')} options={[{ value: 'body', label: pt('In the text') }, { value: 'cover', label: pt('As the cover') }]} className="justify-self-start" />}
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search posts')} aria-label={pt('Search posts')} className={cn(control, 'w-full ps-9')} />
        </label>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <ul className="grid max-h-[45dvh] overflow-y-auto">
          <li><a href={to('new')} className={cn(row, 'font-medium')}><FilePlus2 className="size-4 text-muted-foreground" />{pt('New post')}</a></li>
          {items?.map((p) => (
            <li key={p.id}>
              <a href={to(p.id)} className={row}>
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{p.status === 'published' ? pt('Published') : pt('Draft')}</span>
              </a>
            </li>
          ))}
          {!items && !error && <li className="px-2 py-3"><Loader2 className="size-4 animate-spin text-muted-foreground" /></li>}
          {items?.length === 0 && <li className="px-2 py-3 text-sm text-muted-foreground">{pt('No posts match the search.')}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
