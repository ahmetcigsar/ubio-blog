import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useState } from 'react';
import { Check, Loader2, Pencil, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { cn } from '@/lib/utils';
import { control, count } from './shared';
import type { Page } from './types';

/** Etiketleri düzenleme: yeniden adlandırma (var olan bir ad yazılırsa ikisi birleşir) ve kaldırma. Dosyalar silinmez. */
export function TagsDialog({ open, tags, onClose, onChanged }: { open: boolean; tags: Page['tags']; onClose: () => void; onChanged: (tags: Page['tags'], from: string, to: string | null) => void }) {
  const [edit, setEdit] = useState<{ tag: string; name: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = async (from: string, to: string | null) => {
    if (to !== null && (!to.trim() || to.trim() === from)) return setEdit(null);
    setBusy(true);
    try {
      const res = await api<{ changed: number; tags: Page['tags'] }>('/api/admin/images', { method: 'PATCH', json: { renameTag: from, to } }, pt('The tag could not be saved.'));
      toast.success(to === null ? pt('Tag removed from {n} {n|file|files}', { n: res.changed }) : pt('Tag changed on {n} {n|file|files}', { n: res.changed }));
      onChanged(res.tags, from, to);
      setEdit(null);
      setAsking(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const merges = edit && tags.some((t) => t.tag !== edit.tag && t.tag === edit.name.trim());
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && (setEdit(null), setAsking(null), onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{pt('Manage tags')}</DialogTitle>
          <DialogDescription>{pt('Give a tag the name of another one to merge the two. Removing a tag does not delete any file.')}</DialogDescription>
        </DialogHeader>
        {tags.length === 0 && <p className="text-sm text-muted-foreground">{pt('No tags yet.')}</p>}
        <ul className="grid max-h-[55dvh] gap-1 overflow-y-auto">
          {tags.map((t) => (
            <li key={t.tag} className="flex min-h-9 items-center gap-2 rounded-md px-2 text-sm">
              {edit?.tag === t.tag ? (
                <form onSubmit={(e) => (e.preventDefault(), void change(t.tag, edit.name))} className="flex min-w-0 flex-1 flex-wrap items-center gap-2 py-1">
                  <input autoFocus value={edit.name} onChange={(e) => setEdit({ tag: t.tag, name: e.target.value })} maxLength={40} aria-label={pt('New name of the tag')} className={cn(control, 'h-8 min-w-0 flex-1')} />
                  <Button type="submit" size="sm" disabled={busy || !edit.name.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Check />}{merges ? pt('Merge') : pt('Save')}</Button>
                  <Button type="button" variant="ghost" size="icon-sm" disabled={busy} onClick={() => setEdit(null)} aria-label={pt('Cancel')}><X /></Button>
                </form>
              ) : asking === t.tag ? (
                <>
                  <span className="min-w-0 flex-1">{pt('Remove “{tag}” from {n} {n|file|files}?', { tag: t.tag, n: t.n })}</span>
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => void change(t.tag, null)}>{busy && <Loader2 className="animate-spin" />}{pt('Remove')}</Button>
                  <Button variant="ghost" size="icon-sm" disabled={busy} onClick={() => setAsking(null)} aria-label={pt('Cancel')}><X /></Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate">{t.tag} <span className="tnum text-xs text-muted-foreground">{count(t.n)}</span></span>
                  <Button variant="ghost" size="icon-sm" onClick={() => (setAsking(null), setEdit({ tag: t.tag, name: t.tag }))} aria-label={pt('Rename {name}', { name: t.tag })} title={pt('Rename')}><Pencil /></Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => (setEdit(null), setAsking(t.tag))} aria-label={pt('Remove the tag {tag}', { tag: t.tag })} title={pt('Remove')}><Trash2 /></Button>
                </>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
