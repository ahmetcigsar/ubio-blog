import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, GripVertical, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import { Toaster } from '@/components/admin/ui/sonner';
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
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { DEFAULT_LOCALE } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { slugify } from '@/lib/format';
import { SeoFields } from '@/components/admin/SeoFields';
import type { ItemSeo } from '@/lib/item-seo';

/** Listeye eklenebilecek kayıt; `category`, `tone` ve `square` kaydın kategorisinden gelir. */
export interface PickItem { id: number; category: string; tone: string; square: boolean; title: string; creator: string | null; year: number | null; image: string | null }
export interface ListSnapshot {
  id: number | null;
  title: string;
  intro: string;
  /** Diğer dillerin başlık ve girişi: { en: { title, intro } } */
  i18n: Record<string, { title?: string; intro?: string }>;
  slug: string;
  ranked: boolean;
  published: boolean;
  items: number[];
  /** Sayfaya özel arama başlığı, açıklama ve noindex. */
  seo: ItemSeo;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Liste düzenleyicisi: solda listenin kendisi (sürükleyerek ya da oklarla sıralanır), sağda eklenecek kayıtların araması. */
/** Arama sonucu önizlemesi için: liste başlığı şablonu, ayraç, dile göre site adı ve listeler adresi. */
export interface ListSeoPreview { host: string; template: string; separator: string; siteNames: Record<string, string>; base: Record<string, string> }

export default function ListEditor({ initial, library, languages, seoPreview }: { initial: ListSnapshot; library: PickItem[]; languages: AdminLanguage[]; seoPreview?: ListSeoPreview }) {
  const isNew = initial.id === null;
  const others = languages.filter((l) => l.code !== DEFAULT_LOCALE);
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const current = others.find((l) => l.code === lang) ?? others[0];
  const [form, setForm] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const savedKey = useRef(JSON.stringify(initial));
  // Sitedeki adres ve yayın durumu: yerinde kayıttan sonra sunucunun döndürdüğüyle güncellenir.
  const [live, setLive] = useState({ slug: initial.slug, published: initial.published });
  // Kayıt sürerken ikinci bir ⌘S aynı listeyi bir kez daha oluşturmasın.
  const inflight = useRef(false);
  const byId = useMemo(() => new Map(library.map((i) => [i.id, i])), [library]);
  const set = (patch: Partial<ListSnapshot>) => setForm((f) => ({ ...f, ...patch }));
  const setI18n = (code: string, patch: { title?: string; intro?: string }) => setForm((f) => ({ ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } }));
  const dirty = JSON.stringify(form) !== savedKey.current;

  const inList = useMemo(() => new Set(form.items), [form.items]);
  const results = useMemo(() => {
    const q = norm(query.trim());
    return library.filter((i) => !inList.has(i.id) && (!q || norm(`${i.title} ${i.creator ?? ''} ${i.year ?? ''}`).includes(q))).slice(0, 40);
  }, [library, inList, query]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= form.items.length || from === to) return;
    const next = [...form.items];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    set({ items: next });
  };

  const save = useCallback(async () => {
    if (inflight.current) return;
    if (!form.title.trim()) {
      setError('Listeye bir ad verin.');
      return;
    }
    inflight.current = true;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/yonetim/liste${form.id ? `?id=${form.id}` : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, slug: slugTouched ? form.slug : '' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      if (!form.id) {
        // Yeni liste: kalıcı adresine geçilir (sayfa yeniden yüklenir, uyarı gösterilmesin).
        // Kilit bilerek açılmaz: sayfa değişene kadar ikinci bir kayıt başlamasın.
        savedKey.current = JSON.stringify(form);
        location.href = `/yonetim/listeler/${json.id}`;
        return;
      }
      savedKey.current = JSON.stringify(form);
      setForm((f) => ({ ...f }));
      if (typeof json.slug === 'string') setLive({ slug: json.slug, published: json.published === true });
      toast.success(form.published ? 'Liste kaydedildi ve yayında' : 'Taslak kaydedildi');
    } catch (e) {
      const msg = (e as Error).message || 'Liste kaydedilemedi.';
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
    const res = await fetch(`/api/yonetim/liste?id=${form.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error('Liste silinemedi.');
    savedKey.current = JSON.stringify(form);
    location.href = '/yonetim/listeler';
  };

  const slugShown = slugTouched ? form.slug : slugify(form.title);

  return (
    <div className="grid gap-5 pb-20 lg:grid-cols-[minmax(0,1fr)_22rem] lg:pb-0" style={{ ['--c' as string]: 'var(--watch)' }}>
      <div className="grid content-start gap-5">
        <section className="grid gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-6">
          <div className="grid gap-4">
            <label className="grid gap-1.5"><span className={label}>Liste adı</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} autoFocus={isNew} placeholder="En sevdiğim 10 film" className={cn(field, 'h-10 text-base font-medium')} /></label>
            <label className="grid gap-1.5"><span className={label}>Kısa açıklama</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={600} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} /></label>
          </div>
          {current && (
            <div className="grid gap-4 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Diğer diller</span>
                {others.length > 1 ? (
                  <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(form.i18n[code]?.title?.trim())} />
                ) : (
                  <span className="text-sm text-muted-foreground">{current.name}</span>
                )}
              </div>
              <div key={current.code} className="grid gap-4 sm:grid-cols-2" lang={current.code} dir={current.dir}>
                <label className="grid gap-1.5"><span className={label}>Liste adı ({current.name})</span><input value={form.i18n[current.code]?.title ?? ''} onChange={(e) => setI18n(current.code, { title: e.target.value })} maxLength={120} placeholder="Boşsa bu dilde liste yedek dildeki adıyla görünür" className={cn(field, 'h-10 text-base')} /></label>
                <label className="grid gap-1.5"><span className={label}>Kısa açıklama ({current.name})</span><textarea value={form.i18n[current.code]?.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={600} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} /></label>
              </div>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
            <label className="grid gap-1.5">
              <span className={label}>Adres</span>
              <div className="flex h-9 items-center overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25">
                <span className="shrink-0 border-r bg-muted px-2.5 text-xs leading-9 text-muted-foreground">/listeler/</span>
                <input value={slugShown} onChange={(e) => { setSlugTouched(e.target.value !== ''); set({ slug: e.target.value }); }} placeholder="addan-uretilir" className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none" />
              </div>
            </label>
            <label className="flex h-9 items-center gap-2.5 text-sm">Sıra numarası göster<Switch checked={form.ranked} onCheckedChange={(v) => set({ ranked: v })} /></label>
            <label className="flex h-9 items-center gap-2.5 text-sm">Yayında<Switch checked={form.published} onCheckedChange={(v) => set({ published: v })} /></label>
          </div>
        </section>

        <section className="rounded-2xl border bg-card p-4 shadow-tile sm:p-6" aria-labelledby="liste-icerik">
          <h2 id="liste-icerik" className="mb-3 flex items-baseline gap-2 text-sm font-semibold">Listedekiler<span className="tnum text-xs font-normal text-muted-foreground">{form.items.length}</span></h2>
          {form.items.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Liste boş. Yandaki aramadan kayıt ekleyin; eklediklerinizi sürükleyerek ya da oklarla sıralayabilirsiniz.</p>
          ) : (
            <ol className="grid gap-1">
              {form.items.map((id, i) => {
                const it = byId.get(id);
                if (!it) return null;
                return (
                  <li
                    key={id}
                    draggable
                    onDragStart={(e) => { setDragging(i); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragOver={(e) => { e.preventDefault(); if (dragging !== null && dragging !== i) { move(dragging, i); setDragging(i); } }}
                    onDragEnd={() => setDragging(null)}
                    className={cn('flex items-center gap-3 rounded-lg border bg-background px-2 py-1.5', dragging === i && 'opacity-50')}
                  >
                    <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />
                    {form.ranked && <span className="tnum w-6 shrink-0 text-center text-sm font-semibold text-muted-foreground">{i + 1}</span>}
                    <span className={cn('w-8 shrink-0 overflow-hidden rounded bg-muted', it.square ? 'aspect-square' : 'aspect-[2/3]')}>{it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{it.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[it.category, it.creator, it.year].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="flex shrink-0 items-center">
                      <Button variant="ghost" size="icon-sm" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`${it.title}: yukarı taşı`}><ArrowUp /></Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => move(i, i + 1)} disabled={i === form.items.length - 1} aria-label={`${it.title}: aşağı taşı`}><ArrowDown /></Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => set({ items: form.items.filter((x) => x !== id) })} aria-label={`${it.title}: listeden çıkar`}><X /></Button>
                    </span>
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
          titleOf={(code) => (code === DEFAULT_LOCALE ? form.title : form.i18n[code]?.title?.trim() || form.title)}
          descriptionOf={(code) => (code === DEFAULT_LOCALE ? form.intro : form.i18n[code]?.intro?.trim() || form.intro).trim().slice(0, 160)}
          content={{ kind: 'list', text: (code) => (code === DEFAULT_LOCALE ? form.intro : form.i18n[code]?.intro?.trim() || form.intro), image: form.items.some((id) => Boolean(byId.get(id)?.image)), items: form.items.length }}
          preview={seoPreview && { ...seoPreview, url: (code) => `${seoPreview.base[code] ?? ''}/${slugShown}` }}
        />

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-1 flex items-center gap-2 rounded-xl border bg-background/90 p-2 backdrop-blur-md lg:bottom-3">
          <Button onClick={save} disabled={saving || (!dirty && !isNew)} title="⌘S">{saving && <Loader2 className="animate-spin" />}{isNew ? 'Oluştur' : 'Kaydet'}</Button>
          <Button variant="ghost" asChild><a href="/yonetim/listeler">Vazgeç</a></Button>
          <span className="ml-auto flex items-center gap-1">
            {!isNew && <Button variant="ghost" size="sm" asChild><a href={`/listeler/${live.slug}`} target="_blank" rel="noopener"><ExternalLink /><span className="hidden sm:inline">{live.published ? 'Sitede gör' : 'Önizle'}</span></a></Button>}
            {!isNew && <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 /><span className="hidden sm:inline">Sil</span></Button>}
          </span>
        </div>
      </div>

      <aside className="grid content-start gap-3 rounded-2xl border bg-card p-4 shadow-tile lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-hidden" aria-label="Kayıt ekle">
        <h2 className="text-sm font-semibold">Kayıt ekle</h2>
        <label className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Kayıtlarınızda arayın" aria-label="Kayıtlarda ara" className={cn(field, 'pl-9')} />
        </label>
        {library.length === 0 ? (
          <p className="text-sm text-muted-foreground">Henüz kayıt yok. Önce <a href="/yonetim/medya">Kayıtlar</a> bölümünden film, kitap ya da müzik ekleyin.</p>
        ) : results.length === 0 ? (
          <p className="text-sm text-muted-foreground">{query.trim() ? 'Bu aramaya uyan kayıt yok.' : 'Bütün kayıtlar listede.'}</p>
        ) : (
          <ul className="grid gap-0.5 overflow-y-auto lg:max-h-[calc(100dvh-12rem)]">
            {results.map((it) => (
              <li key={it.id}>
                <button type="button" onClick={() => set({ items: [...form.items, it.id] })} className="group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-accent">
                  <span className={cn('w-8 shrink-0 overflow-hidden rounded bg-muted', it.square ? 'aspect-square' : 'aspect-[2/3]')}>{it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{it.title}</span>
                    <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground"><span className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--${it.tone})` }} />{[it.category, it.creator, it.year].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Plus className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Liste silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>“{initial.title}” listesi kalıcı olarak silinir; içindeki kayıtlar silinmez. Bu işlem geri alınamaz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>Kalıcı olarak sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster position="bottom-center" />
    </div>
  );
}
