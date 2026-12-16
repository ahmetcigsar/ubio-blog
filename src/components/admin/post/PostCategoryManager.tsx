import { pt } from '@/lib/pt';
import { useSiteHost } from '../useSiteHost';
import { api } from '@/components/admin/api';
import { useMemo, useRef, useState } from 'react';
import { ExternalLink, GripVertical, Loader2, Plus, Trash2 } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { PostCategoryRow } from '@/lib/server/post-categories';
import { defaultLocale, fallbacks } from '@/lib/locale';
import { slugify as toSlug } from '@/lib/format';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { cn } from '@/lib/utils';

type Fields = { title: string; slug: string; intro: string };
interface Form extends Fields {
  id: number | null;
  /** Diğer dillerin alanları: { en: { title, slug, intro } } */
  i18n: Record<string, Partial<Fields>>;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';

const blank: Form = { id: null, title: '', slug: '', intro: '', i18n: {} };
const toForm = (c: PostCategoryRow): Form => ({ id: c.id, title: c.title, slug: c.slug, intro: c.intro ?? '', i18n: structuredClone(c.i18n ?? {}) });
/** Adres önizlemesi: sunucudaki kuralla aynı (en çok 60 karakter). */
const slugify = (s: string) => toSlug(s, 60);
/** Kayıtlı kategorinin bir dildeki adresi (sunucudaki postCategorySlug gibi yedek dillere düşer). */
const rowSlug = (c: Pick<PostCategoryRow, 'slug' | 'i18n'>, code: string) =>
  fallbacks(code).map((l) => (l === defaultLocale() ? c.slug : c.i18n?.[l]?.slug)).find((s) => s?.trim()) ?? c.slug;

/** Yazı kategorileri: sırasıyla liste; bir kategoriye tıklayınca düzenleme penceresi açılır.
 *  `bases`: dil başına kategori sayfalarının ön eki (/yazilar/kategori · /en/posts/category). */
export default function PostCategoryManager({ initial, languages, bases }: { initial: PostCategoryRow[]; languages: AdminLanguage[]; bases: Record<string, string> }) {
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
  // Önizleme sunucudaki kuralı (bkz. savePostCategory) izler.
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
  const shown = languages.filter((l) => l.enabled || l.code === defaultLocale());

  const open = (f: Form) => {
    setForm(f);
    setError('');
    setConfirming(false);
  };

  const call = async (input: string, init: RequestInit) => {
    const json = await api(input, init, pt('The action could not be completed.'));
    setRows(json.categories as PostCategoryRow[]);
  };

  const save = async () => {
    if (!form || saving) return;
    if (!form.title.trim()) return setError(pt('Give the category a name.'));
    setSaving(true);
    setError('');
    try {
      await call(`/api/admin/post-category${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      toast.success(form.id ? pt('Saved: {title}', { title: form.title }) : pt('Category created: {title}', { title: form.title }));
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
      await call(`/api/admin/post-category?id=${form.id}`, { method: 'DELETE' });
      toast.success(pt('Deleted: {title}', { title: form.title }));
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
    }
    setSaving(false);
  };

  // Sürükleyerek sıralama (dokunmatikte de). Kaydedilemezse eski sıraya döner.
  const orderBefore = useRef<PostCategoryRow[]>([]);
  const sort = useDragSort(rows, (r) => r.id, (fn) => setRows((cur) => {
    if (!orderBefore.current.length) orderBefore.current = cur;
    return fn(cur);
  }), async (ids) => {
    const before = orderBefore.current;
    orderBefore.current = [];
    try {
      await call('/api/admin/post-category', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: ids }) });
    } catch (e) {
      if (before.length) setRows(before);
      toast.error((e as Error).message);
    }
  });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{pt('Every post can have one category; tags are for the smaller topics. Each category has its own page and RSS feed.')}</p>
        <Button onClick={() => open(blank)}><Plus />{pt('New category')}</Button>
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">{pt('No categories yet')}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{pt('Group your posts by subject: Technology, Travel, Notes…')}</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {rows.map((c, i) => (
            <li key={c.id} ref={sort.rowRef(c.id)} className={cn('flex items-center gap-1.5 border-b bg-card py-1.5 pe-1.5 ps-1 last:border-b-0 sm:gap-3 sm:pe-3', sort.dragId === c.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
              <button type="button" {...sort.handle(c.id, i)} className={cn(HANDLE_CLASS, sort.dragId === c.id ? 'cursor-grabbing' : 'cursor-grab')} aria-label={pt('{title}: drag to move, or use the arrow keys', { title: c.title })}>
                <GripVertical className="size-4" />
              </button>
              <button type="button" onClick={() => open(toForm(c))} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-accent">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.title}</span>
                  <span className="adres block truncate text-[0.8125rem] text-muted-foreground">{shown.map((l) => `${bases[l.code] ?? ''}/${rowSlug(c, l.code)}`).join(' · ')}</span>
                </span>
                <span className="tnum w-20 shrink-0 text-end text-[0.8125rem] text-muted-foreground">{pt('{n} {n|post|posts}', { n: c.count })}</span>
              </button>
              <Button variant="ghost" size="icon" className="size-10 sm:size-8" asChild><a href={c.path} target="_blank" rel="noopener" aria-label={pt('{title}: view on the site', { title: c.title })}><ExternalLink /></a></Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && !saving && setForm(null)}>
        {form && (
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{form.id ? form.title || pt('Category') : pt('New category')}</DialogTitle>
              <DialogDescription>{pt('The title and address can be changed at any time; when the address changes, the old one redirects to it.')}</DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5"><span className={label}>{pt('Title')}</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus={!form.id} className={field} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Address')}</span>
                  <input value={form.slug} onChange={(e) => set({ slug: e.target.value })} maxLength={60} placeholder={slugify(form.title) || pt('title')} className={cn(field, 'adres')} />
                  <span className="adres truncate text-xs text-muted-foreground">{host}{bases[defaultLocale()] ?? ''}/{slugIn(defaultLocale()) || '…'}</span>
                </label>
                <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description')}</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                {moved && <p className="rounded-lg border px-3 py-2 text-xs text-muted-foreground sm:col-span-2">{pt('The address is changing: the old address will redirect permanently to the new one.')}</p>}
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
                      <span className="truncate text-xs text-muted-foreground" dir="ltr">{host}{bases[current.code] ?? ''}/{slugIn(current.code) || '…'}</span>
                    </label>
                    <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description ({name})', { name: current.name })}</span><textarea value={tr.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                  </div>
                </div>
              )}

              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

              <DialogFooter className="items-center gap-2 sm:justify-between">
                <span className="flex flex-wrap items-center gap-2">
                  {form.id && !confirming && (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={saving} onClick={() => setConfirming(true)}><Trash2 />{pt('Delete')}</Button>
                  )}
                  {confirming && (
                    <>
                      <span className="text-sm">{(editing?.count ?? 0) > 0 ? pt('Delete the category? Its {n} {n|post|posts} will be kept without a category.', { n: editing!.count }) : pt('Delete the category?')}</span>
                      <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={remove}>{pt('Yes, delete')}</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setConfirming(false)}>{pt('Cancel')}</Button>
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <Button type="button" variant="ghost" disabled={saving} onClick={() => setForm(null)}>{pt('Cancel')}</Button>
                  <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{form.id ? pt('Save') : pt('Create category')}</Button>
                </span>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
