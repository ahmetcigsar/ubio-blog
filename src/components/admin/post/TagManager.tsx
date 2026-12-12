import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Toaster } from '@/components/admin/ui/sonner';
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
      const res = await fetch('/api/yonetim/etiket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'İşlem yapılamadı.');
      sessionStorage.setItem('etiket-bildirim', `${done} (${json.changed} yazı)`);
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
    void call({ action: 'rename', locale, from: editing.tag, to }, merge ? `“${editing.tag}”, “${to}” ile birleştirildi` : `“${editing.tag}” → “${to}”`);
  };
  useEffect(() => {
    const note = sessionStorage.getItem('etiket-bildirim');
    if (note) (sessionStorage.removeItem('etiket-bildirim'), toast.success(note));
  }, []);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {languages.length > 1 && <LocaleTabs languages={languages} value={locale} onChange={setLocale} filled={(l) => Boolean(tags[l]?.length)} />}
        <label className="relative ml-auto min-w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Etiket ara" aria-label="Etiket ara" className="h-9 w-full rounded-md border border-input bg-card pr-3 pl-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25" />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">Bir etiketi var olan başka bir etiketin adıyla yeniden adlandırırsanız ikisi birleşir. Eski etiket sayfası yenisine yönlendirilir.</p>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">{rows.length ? 'Aramaya uyan etiket yok.' : 'Bu dilde etiket yok.'}</p>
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
                    aria-label={`${r.tag} için yeni ad`}
                    className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
                  />
                  <datalist id="etiket-adlari">{rows.filter((x) => x.tag !== r.tag).map((x) => <option key={x.tag} value={x.tag} />)}</datalist>
                  <Button size="sm" type="submit" disabled={busy}>{rows.some((x) => x.tag === editing.value.trim().toLocaleLowerCase(locale) && x.tag !== r.tag) ? 'Birleştir' : 'Kaydet'}</Button>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>Vazgeç</Button>
                </form>
              ) : (
                <>
                  <button type="button" onClick={() => setEditing({ tag: r.tag, value: r.tag })} className="min-w-0 flex-1 truncate text-left font-medium hover:underline hover:underline-offset-4" title="Yeniden adlandır">{r.tag}</button>
                  <a href={`/yonetim/yazilar?etiket=${encodeURIComponent(r.tag)}`} className="tnum text-sm text-muted-foreground no-underline hover:text-foreground">{r.count} yazı{r.published !== r.count ? ` · ${r.published} yayında` : ''}</a>
                  {r.published > 0 && <a href={r.href} target="_blank" rel="noopener" className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`${r.tag} etiket sayfası`}><ExternalLink className="size-4" /></a>}
                  <button type="button" onClick={() => setRemove(r)} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label={`${r.tag} etiketini sil`}><Trash2 className="size-4" /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={Boolean(remove)} onOpenChange={(v) => !v && setRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>“{remove?.tag}” etiketi silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>Etiket {remove?.count} yazıdan kaldırılır; yazıların kendisi değişmez.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); if (remove) void call({ action: 'delete', locale, tag: remove.tag }, `“${remove.tag}” silindi`); }}>Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster position="bottom-center" />
    </div>
  );
}
