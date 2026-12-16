import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { useSiteHost } from '../useSiteHost';
import { api } from '@/components/admin/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, EyeOff, GripVertical, Loader2, Plus, Star, Trash2 } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { CategoryRow } from '@/lib/server/categories';
import { defaultLocale, fallbacks } from '@/lib/locale';
import { slugify as toSlug } from '@/lib/format';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { Switch } from '@/components/admin/ui/switch';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { cn } from '@/lib/utils';
import { CATEGORY_SOURCE_LABEL, TONE_LABEL, type CategorySource, type Tone } from '../media/kinds';

type Fields = { title: string; slug: string; intro: string; creatorLabel: string };
interface Form extends Fields {
  id: number | null;
  /** Diğer dillerin alanları: { en: { title, slug, intro, creatorLabel } } */
  i18n: Record<string, Partial<Fields>>;
  hidden: boolean;
  review: boolean;
  source: CategorySource | '';
  tone: Tone | '';
  square: boolean;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const TONES = Object.keys(TONE_LABEL) as Tone[];

const blank: Form = { id: null, title: '', slug: '', intro: '', creatorLabel: '', i18n: {}, hidden: false, review: true, source: '', tone: '', square: false };
const toForm = (c: CategoryRow): Form => ({
  id: c.id, title: c.title, slug: c.slug, intro: c.intro ?? '', creatorLabel: c.creatorLabel ?? '', i18n: structuredClone(c.i18n ?? {}), hidden: c.hidden, review: c.review,
  source: c.source ?? '', tone: c.tone, square: c.square,
});
/** Adres önizlemesi: sunucudaki kuralla aynı (en çok 60 karakter). */
const slugify = (s: string) => toSlug(s, 60);
/** Bir dilin adres ön eki: Türkçe için boş, diğerleri /en/, /de/… */
const prefixOf = (code: string) => (code === defaultLocale() ? '/' : `/${code}/`);
/** Kayıtlı kategorinin bir dildeki adresi (sunucudaki categorySlug gibi yedek dillere düşer). */
const rowSlug = (c: Pick<CategoryRow, 'slug' | 'i18n'>, code: string) =>
  fallbacks(code).map((l) => (l === defaultLocale() ? c.slug : c.i18n?.[l]?.slug)).find((s) => s?.trim()) ?? c.slug;

/** Kategoriler: menü sırasıyla liste; bir kategoriye tıklayınca düzenleme penceresi açılır. */
/** reviewModule: Panel → Modüller'de review modülü etkin mi; değilse review ayarları gizlenir (kayıtlı değerleri korunur). */
export default function CategoryManager({ initial, languages, reviewModule }: { initial: CategoryRow[]; languages: AdminLanguage[]; reviewModule: boolean }) {
  const host = useSiteHost();
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [rows, setRows] = useState(initial);
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const editing = useMemo(() => rows.find((r) => r.id === form?.id) ?? null, [rows, form?.id]);
  const setI18n = (code: string, patch: Partial<Fields>) => setForm((f) => (f ? { ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } } : f));
  // Adres boş bırakılırsa başlıktan üretilir; diğer dillerde o dilin başlığından, o da yoksa yedek dilin adresinden.
  // Önizleme sunucudaki kuralı (bkz. saveCategory) izler.
  const ownSlug = (code: string): string => {
    if (!form) return '';
    if (code === defaultLocale()) return slugify(form.slug) || editing?.slug || slugify(form.title);
    const e = form.i18n[code] ?? {};
    const filled = Object.values(e).some((v) => v?.trim());
    return filled ? slugify(e.slug ?? '') || editing?.i18n?.[code]?.slug || slugify(e.title ?? '') : '';
  };
  const slugIn = (code: string) => fallbacks(code).map(ownSlug).find(Boolean) ?? '';
  const moved = Boolean(form && editing && languages.some((l) => rowSlug(editing, l.code) !== slugIn(l.code)));
  const current = others.find((l) => l.code === lang) ?? others[0];
  const tr = form?.i18n[current?.code ?? ''] ?? {};

  const open = (f: Form) => {
    setForm(f);
    setError('');
    setConfirming(false);
  };
  // ?edit=<kimlik>: menü düzenleyicisinden gelinince kategori açık başlar.
  useEffect(() => {
    const row = initial.find((c) => String(c.id) === new URLSearchParams(location.search).get('edit'));
    if (row) open(toForm(row));
  }, []);

  const call = async (input: string, init: RequestInit) => {
    const json = await api(input, init, pt('The action could not be completed.'));
    setRows(json.categories as CategoryRow[]);
  };

  const save = async () => {
    if (!form || saving) return;
    if (!form.title.trim()) return setError(pt('Give the collection a name.'));
    setSaving(true);
    setError('');
    try {
      await call(`/api/admin/category${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      toast.success(form.id ? pt('Saved: {title}', { title: form.title }) : pt('Collection created: {title}', { title: form.title }));
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setSaving(false);
  };

  const remove = async () => {
    if (!form?.id || saving) return;
    setSaving(true);
    try {
      await call(`/api/admin/category?id=${form.id}`, { method: 'DELETE' });
      toast.success(pt('Deleted: {title}', { title: form.title }));
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
    }
    setSaving(false);
  };

  // Sürükleyerek sıralama (dokunmatikte de): menüdeki ve ana sayfadaki sıra. Kaydedilemezse eski sıraya döner.
  const orderBefore = useRef<CategoryRow[]>([]);
  const sort = useDragSort(rows, (r) => r.id, (fn) => setRows((cur) => {
    if (!orderBefore.current.length) orderBefore.current = cur;
    return fn(cur);
  }), async (ids) => {
    const before = orderBefore.current;
    orderBefore.current = [];
    try {
      await call('/api/admin/category', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: ids }) });
    } catch (e) {
      if (before.length) setRows(before);
      toast.error((e as Error).message);
    }
  });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button onClick={() => open(blank)}><Plus />{pt('New collection')}</Button>
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">{pt('No collections yet')}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{pt('Before you can add entries, create a collection: Watched, Games, Bookmarks…')}</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {rows.map((c, i) => (
            <li key={c.id} ref={sort.rowRef(c.id)} className={cn('flex items-center gap-1.5 border-b bg-card py-1.5 pe-1.5 ps-1 last:border-b-0 sm:gap-3 sm:pe-3', sort.dragId === c.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
              <button type="button" {...sort.handle(c.id, i)} className={cn(HANDLE_CLASS, sort.dragId === c.id ? 'cursor-grabbing' : 'cursor-grab')} aria-label={pt('{title}: drag to move, or use the arrow keys', { title: c.title })}>
                <GripVertical className="size-4" />
              </button>
              <button type="button" onClick={() => open(toForm(c))} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-accent">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${c.tone})` }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.title}</span>
                  <span className="adres block truncate text-[0.8125rem] text-muted-foreground">{languages.filter((l) => l.enabled || l.code === defaultLocale()).map((l) => `${prefixOf(l.code)}${rowSlug(c, l.code)}`).join(' · ')}</span>
                </span>
                <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  {reviewModule && c.review && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"><Star className="size-3" />{pt('Review ##module')}</span>}
                  {c.source && <span className="rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground">{CATEGORY_SOURCE_LABEL[c.source].split(' (')[0]}</span>}
                  {c.hidden && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground"><EyeOff className="size-3" />{pt('Hidden from the menu')}</span>}
                </span>
                <span className="tnum w-16 shrink-0 text-end text-[0.8125rem] text-muted-foreground">{pt('{count} {count|entry|entries}', { count: c.count })}</span>
              </button>
              <Button variant="ghost" size="icon" className="size-10 sm:size-8" asChild><a href={`/${c.slug}`} target="_blank" rel="noopener" aria-label={pt('{title}: view on the site', { title: c.title })}><ExternalLink /></a></Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && !saving && setForm(null)}>
        {form && (
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{form.id ? form.title || pt('Collection') : pt('New collection')}</DialogTitle>
              <DialogDescription>{pt('The title and address can be changed at any time; when the address changes, the old one redirects to it.')}</DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5"><span className={label}>{pt('Title')}</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus={!form.id} className={field} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Address')}</span>
                  <input value={form.slug} onChange={(e) => set({ slug: e.target.value })} maxLength={60} placeholder={slugify(form.title) || pt('title')} className={cn(field, 'adres')} />
                  <span className="adres truncate text-xs text-muted-foreground">{host}/{slugIn(defaultLocale()) || '…'}</span>
                </label>
                <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description')}</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                {moved && <p className="rounded-lg border px-3 py-2 text-xs text-muted-foreground sm:col-span-2">{pt('The address is changing: the old address and the entry pages under it will redirect permanently to the new one.')}</p>}
              </div>

              {current && (
                <div className="grid gap-4 rounded-xl border px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><span className="block text-sm font-medium">{pt('Other languages')}</span><span className="block text-xs text-muted-foreground">{pt('A field left empty shows the English text or, if there is none, the text in the site’s default language.')}</span></span>
                    {others.length > 1 ? (
                      <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Object.values(form.i18n[code] ?? {}).some((v) => v?.trim())} />
                    ) : (
                      <span className="text-sm text-muted-foreground">{current.name}</span>
                    )}
                  </div>
                  <div key={current.code} className="grid gap-4 sm:grid-cols-2" lang={current.code} dir={current.dir}>
                    <label className="grid gap-1.5"><span className={label}>{pt('Title ({name})', { name: current.name })}</span><input value={tr.title ?? ''} onChange={(e) => setI18n(current.code, { title: e.target.value })} maxLength={80} placeholder={pt('If empty, the title in the fallback language is used')} className={field} /></label>
                    <label className="grid gap-1.5">
                      <span className={label}>{pt('Address ({name})', { name: current.name })}</span>
                      <input value={tr.slug ?? ''} onChange={(e) => setI18n(current.code, { slug: e.target.value })} maxLength={60} placeholder={slugify(tr.title ?? '') || slugIn(current.code) || 'title'} className={field} />
                      <span className="truncate text-xs text-muted-foreground" dir="ltr">{host}{prefixOf(current.code)}{slugIn(current.code) || '…'}</span>
                    </label>
                    <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description ({name})', { name: current.name })}</span><textarea value={tr.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                    {reviewModule && form.review && (
                      <label className="grid gap-1.5"><span className={label}>{pt('Name of the “who” field ({name})', { name: current.name })}</span><input value={tr.creatorLabel ?? ''} onChange={(e) => setI18n(current.code, { creatorLabel: e.target.value })} maxLength={40} placeholder="Director, Author, Artist…" className={field} /></label>
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3">
                <span><span className="block text-sm font-medium">{pt('Show in the menu')}</span><span className="block text-xs text-muted-foreground">{pt('When off, the address still works, but it is left out of the menu and the sitemap.')}</span></span>
                <Switch checked={!form.hidden} onCheckedChange={(v) => set({ hidden: !v })} />
              </label>

              {!reviewModule && (
                <p className="rounded-xl border px-4 py-3 text-xs text-muted-foreground">
                  <Rich text={pt('The Review module is off, so the rating, status and “who” settings are hidden. This collection’s review settings are kept; you can switch the module back on under <0>Modules</0>.')} tags={[<a href={adm('/modules/review')} className="font-medium text-foreground underline underline-offset-2" />]} />
                </p>
              )}
              {reviewModule && <div className="grid gap-4 rounded-xl border px-4 py-3">
                <label className="flex items-center justify-between gap-4">
                  <span><span className="block text-sm font-medium">{pt('Review module')}</span><span className="block text-xs text-muted-foreground">{pt('Adds a rating, a status (finished, current, on my list), a repeat count, favourites and the year to entries, and includes them in the statistics.')}</span></span>
                  <Switch checked={form.review} onCheckedChange={(v) => set({ review: v })} />
                </label>
                {form.review && (
                  <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                    <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Name of the “who” field')}</span><input value={form.creatorLabel} onChange={(e) => set({ creatorLabel: e.target.value })} maxLength={40} placeholder={pt('Director, Author, Artist…')} className={field} /></label>
                    <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">{pt('If left empty, entries do not show this field. Its name in other languages is set in the language fields above.')}</p>
                    <label className="grid gap-1.5 sm:col-span-2">
                      <span className={label}>{pt('Automatic fill-in')}</span>
                      <select value={form.source} onChange={(e) => set({ source: e.target.value as Form['source'] })} className={cn(field, 'pe-8')}>
                        <option value="">{pt('None: entries are added by hand')}</option>
                        {(Object.keys(CATEGORY_SOURCE_LABEL) as CategorySource[]).map((s) => <option key={s} value={s}>{CATEGORY_SOURCE_LABEL[s]}</option>)}
                      </select>
                      <span className="text-xs text-muted-foreground">{pt('With a source selected, you can search while adding an entry; the title, cover and year are filled in for you.')}</span>
                    </label>
                  </div>
                )}
              </div>}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <span className={label}>{pt('Colour')}</span>
                  <div className="flex gap-2" role="radiogroup" aria-label={pt('Colour')}>
                    {TONES.map((t) => (
                      <button key={t} type="button" role="radio" aria-checked={form.tone === t} aria-label={TONE_LABEL[t]} title={TONE_LABEL[t]} onClick={() => set({ tone: t })}
                        className={cn('grid size-9 place-items-center rounded-full border-2', form.tone === t ? 'border-foreground' : 'border-transparent')}>
                        <span className="size-6 rounded-full" style={{ background: `var(--${t})` }} />
                      </button>
                    ))}
                  </div>
                  {!form.tone && <span className="text-xs text-muted-foreground">{pt('If none is chosen, the next colour is used.')}</span>}
                </div>
                <div className="grid content-start gap-1.5">
                  <span className={label}>{pt('Cover shape')}</span>
                  <div><Segmented label={pt('Cover shape')} value={form.square ? 'kare' : 'dikey'} onChange={(v) => set({ square: v === 'kare' })} options={[{ value: 'dikey', label: pt('Portrait (poster, book)') }, { value: 'kare', label: pt('Square (album)') }]} /></div>
                </div>
              </div>

              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

              <DialogFooter className="items-center gap-2 sm:justify-between">
                <span className="flex items-center gap-2">
                  {form.id && !confirming && (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={saving || (editing?.count ?? 0) > 0} onClick={() => setConfirming(true)}><Trash2 />{pt('Delete')}</Button>
                  )}
                  {form.id && !confirming && (editing?.count ?? 0) > 0 && <span className="text-xs text-muted-foreground">{pt('Before deleting, move or delete {count} {count|entry|entries}.', { count: editing!.count })}</span>}
                  {confirming && (
                    <>
                      <span className="text-sm">{pt('Delete the collection?')}</span>
                      <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={remove}>{pt('Yes, delete')}</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setConfirming(false)}>{pt('Cancel')}</Button>
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <Button type="button" variant="ghost" disabled={saving} onClick={() => setForm(null)}>{pt('Cancel')}</Button>
                  <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{form.id ? pt('Save') : pt('Create collection')}</Button>
                </span>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
