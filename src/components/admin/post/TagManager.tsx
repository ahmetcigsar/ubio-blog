import { pt } from '@/lib/pt';
import { adm } from '../../../lib/admin-path';
import { api } from '@/components/admin/api';
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/admin/ListBar';
import { Button } from '@/components/admin/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';

interface TagRow { tag: string; count: number; published: number; href: string }

/** Etiket yönetimi (WordPress'in Etiketler ekranı gibi): yeniden adlandırma, var olan bir adla birleştirme ve silme.
 *  Adı değişen etiketin sayfası yeni adrese yönlendirilir. */
export default function TagManager({ languages, tags }: { languages: AdminLanguage[]; tags: Record<string, TagRow[]> }) {
  const [locale, setLocale] = useState(languages.find((l) => tags[l.code]?.length)?.code ?? languages[0]!.code);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<{ tag: string; value: string } | null>(null);
  const [remove, setRemove] = useState<TagRow | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = tags[locale] ?? [];
  const shown = useMemo(() => rows.filter((r) => r.tag.includes(q.trim().toLocaleLowerCase(locale))), [rows, q, locale]);

  const call = async (body: object, done: string) => {
    setBusy(true);
    try {
      const json = await api('/api/admin/tag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, pt('The action could not be completed.'));
      sessionStorage.setItem('etiket-bildirim', pt('{done} ({changed} {changed|post|posts})', { done, changed: Number(json.changed) }));
      location.reload();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };
  const save = () => {
    if (!editing) return;
    const to = editing.value.trim().toLocaleLowerCase(locale);
    if (!to || to === editing.tag) return setEditing(null);
    const merge = rows.some((r) => r.tag === to);
    void call({ action: 'rename', locale, from: editing.tag, to }, merge ? pt('“{tag}” was merged into “{to}”', { tag: editing.tag, to }) : pt('“{from}” → “{to}”', { from: editing.tag, to }));
  };
  useEffect(() => {
    const note = sessionStorage.getItem('etiket-bildirim');
    if (note) (sessionStorage.removeItem('etiket-bildirim'), toast.success(note));
  }, []);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {languages.length > 1 && <LocaleTabs languages={languages} value={locale} onChange={setLocale} filled={(l) => Boolean(tags[l]?.length)} />}
        <label className="relative ms-auto min-w-56">
          <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search tags')} aria-label={pt('Search tags')} className="h-9 w-full rounded-md border border-field bg-card pe-3 ps-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60" />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">{pt('If you rename a tag to the name of another existing tag, the two are merged. The old tag page redirects to the new one.')}</p>
      {shown.length === 0 ? (
        <EmptyState title={rows.length ? pt('No tags match the search.') : pt('No tags in this language.')} text={rows.length ? undefined : pt('Tags are added in the settings of a post.')} />
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {shown.map((r) => (
            <li key={r.tag} className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5 last:border-b-0 sm:px-5">
              {editing?.tag === r.tag ? (
                <form className="flex flex-1 items-center gap-2" onSubmit={(e) => (e.preventDefault(), save())}>
                  <input
                    autoFocus
                    value={editing.value}
                    list="etiket-adlari"
                    onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                    onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                    maxLength={40}
                    aria-label={pt('New name for {tag}', { tag: r.tag })}
                    className="h-8 min-w-0 flex-1 rounded-md border border-field bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60"
                  />
                  <datalist id="etiket-adlari">{rows.filter((x) => x.tag !== r.tag).map((x) => <option key={x.tag} value={x.tag} />)}</datalist>
                  <Button size="sm" type="submit" disabled={busy}>{rows.some((x) => x.tag === editing.value.trim().toLocaleLowerCase(locale) && x.tag !== r.tag) ? pt('Merge') : pt('Save')}</Button>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>{pt('Cancel')}</Button>
                </form>
              ) : (
                <>
                  <button type="button" onClick={() => setEditing({ tag: r.tag, value: r.tag })} className="min-h-10 min-w-0 flex-1 truncate text-start font-medium hover:underline hover:underline-offset-4" title={pt('Rename')}>{r.tag}</button>
                  <a href={adm(`/posts?tag=${encodeURIComponent(r.tag)}`)} className="tnum inline-flex min-h-10 items-center text-sm text-muted-foreground no-underline hover:text-foreground">{pt('{count} {count|post|posts}{v2}', { count: r.count, v2: r.published !== r.count ? pt(' · {published} published', { published: r.published }) : '' })}</a>
                  {r.published > 0 && <a href={r.href} target="_blank" rel="noopener" className="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:size-8" aria-label={pt('Tag page of {tag}', { tag: r.tag })}><ExternalLink className="size-4" /></a>}
                  <button type="button" onClick={() => setRemove(r)} className="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:size-8" aria-label={pt('Delete the tag {tag}', { tag: r.tag })}><Trash2 className="size-4" /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={Boolean(remove)} onOpenChange={(v) => !v && setRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete the tag “{tag}”?', { tag: remove?.tag })}</AlertDialogTitle>
            <AlertDialogDescription>{pt('The tag is removed from {count} {count|post|posts}; the posts themselves do not change.', { count: remove?.count })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); if (remove) void call({ action: 'delete', locale, tag: remove.tag }, pt('“{tag}” deleted', { tag: remove.tag })); }}>{pt('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
