import { pt } from '@/lib/pt';
import { adm } from '@/lib/admin-path';
import { useEffect, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Files, FileText, Lightbulb, Loader2, Search, Star, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { api } from './api';
import { cn } from '@/lib/utils';
import { ADD_EVENT, type CreateItem } from './nav';

const row = 'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm select-none data-[selected=true]:bg-accent';
const heading = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

/** Yapıştırılan metindeki adres; "example.com/yazi" gibi https'siz yazılan da tanınır. */
function linkIn(text: string): string | null {
  const full = text.match(/https?:\/\/\S+/i)?.[0];
  if (full) return full;
  return /^[a-z\d-]+(\.[a-z\d-]+)+\/\S+$/i.test(text) ? `https://${text}` : null;
}

/**
 * Ekleme kutusu: "Yeni" düğmesi, telefondaki + ve ⌘K buradan ekler. Boşken türler kart olarak görünür; bir başlık
 * yazılınca (ya da bağlantı yapıştırılınca) yazıya başlanır ya da fikir olarak saklanır.
 */
export default function AddBox({ create }: { create: CreateItem[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const term = query.replace(/\s+/g, ' ').trim().slice(0, 500);
  const link = linkIn(term);
  let host = '';
  try {
    host = link ? new URL(link).hostname.replace(/^www\./, '') : '';
  } catch {
    // Bozuk adres: metin yine de başlık olur.
  }
  const title = ((link ? term.replace(/https?:\/\/\S+/gi, '').trim() : term) || host).slice(0, 200);

  useEffect(() => {
    const show = (q = '') => {
      setQuery(q);
      setOpen(true);
    };
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest('[data-ekle]')) show();
    };
    const onEvent = (e: Event) => show(String((e as CustomEvent).detail ?? ''));
    document.addEventListener('click', onClick);
    window.addEventListener(ADD_EVENT, onEvent);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener(ADD_EVENT, onEvent);
    };
  }, []);

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const go = (href: string) => {
    close();
    location.href = href;
  };

  /** Başlıklı bir taslak açar; bağlantı varsa metne yazılır. `write`: düzenleyiciye gider, yoksa fikir olarak kalır. */
  const draft = async (write: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const body = link ? `[${title.replace(/[[\]]/g, '')}](${link})\n\n` : '';
      const { id } = await api<{ id: number }>('/api/admin/posts', { method: 'POST', json: { action: 'idea', title, body } }, pt('Could not be saved.'));
      if (write) return go(adm(`/posts/${id}`));
      toast.success(pt('Idea saved: {title}', { title }), { action: { label: pt('Start writing'), onClick: () => (location.href = adm(`/posts/${id}`)) } });
      close();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogContent showCloseButton={false} className="top-[8dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">{pt('What would you like to add?')}</DialogTitle>
        <DialogDescription className="sr-only">{pt('Type a title or paste a link, then choose what it is.')}</DialogDescription>
        <CommandPrimitive shouldFilter={false} loop className="flex flex-col" label={pt('What would you like to add?')}>
          <div className="flex h-14 items-center gap-2.5 border-b px-4">
            {busy ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" /> : <Search className="size-4 shrink-0 text-muted-foreground" />}
            <CommandPrimitive.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              maxLength={500}
              placeholder={pt('What would you like to add? A title or a link…')}
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <button type="button" onClick={close} className="shrink-0 text-sm text-muted-foreground hover:text-foreground">{pt('Close')}</button>
          </div>
          <CommandPrimitive.List className="max-h-[min(32rem,62dvh)] scroll-py-2 overflow-y-auto overscroll-contain p-2">
            {term.length < 2 ? (
              <CommandPrimitive.Group className={cn('[&_[cmdk-group-items]]:grid [&_[cmdk-group-items]]:gap-2', create.length === 3 ? '[&_[cmdk-group-items]]:grid-cols-3' : '[&_[cmdk-group-items]]:grid-cols-2', create.length === 4 && 'sm:[&_[cmdk-group-items]]:grid-cols-4', create.length > 4 && 'sm:[&_[cmdk-group-items]]:grid-cols-5')}>
                {create.map((c) => (
                  <CommandPrimitive.Item key={c.href} value={c.href} onSelect={() => go(c.href)}
                    style={{ '--ton': `var(--${c.tone})`, '--ton-fill': `var(--${c.tone}-fill)` } as React.CSSProperties}
                    className="flex h-[5.25rem] cursor-pointer flex-col justify-between rounded-lg border bg-card p-3 text-sm font-semibold select-none transition-colors data-[selected=true]:border-(--ton)/40 data-[selected=true]:bg-(--ton-fill)/10">
                    <span aria-hidden className="ikon-kutu size-8 rounded-lg">{c.kind === 'post' ? <FileText /> : c.kind === 'review' ? <Star /> : c.kind === 'page' ? <Files /> : c.kind === 'file' ? <Upload /> : <Lightbulb />}</span>
                    <span className="truncate">{c.label}</span>
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            ) : (
              <CommandPrimitive.Group heading={pt('What is it?')} className={heading}>
                <CommandPrimitive.Item value="write" onSelect={() => void draft(true)} className={row}>
                  <FileText className="size-4 shrink-0" style={{ color: 'var(--write)' }} /><span className="min-w-0 flex-1 truncate">{pt('Start a post: “{title}”', { title })}</span>
                </CommandPrimitive.Item>
                <CommandPrimitive.Item value="idea" onSelect={() => void draft(false)} className={row}>
                  <Lightbulb className="size-4 shrink-0" style={{ color: 'var(--caution)' }} /><span className="min-w-0 flex-1 truncate">{pt('Save as an idea: “{title}”', { title })}</span>
                </CommandPrimitive.Item>
              </CommandPrimitive.Group>
            )}
          </CommandPrimitive.List>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
