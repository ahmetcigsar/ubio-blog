// Hazır yanıtlar: yanıt kutusundaki menü (yazışmanın dilindekiler başta) ve düzenleme penceresi.
import { panelLocale, pt } from '@/lib/pt';
import { useState } from 'react';
import { BookmarkPlus, Pencil, Plus, Settings2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import type { ReplyTemplate } from './shared';

const URL_API = '/api/admin/inbox-templates';
type Draft = { id?: string; title: string; body: string; locale: string };

export function TemplateMenu({ templates, locale, canSave, onUse, onEdit }: {
  templates: ReplyTemplate[]; locale?: string; canSave: boolean; onUse: (t: ReplyTemplate) => void; /** `save`: yazılan metinden yeni hazır yanıt; yoksa bütün liste. */ onEdit: (save: boolean) => void;
}) {
  // Yazışmanın dilindekiler önce, dili seçilmemişler sonra, başka dildekiler en sonda.
  const rank = (t: ReplyTemplate) => (t.locale && t.locale === locale ? 0 : !t.locale ? 1 : 2);
  const list = [...templates].sort((a, b) => rank(a) - rank(b));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" size="xs" variant="ghost" className="pointer-coarse:h-9"><BookmarkPlus />{pt('Saved replies')}</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
        {list.length === 0 && <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('No saved replies yet. Write one and choose “Save as a saved reply”.')}</DropdownMenuLabel>}
        {list.map((t) => (
          <DropdownMenuItem key={t.id} onSelect={() => onUse(t)}>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2"><span className="truncate font-medium">{t.title}</span>{t.locale && <span className="text-[0.7rem] text-muted-foreground uppercase">{t.locale}</span>}</span>
              <span className="block truncate text-xs text-muted-foreground">{t.body}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!canSave} onSelect={() => onEdit(true)}><Plus />{pt('Save as a saved reply')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onEdit(false)}><Settings2 />{pt('Edit saved replies…')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** `initial` verilirse doğrudan yeni kayıt formuyla açılır. */
export function TemplateDialog({ templates, locales, initial, onClose, onChange }: { templates: ReplyTemplate[]; locales: string[]; initial: { body: string; locale: string } | null; onClose: () => void; onChange: (list: ReplyTemplate[]) => void }) {
  const [draft, setDraft] = useState<Draft | null>(initial ? { title: '', ...initial } : null);
  const [busy, setBusy] = useState(false);
  const names = new Intl.DisplayNames([panelLocale()], { type: 'language' });
  const codes = [...new Set([...locales, ...(draft?.locale ? [draft.locale] : [])])];

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await api<{ templates: ReplyTemplate[] }>(URL_API, { method: 'POST', json: draft });
      onChange(res.templates);
      toast(pt('Saved reply saved'));
      if (initial) onClose();
      else setDraft(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (t: ReplyTemplate) => {
    try {
      const res = await api<{ templates: ReplyTemplate[] }>(`${URL_API}?id=${encodeURIComponent(t.id)}`, { method: 'DELETE' });
      onChange(res.templates);
      toast(pt('Saved reply deleted'), {
        action: {
          label: pt('Undo'),
          onClick: () => {
            const { id: _id, ...rest } = t;
            api<{ templates: ReplyTemplate[] }>(URL_API, { method: 'POST', json: rest }).then((r) => onChange(r.templates)).catch((e: Error) => toast.error(e.message));
          },
        },
      });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>{draft ? (draft.id ? pt('Edit saved reply') : pt('New saved reply')) : pt('Saved replies')}</DialogTitle>
        <DialogDescription>{pt('{name} in a saved reply becomes the first name.')}</DialogDescription>
        {draft ? (
          <form className="grid gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Name of the saved reply')}</span><input className="input h-9" autoFocus maxLength={80} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
            {codes.length > 1 && (
              <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Language')}</span>
                <select className="input h-9 py-0" value={draft.locale} onChange={(e) => setDraft({ ...draft, locale: e.target.value })}>
                  <option value="">{pt('Any language')}</option>
                  {codes.map((l) => <option key={l} value={l}>{names.of(l)}</option>)}
                </select>
              </label>
            )}
            <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Text ##reply')}</span><textarea className="input min-h-32 py-2 leading-relaxed [field-sizing:content]" maxLength={4000} lang={draft.locale || undefined} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy || !draft.title.trim() || draft.body.trim().length < 2}>{pt('Save')}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => (initial ? onClose() : setDraft(null))}>{pt('Cancel')}</Button>
            </div>
          </form>
        ) : (
          <>
            {templates.length === 0 ? <p className="text-sm text-muted-foreground">{pt('No saved replies yet.')}</p> : (
              <ul className="divide-y rounded-lg border">
                {templates.map((t) => (
                  <li key={t.id} className="flex items-center gap-1 px-3 py-2">
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="flex items-baseline gap-2"><span className="truncate font-medium">{t.title}</span>{t.locale && <span className="text-[0.7rem] text-muted-foreground uppercase">{t.locale}</span>}</span>
                      <span className="block truncate text-xs text-muted-foreground">{t.body}</span>
                    </span>
                    <Button size="icon-sm" variant="ghost" onClick={() => setDraft({ locale: '', ...t })} aria-label={pt('Edit {title}', { title: t.title })}><Pencil /></Button>
                    <Button size="icon-sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void remove(t)} aria-label={pt('Delete {title}', { title: t.title })}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
            )}
            <div><Button size="sm" variant="outline" onClick={() => setDraft({ title: '', body: '', locale: '' })}><Plus />{pt('New saved reply')}</Button></div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
