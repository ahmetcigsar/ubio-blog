import { panelTag, pt } from '@/lib/pt';
import { useSiteHost } from '../useSiteHost';
import { api } from '@/components/admin/api';
import { useRef, useState } from 'react';
import { ExternalLink, GripVertical, Loader2, Plus, Trash2 } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { ReviewCollectionRow } from '@/lib/server/reviews';
import type { ReviewCollectionRule } from '@/db/schema';
import { defaultLocale, fallbacks } from '@/lib/locale';
import { slugify as toSlug } from '@/lib/format';
import { ratingLabel, type ReviewScale } from '@/lib/reviews';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { cn } from '@/lib/utils';

type Fields = { title: string; slug: string; intro: string };
interface Form extends Fields {
  id: number | null;
  rule: ReviewCollectionRule;
  i18n: Record<string, Partial<Fields>>;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const blank = (): Form => ({ id: null, title: '', slug: '', intro: '', rule: { category: null, min: null, year: null, sort: 'rating', limit: 10 }, i18n: {} });
const toForm = (c: ReviewCollectionRow): Form => ({ id: c.id, title: c.title, slug: c.slug, intro: c.intro ?? '', rule: { ...c.rule }, i18n: structuredClone(c.i18n ?? {}) });
const slugify = (s: string) => toSlug(s, 60);
const rowSlug = (c: Pick<ReviewCollectionRow, 'slug' | 'i18n'>, code: string) =>
  fallbacks(code).map((l) => (l === defaultLocale() ? c.slug : c.i18n?.[l]?.slug)).find((s) => s?.trim()) ?? c.slug;

/** İnceleme derlemeleri: "2026'nın en iyileri", "9 ve üstü bilim kurgu" gibi, kuralına uyan incelemeleri kendiliğinden
 *  listeleyen sayfalar. Kural: kategori (alt kategorileriyle), en az puan, yayım yılı, sıra ve en çok kaç inceleme.
 *  Derlemeler İncelemeler sayfasında bağlantı olarak görünür; adresleri üst kategorilerle aynı düzeydedir. */
export default function CollectionManager({ initial, categories, languages, bases, scale }: {
  initial: ReviewCollectionRow[];
  /** Kural için kategoriler: üst kategoriler ve altlarında alt kategorileri. */
  categories: { id: number; title: string; parentId: number | null }[];
  languages: AdminLanguage[];
  bases: Record<string, string>;
  scale: ReviewScale;
}) {
  const host = useSiteHost();
  const others = languages.filter((l) => l.code !== defaultLocale());
  const shown = languages.filter((l) => l.enabled || l.code === defaultLocale());
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState<Form | null>(null);
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const setRule = (patch: Partial<ReviewCollectionRule>) => setForm((f) => (f ? { ...f, rule: { ...f.rule, ...patch } } : f));
  const setI18n = (code: string, patch: Partial<Fields>) => setForm((f) => (f ? { ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } } : f));
  const current = others.find((l) => l.code === lang) ?? others[0];
  const tr = form?.i18n[current?.code ?? ''] ?? {};
  const editing = rows.find((r) => r.id === form?.id) ?? null;
  const tops = categories.filter((c) => !c.parentId);
  const year = new Date().getFullYear();
  const ownSlug = (code: string): string => {
    if (!form) return '';
    if (code === defaultLocale()) return slugify(form.slug) || editing?.slug || slugify(form.title);
    const e = form.i18n[code] ?? {};
    return Object.values(e).some((v) => v?.trim()) ? slugify(e.slug ?? '') || editing?.i18n?.[code]?.slug || slugify(e.title ?? '') : '';
  };
  const slugIn = (code: string) => fallbacks(code).map(ownSlug).find(Boolean) ?? '';
  const ruleText = (r: ReviewCollectionRule) => [
    r.category ? categories.find((c) => c.id === r.category)?.title : pt('All categories'),
    r.min ? pt('at least {rating}', { rating: ratingLabel(r.min, scale, panelTag()) }) : null,
    r.year ? String(r.year) : null,
    r.sort === 'rating' ? pt('best first') : pt('newest first'),
    r.limit ? pt('top {n}', { n: r.limit }) : null,
  ].filter(Boolean).join(' · ');

  const open = (f: Form) => {
    setForm(f);
    setError('');
    setConfirming(false);
  };
  const call = async (input: string, init: RequestInit) => {
    const json = await api(input, init, pt('The action could not be completed.'));
    setRows(json.collections as ReviewCollectionRow[]);
  };
  const save = async () => {
    if (!form || saving) return;
    if (!form.title.trim()) return setError(pt('Give the collection a name. ##reviews'));
    setSaving(true);
    setError('');
    try {
      await call(`/api/admin/review-collection${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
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
      await call(`/api/admin/review-collection?id=${form.id}`, { method: 'DELETE' });
      toast.success(pt('Deleted: {title}', { title: form.title }));
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
    }
    setSaving(false);
  };

  const before = useRef<ReviewCollectionRow[]>([]);
  const sort = useDragSort(rows, (r) => r.id, (fn) => setRows((cur) => {
    if (!before.current.length) before.current = cur;
    return fn(cur);
  }), async (ids) => {
    const old = before.current;
    before.current = [];
    try {
      await call('/api/admin/review-collection', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: ids }) });
    } catch (e) {
      if (old.length) setRows(old);
      toast.error((e as Error).message);
    }
  });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{pt('Pages that list reviews by a rule — “Best of {year}”, “Science fiction rated 9 and up” — and keep themselves up to date.', { year })}</p>
        <Button variant="outline" onClick={() => open(blank())}><Plus />{pt('New collection ##reviews')}</Button>
      </div>
      {rows.length > 0 && (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {rows.map((c, i) => (
            <li key={c.id} ref={sort.rowRef(c.id)} className={cn('flex items-center gap-1.5 border-b bg-card py-1.5 pe-1.5 ps-1 last:border-b-0 sm:gap-3 sm:pe-3', sort.dragId === c.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
              <button type="button" {...sort.handle(c.id, i)} className={cn(HANDLE_CLASS, sort.dragId === c.id ? 'cursor-grabbing' : 'cursor-grab')} aria-label={pt('{title}: drag to move, or use the arrow keys', { title: c.title })}>
                <GripVertical className="size-4" />
              </button>
              <button type="button" onClick={() => open(toForm(c))} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-accent">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.title}</span>
                  <span className="block truncate text-[0.8125rem] text-muted-foreground">{ruleText(c.rule)}</span>
                  <span className="adres block truncate text-[0.8125rem] text-muted-foreground">{shown.map((l) => `${bases[l.code] ?? ''}/${rowSlug(c, l.code)}`).join(' · ')}</span>
                </span>
                <span className="tnum w-24 shrink-0 text-end text-[0.8125rem] text-muted-foreground">{pt('{n} {n|review|reviews}', { n: c.count })}</span>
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
              <DialogTitle>{form.id ? form.title || pt('Collection ##reviews') : pt('New collection ##reviews')}</DialogTitle>
              <DialogDescription>{pt('The page lists the published reviews that match the rule; new reviews join it on their own.')}</DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5"><span className={label}>{pt('Title')}</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus={!form.id} placeholder={pt('Best of {year}', { year })} className={field} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Address')}</span>
                  <input value={form.slug} onChange={(e) => set({ slug: e.target.value })} maxLength={60} placeholder={slugify(form.title) || pt('title')} className={cn(field, 'adres')} />
                  <span className="adres truncate text-xs text-muted-foreground">{host}{bases[defaultLocale()]}/{slugIn(defaultLocale()) || '…'}</span>
                </label>
                <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description')}</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
              </div>

              <fieldset className="grid gap-3 rounded-xl border px-4 py-3 sm:grid-cols-2">
                <legend className="px-1 text-sm font-medium">{pt('Which reviews')}</legend>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Category')}</span>
                  <select value={form.rule.category ?? ''} onChange={(e) => setRule({ category: Number(e.target.value) || null })} className={field}>
                    <option value="">{pt('All categories')}</option>
                    {tops.flatMap((t) => [
                      <option key={t.id} value={t.id}>{t.title}</option>,
                      ...categories.filter((c) => c.parentId === t.id).map((c) => <option key={c.id} value={c.id}>{`\u00a0\u00a0\u00a0${t.title} › ${c.title}`}</option>),
                    ])}
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Lowest rating')}</span>
                  <select value={form.rule.min ?? ''} onChange={(e) => setRule({ min: Number(e.target.value) || null })} className={field}>
                    <option value="">{pt('Any rating')}</option>
                    {[10, 9, 8, 7, 6, 5].map((v) => <option key={v} value={v}>{pt('at least {rating}', { rating: ratingLabel(v, scale, panelTag()) })}</option>)}
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Year published')}</span>
                  <input value={form.rule.year ?? ''} onChange={(e) => setRule({ year: Number(e.target.value.replace(/\D/g, '').slice(0, 4)) || null })} inputMode="numeric" maxLength={4} placeholder={pt('Any year')} className={cn(field, 'tnum')} />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5">
                    <span className={label}>{pt('Order')}</span>
                    <select value={form.rule.sort} onChange={(e) => setRule({ sort: e.target.value === 'rating' ? 'rating' : 'date' })} className={field}>
                      <option value="rating">{pt('Best first')}</option>
                      <option value="date">{pt('Newest first')}</option>
                    </select>
                  </label>
                  <label className="grid gap-1.5">
                    <span className={label}>{pt('At most')}</span>
                    <input value={form.rule.limit ?? ''} onChange={(e) => setRule({ limit: Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0) || null })} inputMode="numeric" maxLength={3} placeholder={pt('All')} className={cn(field, 'tnum')} />
                  </label>
                </div>
              </fieldset>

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
                      <span className="truncate text-xs text-muted-foreground" dir="ltr">{host}{bases[current.code]}/{slugIn(current.code) || '…'}</span>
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
                      <span className="text-sm">{pt('Delete the collection? The reviews are kept; its address will lead to the Reviews page.')}</span>
                      <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={remove}>{pt('Yes, delete')}</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setConfirming(false)}>{pt('Cancel')}</Button>
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <Button type="button" variant="ghost" disabled={saving} onClick={() => setForm(null)}>{pt('Cancel')}</Button>
                  <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{form.id ? pt('Save') : pt('Create collection ##reviews')}</Button>
                </span>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
