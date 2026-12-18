import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDownToLine, ArrowUpToLine, Check, ExternalLink, GripVertical, Heart, ListOrdered, Loader2, MessageSquareText, MoreHorizontal, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { defaultLocale } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { slugify } from '@/lib/format';
import { SeoFields } from '@/components/admin/SeoFields';
import type { ItemSeo } from '@/lib/item-seo';

/** Listeye eklenebilecek kayıt; `category`, `tone` ve `square` kaydın kategorisinden gelir. */
export interface PickItem { id: number; category: string; tone: string; square: boolean; title: string; creator: string | null; year: number | null; image: string | null }
/** Listedeki bir kayıt ve listeye özel notu ("neden listede"); `i18n`: diğer dillerdeki not. */
export interface ListEntry { id: number; note: string; i18n: Record<string, { note?: string }> }
export interface ListSnapshot {
  id: number | null;
  title: string;
  intro: string;
  /** Diğer dillerin başlık ve girişi: { en: { title, intro } } */
  i18n: Record<string, { title?: string; intro?: string; prompt?: string }>;
  /** Ziyaretçi yorumları ve başlıklarındaki soru. */
  commentsOpen: boolean;
  prompt: string;
  slug: string;
  ranked: boolean;
  published: boolean;
  items: ListEntry[];
  /** Sayfaya özel arama başlığı, açıklama ve noindex. */
  seo: ItemSeo;
}
/** Arama sonucu önizlemesi için: liste başlığı şablonu, ayraç, dile göre site adı ve listeler adresi. */
export interface ListSeoPreview { host: string; template: string; separator: string; siteNames: Record<string, string>; base: Record<string, string> }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const meta = (it: PickItem) => [it.category, it.creator, it.year].filter(Boolean).join(' · ');

/**
 * Liste düzenleyicisi: üstte listenin bilgileri, altında kayıtları. Kayıtlar tutamaçtan sürüklenerek (dokunmatikte de),
 * klavyede tutamaç odaktayken ok tuşlarıyla ya da ⋯ menüsünden sıralanır. Kayıt ekleme geniş ekranda yan sütunda,
 * telefonda alttan açılan pencerededir.
 */
export default function ListEditor({ initial, library, likes = {}, comments = null, languages, base, seoPreview }: { initial: ListSnapshot; /** Kayıtların "Ben de sevdim" sayıları. */ likes?: Record<number, number>; /** Yayımlanmış yorum sayısı; Yorumlar modülü kapalıysa null (ayar gizlenir). */ comments?: number | null; /** Listelerin sitedeki adresi: /lists · /listeler */ base: string; library: PickItem[]; languages: AdminLanguage[]; seoPreview?: ListSeoPreview }) {
  const isNew = initial.id === null;
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const current = others.find((l) => l.code === lang) ?? others[0];
  const [form, setForm] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState<number | null>(null);
  const [moveFor, setMoveFor] = useState<number | null>(null);
  const savedKey = useRef(JSON.stringify(initial));
  // Sitedeki adres ve yayın durumu: yerinde kayıttan sonra sunucunun döndürdüğüyle güncellenir.
  const [live, setLive] = useState({ slug: initial.slug, published: initial.published });
  // Kayıt sürerken ikinci bir ⌘S aynı listeyi bir kez daha oluşturmasın.
  const inflight = useRef(false);
  const byId = useMemo(() => new Map(library.map((i) => [i.id, i])), [library]);
  const set = (patch: Partial<ListSnapshot>) => setForm((f) => ({ ...f, ...patch }));
  const setI18n = (code: string, patch: { title?: string; intro?: string; prompt?: string }) => setForm((f) => ({ ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } }));
  const setItems = (fn: (items: ListEntry[]) => ListEntry[]) => setForm((f) => ({ ...f, items: fn(f.items) }));
  const dirty = JSON.stringify(form) !== savedKey.current;
  const inList = useMemo(() => new Set(form.items.map((e) => e.id)), [form.items]);

  const move = useCallback((from: number, to: number) => {
    setItems((items) => {
      if (to < 0 || to >= items.length || from === to) return items;
      const next = [...items];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it!);
      return next;
    });
  }, []);
  const add = (id: number) => setItems((items) => (items.some((e) => e.id === id) ? items : [...items, { id, note: '', i18n: {} }]));
  const removeItem = (id: number) => setItems((items) => items.filter((e) => e.id !== id));
  const patchEntry = (id: number, patch: Partial<ListEntry>) => setItems((items) => items.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  // --- Sürükleyerek sıralama (fare ve dokunmatik): tutamaç parmağı izler, satırın ortası geçilince yer değişir. ---
  const rowRefs = useRef(new Map<number, HTMLLIElement>());
  const [dragId, setDragId] = useState<number | null>(null);
  const dragStartY = useRef(0);
  const onHandleDown = (e: ReactPointerEvent<HTMLButtonElement>, id: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // İşaretçi yakalanamazsa sürükleme yine de çalışır (imleç tutamaçtan çıkmadıkça).
    }
    dragStartY.current = e.clientY;
    setDragId(id);
  };
  const onHandleMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragId === null) return;
    const y = e.clientY;
    // Ekranın kenarına yaklaşınca sayfa kayar; uzun listede en alttaki kayıt da başa taşınabilsin.
    // Parmak o yöne en az 24 piksel ilerlemişse: kenara yakın başlayan sürükleme sayfayı hemen kaydırmasın.
    if (y < 90 && y < dragStartY.current - 24) window.scrollBy(0, -12);
    else if (y > window.innerHeight - 140 && y > dragStartY.current + 24) window.scrollBy(0, 12);
    setForm((f) => {
      const from = f.items.findIndex((x) => x.id === dragId);
      let to = from;
      f.items.forEach((x, i) => {
        const r = rowRefs.current.get(x.id)?.getBoundingClientRect();
        if (!r) return;
        if (i < from && y < r.top + r.height / 2) to = Math.min(to, i);
        if (i > from && y > r.top + r.height / 2) to = Math.max(to, i);
      });
      if (to === from) return f;
      const next = [...f.items];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it!);
      return { ...f, items: next };
    });
  };
  const onHandleUp = () => setDragId(null);
  const onHandleKey = (e: ReactKeyboardEvent, i: number) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
      // Taşınan satırın tutamacı odakta kalsın.
      requestAnimationFrame(() => (e.target as HTMLElement).focus());
    }
  };

  const save = useCallback(async () => {
    if (inflight.current) return;
    if (!form.title.trim()) {
      setError(pt('Give the list a name.'));
      return;
    }
    inflight.current = true;
    setSaving(true);
    setError('');
    try {
      const json = await api(`/api/admin/list${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', json: { ...form, slug: slugTouched ? form.slug : '' } }, pt('The list could not be saved.'));
      if (!form.id) {
        // Yeni liste: kalıcı adresine geçilir (sayfa yeniden yüklenir, uyarı gösterilmesin).
        // Kilit bilerek açılmaz: sayfa değişene kadar ikinci bir kayıt başlamasın.
        savedKey.current = JSON.stringify(form);
        location.href = adm(`/lists/${json.id}`);
        return;
      }
      savedKey.current = JSON.stringify(form);
      setForm((f) => ({ ...f }));
      if (typeof json.slug === 'string') setLive({ slug: json.slug, published: json.published === true });
      toast.success(form.published ? pt('List saved and published') : pt('Draft saved'));
    } catch (e) {
      const msg = (e as Error).message || pt('The list could not be saved.');
      setError(msg);
      toast.error(msg);
    }
    inflight.current = false;
    setSaving(false);
  }, [form, slugTouched]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(form) !== savedKey.current) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [save, form]);

  const remove = async () => {
    const res = await fetch(`/api/admin/list?id=${form.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error(pt('The list could not be deleted.'));
    savedKey.current = JSON.stringify(form);
    location.href = adm('/lists');
  };

  const slugShown = slugTouched ? form.slug : slugify(form.title);
  const noteOf = (code: string) => (e: ListEntry) => (code === defaultLocale() ? e.note : e.i18n[code]?.note ?? '');

  return (
    <div className="grid grid-cols-1 gap-5 pb-20 lg:grid-cols-[minmax(0,1fr)_22rem] lg:pb-0" style={{ ['--c' as string]: 'var(--watch)' }}>
      <div className="grid min-w-0 content-start gap-5">
        <section className="grid gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-6">
          <div className="grid gap-4">
            <label className="grid gap-1.5"><span className={label}>{pt('List name')}</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} autoFocus={isNew} placeholder={pt('My 10 favourite films')} className={cn(field, 'h-10 text-base font-medium')} /></label>
            <label className="grid gap-1.5"><span className={label}>{pt('Short description')}</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={600} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} /></label>
          </div>
          {current && (
            <div className="grid gap-4 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">{pt('Other languages')}</span>
                {others.length > 1 ? (
                  <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(form.i18n[code]?.title?.trim())} />
                ) : (
                  <span className="text-sm text-muted-foreground">{current.name}</span>
                )}
              </div>
              <div key={current.code} className="grid gap-4 sm:grid-cols-2" lang={current.code} dir={current.dir}>
                <label className="grid gap-1.5"><span className={label}>{pt('List name ({name})', { name: current.name })}</span><input value={form.i18n[current.code]?.title ?? ''} onChange={(e) => setI18n(current.code, { title: e.target.value })} maxLength={120} placeholder={pt('If empty, the list appears in this language with its name in the fallback language')} className={cn(field, 'h-10 text-base')} /></label>
                <label className="grid gap-1.5"><span className={label}>{pt('Short description ({name})', { name: current.name })}</span><textarea value={form.i18n[current.code]?.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={600} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} /></label>
              </div>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
            <label className="grid min-w-0 gap-1.5">
              <span className={label}>{pt('Address')}</span>
              <div className="adres flex h-9 items-center overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25">
                <span className="shrink-0 border-e bg-muted px-2.5 text-xs leading-9 text-muted-foreground">{base}/</span>
                <input value={slugShown} onChange={(e) => { setSlugTouched(e.target.value !== ''); set({ slug: e.target.value }); }} placeholder={pt('generated-from-the-name')} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none" />
              </div>
            </label>
            <label className="flex h-10 items-center justify-between gap-2.5 text-sm sm:h-9 sm:justify-start">{pt('Show numbering')}<Switch checked={form.ranked} onCheckedChange={(v) => set({ ranked: v })} /></label>
            <label className="flex h-10 items-center justify-between gap-2.5 text-sm sm:h-9 sm:justify-start">{pt('Published')}<Switch checked={form.published} onCheckedChange={(v) => set({ published: v })} /></label>
          </div>
        </section>

        {comments !== null && (
          <section className="grid gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-6">
            <label className="flex items-center justify-between gap-4">
              <span className="grid gap-0.5">
                <span className="flex items-baseline gap-2 text-sm font-semibold">{pt('Open to comments')}{comments > 0 && <a href={adm('/inbox?status=comments')} className="tnum text-xs font-normal text-muted-foreground underline underline-offset-2">{pt('{n} {n|comment|comments}', { n: comments })}</a>}</span>
                <span className="text-xs text-muted-foreground">{pt('New comments wait for your approval in the Inbox. When closed, published ones stay on the page.')}</span>
              </span>
              <Switch checked={form.commentsOpen} onCheckedChange={(v) => set({ commentsOpen: v })} />
            </label>
            {form.commentsOpen && (
              <div className={cn('grid gap-4', current && 'sm:grid-cols-2')}>
                <label className="grid content-start gap-1.5"><span className={label}>{pt('Question for visitors')}</span><input value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} maxLength={160} placeholder={pt('What would be on your list?')} className={field} /><span className="text-xs text-muted-foreground">{pt('Shown above the comments. If empty, the heading is “Comments”.')}</span></label>
                {current && <label className="grid content-start gap-1.5"><span className={label}>{pt('Question ({name})', { name: current.name })}</span><input key={current.code} lang={current.code} dir={current.dir} value={form.i18n[current.code]?.prompt ?? ''} onChange={(e) => setI18n(current.code, { prompt: e.target.value })} maxLength={160} className={field} />{others.length > 1 && <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(form.i18n[code]?.prompt?.trim())} />}</label>}
              </div>
            )}
          </section>
        )}

        <section className="min-w-0 rounded-2xl border bg-card p-3 shadow-tile sm:p-5" aria-labelledby="liste-icerik">
          <div className="mb-2 flex items-center gap-2 px-1">
            <h2 id="liste-icerik" className="flex items-baseline gap-2 text-sm font-semibold"><Rich text={pt('In this list<0>{items}</0>', { items: form.items.length })} tags={[<span className="tnum text-xs font-normal text-muted-foreground" />]} /></h2>
            <Button size="sm" className="ms-auto lg:hidden" onClick={() => setPickerOpen(true)}><Plus />{pt('Add entry')}</Button>
          </div>
          {form.items.length === 0 ? (
            <div className="grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center">
              <ListOrdered className="size-7 text-muted-foreground" />
              <p className="max-w-xs text-sm text-muted-foreground">{pt('Pick from your entries and add them; drag the handle to reorder.')}</p>
              <Button className="lg:hidden" onClick={() => setPickerOpen(true)}><Plus />{pt('Add entry')}</Button>
            </div>
          ) : (
            <ol className="grid grid-cols-1 gap-1.5">
              {form.items.map((entry, i) => {
                const it = byId.get(entry.id);
                if (!it) return null;
                const hasNote = Boolean(entry.note.trim() || Object.values(entry.i18n).some((v) => v.note?.trim()));
                const open = noteOpen === entry.id;
                return (
                  <li
                    key={entry.id}
                    ref={(el) => { if (el) rowRefs.current.set(entry.id, el); else rowRefs.current.delete(entry.id); }}
                    className={cn('rounded-xl border bg-background transition-shadow', dragId === entry.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}
                  >
                    <div className="flex items-center gap-2 py-1.5 pe-1 ps-0.5 sm:gap-3">
                      <button
                        type="button"
                        onPointerDown={(e) => onHandleDown(e, entry.id)}
                        onPointerMove={onHandleMove}
                        onPointerUp={onHandleUp}
                        onPointerCancel={onHandleUp}
                        onKeyDown={(e) => onHandleKey(e, i)}
                        aria-label={pt('{title}: drag to move, or use the arrow keys', { title: it.title })}
                        className={cn('grid h-11 w-8 shrink-0 touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none', dragId === entry.id ? 'cursor-grabbing' : 'cursor-grab')}
                      >
                        <GripVertical className="size-4" />
                      </button>
                      {form.ranked && <span className="tnum w-6 shrink-0 text-center text-sm font-semibold text-muted-foreground">{i + 1}</span>}
                      <span className={cn('w-9 shrink-0 overflow-hidden rounded-md bg-muted', it.square ? 'aspect-square' : 'aspect-[2/3]')}>{it.image && <img src={it.image} alt="" loading="lazy" draggable={false} className="size-full object-cover" />}</span>
                      <button type="button" onClick={() => setNoteOpen(open ? null : entry.id)} className="min-w-0 flex-1 text-start" aria-expanded={open}>
                        <span className="block truncate text-sm font-medium">{it.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {hasNote && !open ? <span className="text-foreground/80">{entry.note || Object.values(entry.i18n).find((v) => v.note)?.note}</span> : meta(it)}
                        </span>
                      </button>
                      {likes[entry.id]! > 0 && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title={pt('Reactions')}><Heart className="size-3.5" /><span className="tnum">{likes[entry.id]}</span><span className="sr-only">{pt('Reactions')}</span></span>}
                      {hasNote && <MessageSquareText className="size-4 shrink-0 text-muted-foreground" aria-label={pt('Has a note')} />}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="size-10 shrink-0 sm:size-9" aria-label={pt('{title}: options', { title: it.title })}><MoreHorizontal /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-48">
                          <DropdownMenuItem onSelect={() => setNoteOpen(entry.id)}><MessageSquareText />{hasNote ? pt('Edit note') : pt('Add a note')}</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem disabled={i === 0} onSelect={() => move(i, 0)}><ArrowUpToLine />{pt('Move to the top')}</DropdownMenuItem>
                          <DropdownMenuItem disabled={i === form.items.length - 1} onSelect={() => move(i, form.items.length - 1)}><ArrowDownToLine />{pt('Move to the end')}</DropdownMenuItem>
                          <DropdownMenuItem disabled={form.items.length < 3} onSelect={() => setMoveFor(entry.id)}><ListOrdered />{pt('Move to position…')}</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => removeItem(entry.id)}><X />{pt('Remove from the list')}</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    {moveFor === entry.id && (
                      <MoveTo count={form.items.length} at={i} onMove={(to) => { move(i, to); setMoveFor(null); }} onCancel={() => setMoveFor(null)} />
                    )}
                    {open && (
                      <div className="grid gap-3 border-t px-3 py-3">
                        <label className="grid gap-1.5">
                          <span className={label}>{pt('Note for this list')}</span>
                          <textarea autoFocus value={entry.note} onChange={(e) => patchEntry(entry.id, { note: e.target.value })} maxLength={400} rows={2} placeholder={pt('Why is it on the list? Shown under the entry on the site.')} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
                        </label>
                        {others.map((l) => (
                          <label key={l.code} className="grid gap-1.5" lang={l.code} dir={l.dir}>
                            <span className={label}>{pt('Note ({name})', { name: l.name })}</span>
                            <textarea value={noteOf(l.code)(entry)} onChange={(e) => patchEntry(entry.id, { i18n: { ...entry.i18n, [l.code]: { note: e.target.value } } })} maxLength={400} rows={1} className={cn(field, 'h-auto min-h-10 py-2 leading-relaxed [field-sizing:content]')} />
                          </label>
                        ))}
                        <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={() => setNoteOpen(null)}><Check />{pt('OK')}</Button></div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <SeoFields
          value={form.seo}
          onChange={(seo) => set({ seo })}
          languages={languages}
          titleOf={(code) => (code === defaultLocale() ? form.title : form.i18n[code]?.title?.trim() || form.title)}
          descriptionOf={(code) => (code === defaultLocale() ? form.intro : form.i18n[code]?.intro?.trim() || form.intro).trim().slice(0, 160)}
          content={{ kind: 'list', text: (code) => (code === defaultLocale() ? form.intro : form.i18n[code]?.intro?.trim() || form.intro), image: form.items.some((e) => Boolean(byId.get(e.id)?.image)), items: form.items.length }}
          preview={seoPreview && { ...seoPreview, url: (code) => `${seoPreview.base[code] ?? ''}/${slugShown}` }}
        />

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-1 flex items-center gap-2 rounded-xl border bg-background/90 p-2 backdrop-blur-md lg:bottom-3">
          <Button onClick={save} disabled={saving || (!dirty && !isNew)} title="⌘S">{saving && <Loader2 className="animate-spin" />}{isNew ? pt('Create') : pt('Save')}</Button>
          <Button variant="ghost" asChild><a href={adm('/lists')}>{pt('Cancel')}</a></Button>
          <span className="ms-auto flex items-center gap-1">
            {!isNew && <Button variant="ghost" size="sm" asChild><a href={`${base}/${live.slug}`} target="_blank" rel="noopener"><ExternalLink /><span className="hidden sm:inline">{live.published ? pt('View on the site') : pt('Preview ##verb')}</span></a></Button>}
            {!isNew && <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 /><span className="hidden sm:inline">{pt('Delete')}</span></Button>}
          </span>
        </div>
      </div>

      {/* Geniş ekranda yan sütun. */}
      <aside className="hidden min-w-0 content-start gap-3 rounded-2xl border bg-card p-4 shadow-tile lg:sticky lg:top-[5rem] lg:grid lg:max-h-[calc(100dvh-6rem)] lg:overflow-hidden" aria-label={pt('Add entry')}>
        <h2 className="text-sm font-semibold">{pt('Add entry')}</h2>
        <Picker library={library} inList={inList} onAdd={add} listClass="lg:max-h-[calc(100dvh-15rem)]" />
      </aside>

      {/* Telefonda alttan açılan pencere: art arda birden çok kayıt eklenir, "Bitti" ile kapanır. */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="kayit-ekle-baslik">
          <button type="button" className="absolute inset-0 bg-black/45" aria-label={pt('Close')} onClick={() => setPickerOpen(false)} />
          <div className="absolute inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] grid max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] gap-3 rounded-2xl border bg-popover p-3 pt-2 shadow-2xl">
            <div>
              <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-border" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <h2 id="kayit-ekle-baslik" className="text-sm font-semibold">{pt('Add entry')}</h2>
                <span className="tnum text-xs text-muted-foreground">{pt('{items} {items|entry|entries} in the list', { items: form.items.length })}</span>
                <Button size="sm" className="ms-auto" onClick={() => setPickerOpen(false)}><Check />{pt('Done')}</Button>
              </div>
            </div>
            <Picker library={library} inList={inList} onAdd={add} listClass="min-h-[40dvh]" />
          </div>
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete this list?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('The list “{title}” is permanently deleted with its comments; the entries in it are not. This cannot be undone.', { title: initial.title })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** "Şu sıraya taşı": sıra numarası yazılıp Enter'a basılır. */
function MoveTo({ count, at, onMove, onCancel }: { count: number; at: number; onMove: (to: number) => void; onCancel: () => void }) {
  const [value, setValue] = useState(String(at + 1));
  const go = () => {
    const n = Math.round(Number(value));
    if (Number.isFinite(n) && n >= 1) onMove(Math.min(count, n) - 1);
  };
  return (
    <form className="flex items-center gap-2 border-t px-3 py-2.5" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <label className="flex flex-1 items-center gap-2 text-sm">
        {pt('Pos.')}
        <input autoFocus type="number" inputMode="numeric" min={1} max={count} value={value} onChange={(e) => setValue(e.target.value)} className={cn(field, 'w-20')} />
        <span className="tnum text-xs text-muted-foreground">/ {count}</span>
      </label>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{pt('Cancel')}</Button>
      <Button type="submit" size="sm">{pt('Move')}</Button>
    </form>
  );
}

/** Kayıt arama: kategori süzgeci ve metin araması; listede olanlar gösterilmez. Kütüphanede yoksa yeni kayıt bağlantısı. */
function Picker({ library, inList, onAdd, listClass }: { library: PickItem[]; inList: Set<number>; onAdd: (id: number) => void; listClass?: string }) {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('');
  const cats = useMemo(() => {
    const seen = new Map<string, string>();
    for (const i of library) if (i.category && !seen.has(i.category)) seen.set(i.category, i.tone);
    return [...seen].map(([title, tone]) => ({ title, tone }));
  }, [library]);
  const results = useMemo(() => {
    const q = norm(query.trim());
    return library.filter((i) => !inList.has(i.id) && (!cat || i.category === cat) && (!q || norm(`${i.title} ${i.creator ?? ''} ${i.year ?? ''}`).includes(q))).slice(0, 60);
  }, [library, inList, query, cat]);

  return (
    <div className="grid min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-2.5">
      <label className="relative">
        <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pt('Search your entries')} aria-label={pt('Search entries')} className={cn(field, 'h-10 ps-9')} />
      </label>
      {cats.length > 1 ? (
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]" role="group" aria-label={pt('Section ##entries')}>
          {[{ title: '', tone: '' }, ...cats].map((c) => (
            <button key={c.title || 'hepsi'} type="button" aria-pressed={cat === c.title} onClick={() => setCat(c.title)}
              className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium', cat === c.title ? 'border-ring bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {c.tone && <span className="size-1.5 rounded-full" style={{ background: `var(--${c.tone})` }} />}{c.title || pt('All')}
            </button>
          ))}
        </div>
      ) : <span />}
      {library.length === 0 ? (
        <p className="text-sm text-muted-foreground"><Rich text={pt('No entries yet. First add films, books or music under <0>Entries</0>.')} tags={[<a href={adm('/entries')} />]} /></p>
      ) : (
        <div className={cn('min-h-0 overflow-y-auto overscroll-contain', listClass)}>
          {results.length === 0 ? (
            <p className="px-1 py-2 text-sm text-muted-foreground">{query.trim() || cat ? pt('No entries match this search.') : pt('Every entry is in the list.')}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-0.5">
              {results.map((it) => (
                <li key={it.id}>
                  <button type="button" onClick={() => onAdd(it.id)} className="group flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start hover:bg-accent">
                    <span className={cn('w-8 shrink-0 overflow-hidden rounded bg-muted', it.square ? 'aspect-square' : 'aspect-[2/3]')}>{it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{it.title}</span>
                      <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground"><span className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--${it.tone})` }} />{meta(it)}</span>
                    </span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full border text-muted-foreground group-hover:border-ring group-hover:text-foreground"><Plus className="size-4" /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim() && (
            <a href={adm(`/entries/new?q=${encodeURIComponent(query.trim())}`)} target="_blank" rel="noopener" className="mt-1 flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground no-underline hover:bg-accent hover:text-foreground">
              <Plus className="size-4" />{pt('Add “{query}” as a new entry', { query: query.trim() })} <ExternalLink className="ms-auto size-3.5" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
