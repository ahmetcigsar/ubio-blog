// Kayıt düzenleyicisindeki "Listeler" alanı: kaydın bulunduğu listeler, listeye ekleme ve listeden çıkarma.
// Kaydın diğer alanlarından ayrıdır: değişiklik "Kaydet" beklenmeden hemen uygulanır (bkz. /api/admin/list).
// Yeni kayıtta (`entryId` boş) seçimler yalnızca işaretlenir; kayıt oluşunca sunucu ekler (`onPending`).
import { pt } from '@/lib/pt';
import { adm } from '../../../lib/admin-path';
import { api } from '@/components/admin/api';
import { useState } from 'react';
import { ListPlus, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';

/** `has`: kayıt bu listede mi. */
export interface EntryList { id: number; title: string; count: number; published: boolean; has: boolean }

export function EntryLists({ entryId, initial, labelClass, onPending }: { entryId: number | null; initial: EntryList[]; labelClass: string; /** Yeni kayıtta seçilen listeler. */ onPending?: (ids: number[]) => void }) {
  const [lists, setLists] = useState(initial);
  const [busy, setBusy] = useState(false);
  const pending = entryId === null;
  const mark = (id: number, has: boolean) =>
    setLists((all) => {
      const next = all.map((l) => (l.id === id ? { ...l, has, count: l.count + (has ? 1 : -1) } : l));
      if (pending) onPending?.(next.filter((l) => l.has).map((l) => l.id));
      return next;
    });

  const change = async (list: EntryList, body: { action: 'add' | 'remove'; restore?: unknown }) => {
    if (busy) return null;
    setBusy(true);
    try {
      const json = await api<{ removed?: unknown }>('/api/admin/list', { method: 'PATCH', json: { ...body, id: list.id, ids: [entryId] } });
      mark(list.id, body.action === 'add');
      return json;
    } catch (e) {
      toast.error((e as Error).message || pt('The change could not be saved.'));
      return null;
    } finally {
      setBusy(false);
    }
  };
  const add = async (list: EntryList) => {
    if (pending) return mark(list.id, true);
    if (await change(list, { action: 'add' })) toast.success(pt('Added to “{title}”', { title: list.title }));
  };
  /** Çıkarılan satır (sırası ve listeye özel notu) geri alınabilsin diye saklanır. */
  const remove = async (list: EntryList) => {
    if (pending) return mark(list.id, false);
    const json = await change(list, { action: 'remove' });
    if (!json) return;
    toast.success(pt('Removed from “{title}”', { title: list.title }), {
      action: json.removed ? { label: pt('Undo'), onClick: () => void change(list, { action: 'add', restore: json.removed }) } : undefined,
      duration: 8000,
    });
  };

  const inside = lists.filter((l) => l.has);
  const outside = lists.filter((l) => !l.has);
  return (
    <div className="grid gap-1.5">
      <span className={labelClass}>{pt('Lists')}</span>
      <div className="flex flex-wrap items-center gap-2">
        {inside.map((l) => (
          <span key={l.id} className="inline-flex h-9 max-w-full items-center rounded-md border border-input bg-card text-sm">
            <a href={adm(`/lists/${l.id}`)} className="min-w-0 truncate ps-3 pe-1 no-underline hover:underline">{l.title}</a>
            {!l.published && <span className="shrink-0 pe-1 text-xs text-muted-foreground">{pt('Draft')}</span>}
            <button type="button" disabled={busy} onClick={() => void remove(l)} aria-label={pt('Remove from “{title}”', { title: l.title })} className="grid size-9 shrink-0 place-items-center rounded-e-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-50">
              <X className="size-4" />
            </button>
          </span>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-9" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ListPlus />}{pt('Add to a list')}</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 w-64 overflow-y-auto">
            {outside.map((l) => (
              <DropdownMenuItem key={l.id} onSelect={() => void add(l)}>
                <span className="min-w-0 flex-1 truncate">{l.title}</span>
                {!l.published && <span className="shrink-0 text-xs text-muted-foreground">{pt('Draft')}</span>}
                <span className="tnum shrink-0 text-xs text-muted-foreground">{l.count}</span>
              </DropdownMenuItem>
            ))}
            {outside.length > 0 && !pending && <DropdownMenuSeparator />}
            {!pending && <DropdownMenuItem asChild><a href={adm(`/lists/new?items=${entryId}`)} className="no-underline"><Plus />{pt('New list')}</a></DropdownMenuItem>}
            {pending && outside.length === 0 && <DropdownMenuItem disabled>{pt('No other lists')}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <span className="text-xs text-muted-foreground">{pending ? pt('The entry is added to these lists when you save it.') : pt('List changes apply right away, without saving the entry.')}</span>
    </div>
  );
}
