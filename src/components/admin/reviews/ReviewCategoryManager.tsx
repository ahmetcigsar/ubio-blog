import { pt } from '@/lib/pt';
import { useSiteHost } from '../useSiteHost';
import { api } from '@/components/admin/api';
import { useMemo, useRef, useState } from 'react';
import { ExternalLink, GripVertical, Loader2, Plus, Trash2, X } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { ReviewCategoryRow } from '@/lib/server/reviews';
import type { ReviewKind } from '@/db/schema';
import { defaultLocale, fallbacks } from '@/lib/locale';
import { slugify as toSlug } from '@/lib/format';
import { REVIEW_KINDS, REVIEW_LIMITS, REVIEW_SCALES, type ReviewScale } from '@/lib/reviews';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { cn } from '@/lib/utils';

type Fields = { title: string; slug: string; intro: string };
/** `key`: listede satırın kimliği (yeni ölçütün sunucuda kimliği yoktur; eklenince alanı odaklanır). */
interface Criterion { key: string; id?: string; names: Record<string, string>; weight: number }
interface Form extends Fields {
  id: number | null;
  parentId: number | null;
  kind: ReviewKind;
  criteria: Criterion[];
  /** Puanın bu kategorideki gösterimi (üst kategori); boş: modülün ayarı. */
  scale: ReviewScale | '';
  /** Kategorinin rengi (#rrggbb) ve simgesi (bir emoji); boşsa İncelemeler'in rengi, simgesiz. */
  color: string;
  icon: string;
  /** Diğer dillerin alanları: { en: { title, slug, intro } } */
  i18n: Record<string, Partial<Fields>>;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';

let seq = 0;
const blank = (parentId: number | null = null): Form => ({ id: null, parentId, title: '', slug: '', intro: '', kind: 'Thing', criteria: [], scale: '', color: '', icon: '', i18n: {} });
const toForm = (c: ReviewCategoryRow): Form => ({
  id: c.id, parentId: c.parentId, title: c.title, slug: c.slug, intro: c.intro ?? '', kind: c.kind,
  criteria: c.criteria.map((x) => ({ key: x.id, id: x.id, names: { ...x.names }, weight: x.weight ?? 1 })),
  scale: REVIEW_SCALES.some((x) => x.value === c.scale) ? (c.scale as ReviewScale) : '', color: c.color ?? '', icon: c.icon ?? '',
  i18n: structuredClone(c.i18n ?? {}),
});
/** Adres önizlemesi: sunucudaki kuralla aynı (en çok 60 karakter). */
const slugify = (s: string) => toSlug(s, 60);
/** Kayıtlı kategorinin bir dildeki adresi (sunucudaki reviewCategorySlug gibi yedek dillere düşer). */
const rowSlug = (c: Pick<ReviewCategoryRow, 'slug' | 'i18n'>, code: string) =>
  fallbacks(code).map((l) => (l === defaultLocale() ? c.slug : c.i18n?.[l]?.slug)).find((s) => s?.trim()) ?? c.slug;

type Call = (input: string, init: RequestInit) => Promise<void>;

/** Bir kategorinin satırı; üst kategoride altında alt kategorileri sıralanır. */
function Row({ c, handle, dragging, onOpen, onAdd, address, children }: {
  c: ReviewCategoryRow; handle: React.HTMLAttributes<HTMLButtonElement>; dragging: boolean; onOpen: () => void; onAdd?: () => void; address: string; children?: React.ReactNode;
}) {
  return (
    <>
      <div className="flex items-center gap-1.5 py-1.5 pe-1.5 ps-1 sm:gap-3 sm:pe-3">
        <button type="button" {...handle} className={cn(HANDLE_CLASS, dragging ? 'cursor-grabbing' : 'cursor-grab')} aria-label={pt('{title}: drag to move, or use the arrow keys', { title: c.title })}>
          <GripVertical className="size-4" />
        </button>
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-accent">
          {(c.icon || c.color) && (
            <span className="grid size-7 shrink-0 place-items-center rounded-md text-sm" style={c.color ? { background: `color-mix(in srgb, ${c.color} 18%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c.color} 45%, transparent)` } : undefined} aria-hidden="true">{c.icon}</span>
          )}
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate', onAdd && 'font-medium')}>{c.title}</span>
            <span className="adres block truncate text-[0.8125rem] text-muted-foreground">{address}</span>
          </span>
          <span className="tnum w-24 shrink-0 text-end text-[0.8125rem] text-muted-foreground">{pt('{n} {n|review|reviews}', { n: c.total })}</span>
        </button>
        {onAdd && <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={onAdd} aria-label={pt('Add a subcategory to {title}', { title: c.title })} title={pt('Add a subcategory to {title}', { title: c.title })}><Plus /></Button>}
        <Button variant="ghost" size="icon" className="size-10 sm:size-8" asChild><a href={c.path} target="_blank" rel="noopener" aria-label={pt('{title}: view on the site', { title: c.title })}><ExternalLink /></a></Button>
      </div>
      {children}
    </>
  );
}

/** Bir üst kategorinin alt kategorileri: kendi içinde sürüklenerek sıralanır. */
function Subcategories({ rows, setRows, call, onOpen, address }: {
  rows: ReviewCategoryRow[]; setRows: (fn: (rows: ReviewCategoryRow[]) => ReviewCategoryRow[]) => void; call: Call; onOpen: (c: ReviewCategoryRow) => void; address: (c: ReviewCategoryRow) => string;
}) {
  const before = useRef<ReviewCategoryRow[]>([]);
  const sort = useDragSort(rows, (r) => r.id, (fn) => setRows((cur) => {
    if (!before.current.length) before.current = cur;
    return fn(cur);
  }), async (ids) => {
    const old = before.current;
    before.current = [];
    try {
      await call('/api/admin/review-category', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: ids }) });
    } catch (e) {
      if (old.length) setRows(() => old);
      toast.error((e as Error).message);
    }
  });
  if (!rows.length) return null;
  return (
    <ul className="mb-1.5 ms-6 border-s ps-1 sm:ms-9">
      {rows.map((c, i) => (
        <li key={c.id} ref={sort.rowRef(c.id)} className={cn('rounded-lg bg-card', sort.dragId === c.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
          <Row c={c} handle={sort.handle(c.id, i)} dragging={sort.dragId === c.id} onOpen={() => onOpen(c)} address={address(c)} />
        </li>
      ))}
    </ul>
  );
}

/** İnceleme kategorileri: üst kategoriler ve altlarında alt kategorileri; bir kategoriye tıklayınca düzenleme penceresi açılır.
 *  `bases`: dil başına İncelemeler sayfasının adresi (/incelemeler · /en/reviews). */
export default function ReviewCategoryManager({ initial, languages, bases, newReviewHref, postsHref }: {
  initial: ReviewCategoryRow[]; languages: AdminLanguage[]; bases: Record<string, string>; newReviewHref: string; postsHref: string;
}) {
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
  const tops = useMemo(() => rows.filter((r) => !r.parentId), [rows]);
  const childrenOf = (id: number) => rows.filter((r) => r.parentId === id);
  const parent = form?.parentId ? rows.find((r) => r.id === form.parentId) ?? null : null;
  const hasChildren = Boolean(editing && childrenOf(editing.id).length);
  const setI18n = (code: string, patch: Partial<Fields>) => setForm((f) => (f ? { ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } } : f));
  const setCriterion = (key: string, code: string, name: string) => setForm((f) => (f ? { ...f, criteria: f.criteria.map((c) => (c.key === key ? { ...c, names: { ...c.names, [code]: name } } : c)) } : f));
  // Önizleme sunucudaki kuralı (bkz. saveReviewCategory) izler.
  const ownSlug = (code: string): string => {
    if (!form) return '';
    if (code === defaultLocale()) return slugify(form.slug) || editing?.slug || slugify(form.title);
    const e = form.i18n[code] ?? {};
    const filled = Object.values(e).some((v) => v?.trim());
    return filled ? slugify(e.slug ?? '') || editing?.i18n?.[code]?.slug || slugify(e.title ?? '') : '';
  };
  const slugIn = (code: string) => fallbacks(code).map(ownSlug).find(Boolean) ?? '';
  /** Kategorinin adresinin başı: İncelemeler sayfası, alt kategoride üst kategorinin adresiyle. */
  const baseIn = (code: string, parentRow: ReviewCategoryRow | null) => `${bases[code] ?? ''}${parentRow ? `/${rowSlug(parentRow, code)}` : ''}`;
  const addressOf = (c: ReviewCategoryRow) => {
    const p = c.parentId ? rows.find((r) => r.id === c.parentId) ?? null : null;
    return shown.map((l) => `${baseIn(l.code, p)}/${rowSlug(c, l.code)}`).join(' · ');
  };
  const moved = Boolean(form && editing && (form.parentId !== editing.parentId || languages.some((l) => rowSlug(editing, l.code) !== slugIn(l.code))));
  const current = others.find((l) => l.code === lang) ?? others[0];
  const tr = form?.i18n[current?.code ?? ''] ?? {};
  const shown = languages.filter((l) => l.enabled || l.code === defaultLocale());
  const kind = REVIEW_KINDS.find((k) => k.value === form?.kind) ?? REVIEW_KINDS[0]!;

  const open = (f: Form) => {
    setForm(f);
    setError('');
    setConfirming(false);
  };

  const call: Call = async (input, init) => {
    const json = await api(input, init, pt('The action could not be completed.'));
    setRows(json.categories as ReviewCategoryRow[]);
  };

  const save = async () => {
    if (!form || saving) return;
    if (!form.title.trim()) return setError(pt('Give the category a name.'));
    setSaving(true);
    setError('');
    try {
      const body = { ...form, criteria: form.criteria.map(({ id, names, weight }) => ({ id, names, weight })) };
      await call(`/api/admin/review-category${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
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
      await call(`/api/admin/review-category?id=${form.id}`, { method: 'DELETE' });
      toast.success(pt('Deleted: {title}', { title: form.title }));
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
    }
    setSaving(false);
  };

  // Üst kategoriler sürüklenerek sıralanır (dokunmatikte de); alt kategoriler kendi içlerinde. Kaydedilemezse eski sıraya döner.
  const orderBefore = useRef<ReviewCategoryRow[]>([]);
  const setTops = (fn: (tops: ReviewCategoryRow[]) => ReviewCategoryRow[]) => setRows((cur) => {
    if (!orderBefore.current.length) orderBefore.current = cur;
    return fn(cur.filter((r) => !r.parentId)).flatMap((top) => [top, ...cur.filter((r) => r.parentId === top.id)]);
  });
  const sort = useDragSort(tops, (r) => r.id, setTops, async (ids) => {
    const before = orderBefore.current;
    orderBefore.current = [];
    try {
      await call('/api/admin/review-category', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: ids }) });
    } catch (e) {
      if (before.length) setRows(before);
      toast.error((e as Error).message);
    }
  });
  /** Bir üst kategorinin alt kategorilerini yeniden sıralar; diğer satırlar yerinde kalır. */
  const setChildren = (topId: number) => (fn: (rows: ReviewCategoryRow[]) => ReviewCategoryRow[]) =>
    setRows((cur) => cur.filter((r) => !r.parentId).flatMap((top) => [top, ...(top.id === topId ? fn(cur.filter((r) => r.parentId === top.id)) : cur.filter((r) => r.parentId === top.id))]));

  const deleteText = () => {
    if (!editing) return '';
    if (editing.parentId) {
      const up = rows.find((r) => r.id === editing.parentId)?.title ?? '';
      return editing.total > 0 ? pt('Delete the subcategory? Its {n} {n|review|reviews} will move to “{parent}”.', { n: editing.total, parent: up }) : pt('Delete the subcategory?');
    }
    const subs = childrenOf(editing.id).length;
    if (subs) return pt('Delete the category and its {n} {n|subcategory|subcategories}? The reviews are kept, without a review category.', { n: subs });
    return editing.total > 0 ? pt('Delete the category? Its {n} {n|review|reviews} will be kept without a review category.', { n: editing.total }) : pt('Delete the category?');
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{pt('Group reviews by what they are about: Film, Book, Phone… A category can have subcategories, and each one has its own page on the site.')}</p>
        <span className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild><a href={postsHref}>{pt('See the reviews')}</a></Button>
          <Button variant="outline" asChild><a href={newReviewHref}><Plus />{pt('New review')}</a></Button>
          <Button onClick={() => open(blank())}><Plus />{pt('New category')}</Button>
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">{pt('No categories yet')}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{pt('Start with what you review most: Films, Books, Gadgets… Subcategories (Science fiction, Novels, Phones) can come later.')}</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {tops.map((c, i) => (
            <li key={c.id} ref={sort.rowRef(c.id)} className={cn('border-b bg-card last:border-b-0', sort.dragId === c.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
              <Row c={c} handle={sort.handle(c.id, i)} dragging={sort.dragId === c.id} onOpen={() => open(toForm(c))} onAdd={() => open(blank(c.id))} address={addressOf(c)}>
                <Subcategories rows={childrenOf(c.id)} setRows={setChildren(c.id)} call={call} onOpen={(x) => open(toForm(x))} address={addressOf} />
              </Row>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && !saving && setForm(null)}>
        {form && (
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{form.id ? form.title || pt('Category') : form.parentId ? pt('New subcategory') : pt('New category')}</DialogTitle>
              <DialogDescription>{pt('The title and address can be changed at any time; when the address changes, the old one redirects to it.')}</DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5"><span className={label}>{pt('Title')}</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus={!form.id} className={field} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Address')}</span>
                  <input value={form.slug} onChange={(e) => set({ slug: e.target.value })} maxLength={60} placeholder={slugify(form.title) || pt('title')} className={cn(field, 'adres')} />
                  <span className="adres truncate text-xs text-muted-foreground">{host}{baseIn(defaultLocale(), parent)}/{slugIn(defaultLocale()) || '…'}</span>
                </label>
                <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description')}</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Parent category')}</span>
                  <select value={form.parentId ?? ''} disabled={hasChildren} onChange={(e) => set({ parentId: Number(e.target.value) || null })} className={field}>
                    <option value="">{pt('None: a top-level category')}</option>
                    {tops.filter((t) => t.id !== form.id).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                  </select>
                  {hasChildren && <span className="text-xs text-muted-foreground">{pt('A category that has subcategories stays at the top level.')}</span>}
                </label>
                {!form.parentId && (
                  <label className="grid gap-1.5">
                    <span className={label}>{pt('What is reviewed')}</span>
                    <select value={form.kind} onChange={(e) => set({ kind: e.target.value as ReviewKind })} className={field}>
                      {REVIEW_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                    <span className="text-xs text-muted-foreground">{pt('Tells search engines what the reviews are about, so the rating can appear in results. Subcategories use the same type.')}</span>
                  </label>
                )}
                {!form.parentId && (
                  <label className="grid gap-1.5">
                    <span className={label}>{pt('Rating scale')}</span>
                    <select value={form.scale} onChange={(e) => set({ scale: e.target.value as ReviewScale | '' })} className={field}>
                      <option value="">{pt('As set for all reviews')}</option>
                      {REVIEW_SCALES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                    </select>
                    <span className="text-xs text-muted-foreground">{pt('How ratings in this category are shown. Ratings are stored the same way, so the scale can be changed at any time.')}</span>
                  </label>
                )}
                <div className="grid gap-1.5">
                  <span className={label}>{pt('Colour and icon')}</span>
                  <span className="flex items-center gap-2">
                    <input type="color" value={form.color || '#888888'} onChange={(e) => set({ color: e.target.value })} aria-label={pt('Colour')} className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1" />
                    <input value={form.icon} onChange={(e) => set({ icon: e.target.value })} maxLength={8} placeholder="🎬" aria-label={pt('Icon (one emoji)')} className={cn(field, 'w-20 text-center')} />
                    {(form.color || form.icon) && <Button type="button" variant="ghost" size="sm" onClick={() => set({ color: '', icon: '' })}>{pt('Reset')}</Button>}
                  </span>
                  <span className="text-xs text-muted-foreground">{form.color ? pt('The category’s page, cards and review boxes use this colour.') : pt('Without a colour, the colour of Reviews is used.')}</span>
                </div>
                {moved && <p className="rounded-lg border px-3 py-2 text-xs text-muted-foreground sm:col-span-2">{pt('The address is changing: the old address will redirect permanently to the new one.')}</p>}
              </div>

              {!form.parentId && (
                <fieldset className="grid gap-3 rounded-xl border px-4 py-3">
                  <legend className="sr-only">{pt('Criteria')}</legend>
                  <span><span className="block text-sm font-medium" aria-hidden="true">{pt('Criteria')}</span><span className="block text-xs text-muted-foreground">{pt('Optional. A review in this category can score each of these separately (Story, Acting, Camera…); subcategories use the same criteria.')} {pt('A criterion with a higher weight counts more in the average.')}</span></span>
                  {form.criteria.map((c, i) => (
                    <div key={c.key} className="flex items-center gap-2">
                      <input value={c.names[defaultLocale()] ?? ''} onChange={(e) => setCriterion(c.key, defaultLocale(), e.target.value)} maxLength={REVIEW_LIMITS.criterion} placeholder={pt('Criterion name')} aria-label={pt('Criterion {n}', { n: i + 1 })} autoFocus={!c.id} className={field} />
                      <select value={c.weight} onChange={(e) => set({ criteria: form.criteria.map((x) => (x.key === c.key ? { ...x, weight: Number(e.target.value) } : x)) })} aria-label={pt('Weight of criterion {n}', { n: i + 1 })} title={pt('Weight in the average')} className={cn(field, 'w-20 shrink-0')}>
                        {[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>×{w}</option>)}
                      </select>
                      <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0" onClick={() => set({ criteria: form.criteria.filter((x) => x.key !== c.key) })} aria-label={pt('Remove criterion {n}', { n: i + 1 })}><X /></Button>
                    </div>
                  ))}
                  {form.criteria.length < REVIEW_LIMITS.criteria && (
                    <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => set({ criteria: [...form.criteria, { key: `yeni-${++seq}`, names: {}, weight: 1 }] })}><Plus />{pt('Add a criterion')}</Button>
                  )}
                </fieldset>
              )}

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
                      <span className="truncate text-xs text-muted-foreground" dir="ltr">{host}{baseIn(current.code, parent)}/{slugIn(current.code) || '…'}</span>
                    </label>
                    <label className="grid gap-1.5 sm:col-span-2"><span className={label}>{pt('Description ({name})', { name: current.name })}</span><textarea value={tr.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                    {!form.parentId && form.criteria.some((c) => c.names[defaultLocale()]?.trim()) && (
                      <div className="grid gap-2 sm:col-span-2">
                        <span className={label}>{pt('Criteria ({name})', { name: current.name })}</span>
                        {form.criteria.filter((c) => c.names[defaultLocale()]?.trim()).map((c) => (
                          <input key={c.key} value={c.names[current.code] ?? ''} onChange={(e) => setCriterion(c.key, current.code, e.target.value)} maxLength={REVIEW_LIMITS.criterion} placeholder={c.names[defaultLocale()]} aria-label={c.names[defaultLocale()]} className={field} />
                        ))}
                      </div>
                    )}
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
                      <span className="text-sm">{deleteText()}</span>
                      <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={remove}>{pt('Yes, delete')}</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setConfirming(false)}>{pt('Cancel')}</Button>
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <Button type="button" variant="ghost" disabled={saving} onClick={() => setForm(null)}>{pt('Cancel')}</Button>
                  <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{form.id ? pt('Save') : form.parentId ? pt('Create subcategory') : pt('Create category')}</Button>
                </span>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
