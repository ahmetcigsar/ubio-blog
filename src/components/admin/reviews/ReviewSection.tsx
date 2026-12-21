import { panelTag, pt } from '@/lib/pt';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Eye, EyeOff, ImagePlus, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Rich } from '@/components/admin/Rich';
import { api } from '@/components/admin/api';
import { uploadFromUrl } from '@/components/admin/gorseller/upload';
import { adm } from '@/lib/admin-path';
import type { ReviewDraft } from '@/lib/server/admin';
import type { ReviewCategoryOption } from '@/lib/server/reviews';
import type { LookupHit } from '@/lib/server/review-lookup';
import type { ReviewDisclosure, ReviewKind } from '@/db/schema';
import { averageRating, noteLines, ratingMax, ratingText, REVIEW_DISCLOSURES, REVIEW_KINDS, REVIEW_LIMITS, reviewKind, type ReviewScale } from '@/lib/reviews';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';
import { NoteList } from './NoteList';
import { Rating } from './Rating';

/** Düzenleyicideki taslağın inceleme metinleri (dile göre). */
export interface ReviewTexts { reviewItem?: string; reviewVerdict?: string; reviewPros?: string; reviewCons?: string }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const area = cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]');
const small = 'flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-50';
const NEW = 'new';

/** Yazı düzenleyicisinin "İnceleme" bölümü (Reviews modülü açıkken): "Bu bir inceleme" anahtarı açılınca puan, inceleme
 *  kategorisi, ölçüt puanları ve incelenen şeyin bilgileri görünür. Puan, kategori ve bağlantı bütün dillerde aynıdır;
 *  ad, kısa hüküm, artılar ve eksiler düzenlenen dile aittir (`lang`: birden çok dil varsa alan adlarının yanında yazar).
 *  Üstteki önizleme, kutunun sitede nasıl görüneceğini yazarken gösterir. "Otomatik doldur" incelenen şeyin adıyla açık
 *  kaynaklarda arar (bkz. lib/server/review-lookup); seçilen aday boş alanları ve istenirse kapağı doldurur. */
export function ReviewSection({ value, onChange, categories: initialCategories, texts, onTexts, lang, itemPlaceholder, scale, hasCover, onCover }: {
  value: ReviewDraft;
  onChange: (patch: Partial<ReviewDraft>) => void;
  categories: ReviewCategoryOption[];
  texts: ReviewTexts;
  onTexts: (patch: ReviewTexts) => void;
  lang?: string;
  /** Ad boş bırakılırsa sitede görünecek olan: varsayılan dildeki ad ya da yazının başlığı. */
  itemPlaceholder: string;
  scale: ReviewScale;
  /** Yazının kapağı var mı; yoksa otomatik doldurma görseli kapak yapmayı önerir. */
  hasCover?: boolean;
  onCover?: (img: { id: string; url: string; alt: string }) => void;
}) {
  // Kategori düzenleyiciden de oluşturulabildiği için liste burada tutulur.
  const [categories, setCategories] = useState(initialCategories);
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(true);
  const category = categories.find((c) => c.id === value.categoryId) ?? null;
  const kind = reviewKind(category?.kind);
  const criteria = category?.criteria ?? [];
  const average = averageRating(criteria.map((c) => value.scores[c.id]));
  const tops = categories.filter((c) => !c.parentId);
  const shown = (v: number) => `${ratingText(v, scale, panelTag())} / ${ratingMax(scale)}`;
  const local = (text: string) => (lang ? `${text} · ${lang}` : text);
  const setScore = (id: string, v: number | null) => {
    const scores = { ...value.scores };
    if (v) scores[id] = v;
    else delete scores[id];
    // Genel puan elle verilmediyse (boşsa ya da önceki ortalamaya eşitse) ölçütlerin ortalamasını izler.
    const next = averageRating(criteria.map((c) => scores[c.id]));
    onChange({ scores, ...(value.rating === null || value.rating === average ? { rating: next } : {}) });
  };

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-tile">
      <label className="flex items-center justify-between gap-3">
        <span className="grid">
          <span className="text-sm font-semibold">{pt('This is a review')}</span>
          <span className="text-xs text-muted-foreground">{value.on ? pt('The post is shown with its rating and review box, and is listed on the Reviews page.') : pt('Adds a rating, a review category and a short verdict to the post.')}</span>
        </span>
        <Switch checked={value.on} onCheckedChange={(on) => onChange({ on })} />
      </label>

      {value.on && (
        <div className="mt-4 grid gap-3.5">
          <div className="grid gap-1.5">
            <span className="flex items-center justify-between">
              <span className={label}>{pt('How it looks on the site')}</span>
              <button type="button" onClick={() => setPreview(!preview)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" aria-expanded={preview}>
                {preview ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}{preview ? pt('Hide ##preview') : pt('Show ##verb')}
              </button>
            </span>
            {preview && <BoxPreview value={value} texts={texts} category={category} categories={categories} itemPlaceholder={itemPlaceholder} scale={scale} />}
          </div>

          <div className="grid gap-1.5">
            <span className={label}>{pt('Rating')}</span>
            <span className="flex flex-wrap items-center gap-3">
              <Rating value={value.rating} onChange={(rating) => onChange({ rating })} size="lg" scale={scale} label={pt('Rating')} />
              <span className="tnum text-sm text-muted-foreground">{value.rating ? shown(value.rating) : pt('No rating yet')}</span>
            </span>
            {average !== null && average !== value.rating && (
              <button type="button" onClick={() => onChange({ rating: average })} className="justify-self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">{pt('Use the average of the criteria ({average})', { average: shown(average) })}</button>
            )}
          </div>

          <div className="grid gap-1.5">
            <label className={label} htmlFor="inceleme-kategori">{pt('Review category')}</label>
            <select
              id="inceleme-kategori"
              value={creating ? NEW : value.categoryId ? String(value.categoryId) : ''}
              onChange={(e) => {
                if (e.target.value === NEW) return setCreating(true);
                setCreating(false);
                onChange({ categoryId: Number(e.target.value) || null });
              }}
              className={cn(field, 'pe-8')}
            >
              <option value="">{pt('No category')}</option>
              {tops.flatMap((top) => [
                <option key={top.id} value={String(top.id)}>{top.title}</option>,
                ...categories.filter((c) => c.parentId === top.id).map((c) => <option key={c.id} value={String(c.id)}>{`\u00a0\u00a0\u00a0${top.title} › ${c.title}`}</option>),
              ])}
              <option value={NEW}>{pt('+ New category…')}</option>
            </select>
            {creating ? (
              <NewCategory
                tops={tops}
                suggestedParent={category ? (category.parentId ?? category.id) : null}
                onCancel={() => setCreating(false)}
                onCreated={(id, options) => {
                  setCategories(options);
                  setCreating(false);
                  onChange({ categoryId: id });
                }}
              />
            ) : (
              <span className="text-xs text-muted-foreground">
                <Rich text={categories.length ? pt('The same in every language. Categories and subcategories are managed under <0>Reviews</0>.') : pt('No review categories yet. Create one here or under <0>Reviews</0>.')} tags={[<a href={adm('/reviews')} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-foreground" />]} />
              </span>
            )}
          </div>

          {criteria.length > 0 && (
            <fieldset className="grid gap-2 rounded-lg border px-3 py-2.5">
              <legend className="sr-only">{pt('Criteria')}</legend>
              <span className={label} aria-hidden="true">{pt('Criteria')}</span>
              {criteria.map((c) => (
                <span key={c.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm">{c.name}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tnum w-12 text-end text-xs text-muted-foreground">{value.scores[c.id] ? shown(value.scores[c.id]!) : ''}</span>
                    <Rating value={value.scores[c.id] ?? null} onChange={(v) => setScore(c.id, v)} scale={scale} label={c.name} />
                  </span>
                </span>
              ))}
            </fieldset>
          )}

          <Autofill
            kind={kind.value}
            query={texts.reviewItem?.trim() || itemPlaceholder}
            hasCover={hasCover}
            onCover={onCover}
            onPick={(hit) => {
              // Yalnızca boş alanlar dolar: yazılmış olan ezilmez.
              if (!texts.reviewItem?.trim() && hit.title !== itemPlaceholder) onTexts({ reviewItem: hit.title.slice(0, REVIEW_LIMITS.item) });
              onChange({
                ...(!value.creator.trim() && hit.creator ? { creator: hit.creator.slice(0, REVIEW_LIMITS.creator) } : {}),
                ...(!value.url.trim() && hit.url ? { url: hit.url.slice(0, REVIEW_LIMITS.url) } : {}),
              });
            }}
          />

          <label className="grid gap-1.5">
            <span className={label}>{local(pt('What you reviewed'))}</span>
            <input value={texts.reviewItem ?? ''} maxLength={REVIEW_LIMITS.item} onChange={(e) => onTexts({ reviewItem: e.target.value })} placeholder={itemPlaceholder} className={field} />
            <span className="text-xs text-muted-foreground">{pt('The name of the film, book or product, when it differs from the post’s title.')}</span>
          </label>
          <label className="grid gap-1.5">
            <span className={label}>{kind.creator}</span>
            <input value={value.creator} maxLength={REVIEW_LIMITS.creator} onChange={(e) => onChange({ creator: e.target.value })} className={field} />
          </label>
          <label className="grid gap-1.5">
            <span className={label}>{pt('Its own page')}</span>
            <input type="url" inputMode="url" value={value.url} maxLength={REVIEW_LIMITS.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://" className={cn(field, 'adres')} />
          </label>

          <label className="grid gap-1.5">
            <span className="flex justify-between"><span className={label}>{local(pt('Short verdict'))}</span><span className="tnum text-xs text-muted-foreground">{(texts.reviewVerdict ?? '').length} / {REVIEW_LIMITS.verdict}</span></span>
            <textarea value={texts.reviewVerdict ?? ''} maxLength={REVIEW_LIMITS.verdict} onChange={(e) => onTexts({ reviewVerdict: e.target.value })} placeholder={pt('One or two sentences: is it worth it, and for whom?')} className={area} />
          </label>
          <div className="grid gap-3.5">
            <NoteList tone="pro" label={local(pt('Pros'))} value={texts.reviewPros ?? ''} onChange={(reviewPros) => onTexts({ reviewPros })} />
            <NoteList tone="con" label={local(pt('Cons'))} value={texts.reviewCons ?? ''} onChange={(reviewCons) => onTexts({ reviewCons })} />
          </div>

          <label className="grid gap-1.5">
            <span className={label}>{pt('Disclosure')}</span>
            <select value={value.disclosure} onChange={(e) => onChange({ disclosure: e.target.value as ReviewDisclosure | '' })} className={cn(field, 'pe-8')}>
              <option value="">{pt('Not stated')}</option>
              {REVIEW_DISCLOSURES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
            <span className="text-xs text-muted-foreground">{pt('Shown under the review box, so readers know how you got it.')}</span>
          </label>
        </div>
      )}
    </section>
  );
}

/** İnceleme kutusunun önizlemesi: sitedeki kutunun düzeni (bkz. components/ReviewBox.astro), panelin renkleriyle. */
function BoxPreview({ value, texts, category, categories, itemPlaceholder, scale }: {
  value: ReviewDraft; texts: ReviewTexts; category: ReviewCategoryOption | null; categories: ReviewCategoryOption[]; itemPlaceholder: string; scale: ReviewScale;
}) {
  const parent = category?.parentId ? categories.find((c) => c.id === category.parentId) : null;
  const path = [parent, category].filter(Boolean) as ReviewCategoryOption[];
  const pros = noteLines(texts.reviewPros ?? '');
  const cons = noteLines(texts.reviewCons ?? '');
  const scored = (category?.criteria ?? []).filter((c) => value.scores[c.id]);
  const text = (v: number) => ratingText(v, scale, panelTag());
  const disclosure = REVIEW_DISCLOSURES.find((d) => d.value === value.disclosure);
  return (
    <div className="grid gap-3 rounded-xl border bg-[radial-gradient(80%_120%_at_100%_0%,color-mix(in_srgb,var(--watch)_10%,transparent),transparent_62%)] p-3.5" aria-label={pt('Preview of the review box')}>
      <div className="flex items-center justify-between gap-3">
        <div className="grid min-w-0 gap-0.5">
          <p className="truncate text-[0.6875rem] font-bold uppercase tracking-wide text-[color:var(--watch)]">{path.length ? path.map((c) => c.title).join(' › ') : pt('Review')}</p>
          <p className="truncate text-base font-bold leading-tight">{texts.reviewItem?.trim() || itemPlaceholder}</p>
          {value.creator.trim() && <p className="truncate text-xs text-muted-foreground">{value.creator}</p>}
        </div>
        {value.rating ? (
          <div className="grid shrink-0 justify-items-center gap-1 rounded-lg border bg-muted/40 px-3 py-1.5">
            <span className="tnum text-xs text-muted-foreground"><b className="text-xl font-extrabold text-foreground">{text(value.rating)}</b> / {ratingMax(scale)}</span>
            <Rating value={value.rating} scale={scale} />
          </div>
        ) : (
          <span className="shrink-0 rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">{pt('No rating yet')}</span>
        )}
      </div>
      {texts.reviewVerdict?.trim()
        ? <p className="border-s-[3px] border-[color:var(--watch)] ps-2.5 text-sm font-medium leading-snug">{texts.reviewVerdict}</p>
        : <p className="border-s-[3px] border-dashed ps-2.5 text-sm text-muted-foreground">{pt('Your short verdict appears here.')}</p>}
      {scored.length > 0 && (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {scored.map((c) => (
            <div key={c.id} className="grid gap-0.5">
              <span className="truncate text-xs text-muted-foreground">{c.name}</span>
              <span className="flex items-center gap-2">
                <span className="h-1.5 flex-1 rounded-full bg-muted"><span className="block h-full rounded-full bg-[color:var(--watch)]" style={{ width: `${value.scores[c.id]! * 10}%` }} /></span>
                <b className="tnum w-6 text-end text-xs">{text(value.scores[c.id]!)}</b>
              </span>
            </div>
          ))}
        </div>
      )}
      {(pros.length > 0 || cons.length > 0) && (
        <div className="grid gap-2 border-t pt-2.5 sm:grid-cols-2">
          {[{ list: pros, mark: '+', tone: 'text-[color:var(--read)]', title: pt('Pros') }, { list: cons, mark: '−', tone: 'text-[color:var(--watch)]', title: pt('Cons') }].map((x) => x.list.length > 0 && (
            <div key={x.mark} className="grid content-start gap-1">
              <p className="text-xs font-semibold">{x.title}</p>
              <ul className="grid gap-0.5">{x.list.map((n, i) => <li key={i} className="flex gap-1.5 text-xs text-muted-foreground"><b className={x.tone}>{x.mark}</b><span className="min-w-0">{n}</span></li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {(value.url.trim() || disclosure) && (
        <p className="flex flex-wrap gap-x-3 border-t pt-2 text-xs text-muted-foreground">
          {value.url.trim() && <span className="underline underline-offset-2">{pt('Official page')} ↗</span>}
          {disclosure && <span>{disclosure.label}</span>}
        </p>
      )}
    </div>
  );
}

/** Düzenleyiciden yeni inceleme kategorisi: ad, istenirse üst kategori; üst kategoride tür de seçilir. */
function NewCategory({ tops, suggestedParent, onCancel, onCreated }: {
  tops: ReviewCategoryOption[]; suggestedParent: number | null; onCancel: () => void; onCreated: (id: number, options: ReviewCategoryOption[]) => void;
}) {
  const [title, setTitle] = useState('');
  const [parentId, setParentId] = useState<number | null>(null);
  const [kind, setKind] = useState<ReviewKind>('Thing');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const save = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api<{ id: number; options: ReviewCategoryOption[] }>('/api/admin/review-category', { method: 'POST', json: { title, parentId, kind } }, pt('The category could not be saved.'));
      toast(pt('Category “{title}” created', { title: title.trim() }));
      onCreated(res.id, res.options);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-2.5 rounded-lg border border-dashed p-3" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      <label className="grid gap-1">
        <span className={label}>{pt('Name of the new category')}</span>
        <input ref={input} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }} placeholder={pt('Films, Books, Science fiction…')} className={field} />
      </label>
      {tops.length > 0 && (
        <label className="grid gap-1">
          <span className={label}>{pt('Place')}</span>
          <select value={parentId ? String(parentId) : ''} onChange={(e) => setParentId(Number(e.target.value) || null)} className={cn(field, 'pe-8')}>
            <option value="">{pt('Top-level category')}</option>
            {tops.map((t) => <option key={t.id} value={String(t.id)}>{pt('Under “{title}”', { title: t.title })}</option>)}
          </select>
          {suggestedParent && !parentId && (
            <button type="button" onClick={() => setParentId(suggestedParent)} className="justify-self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
              {pt('Make it a subcategory of “{title}”', { title: tops.find((t) => t.id === suggestedParent)?.title ?? '' })}
            </button>
          )}
        </label>
      )}
      {!parentId && (
        <label className="grid gap-1">
          <span className={label}>{pt('What is reviewed in it')}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as ReviewKind)} className={cn(field, 'pe-8')}>
            {REVIEW_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
          <span className="text-xs text-muted-foreground">{pt('Criteria, an introduction and other languages can be added later under Reviews.')}</span>
        </label>
      )}
      <span className="flex gap-2">
        <button type="button" onClick={save} disabled={!title.trim() || busy} className={cn(small, 'bg-primary text-primary-foreground hover:bg-primary/90')}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}{pt('Create')}</button>
        <button type="button" onClick={onCancel} className={small}>{pt('Cancel')}</button>
      </span>
    </div>
  );
}

const SOURCES: Record<LookupHit['source'], string> = { wikidata: 'Wikidata', openlibrary: 'Open Library', itunes: 'iTunes' };

/** Otomatik doldurma: incelenen şeyin adıyla arar, seçilen aday boş alanları doldurur ve istenirse kapağı ekler. */
function Autofill({ kind, query, hasCover, onCover, onPick }: {
  kind: ReviewKind; query: string; hasCover?: boolean; onCover?: (img: { id: string; url: string; alt: string }) => void; onPick: (hit: LookupHit) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(query);
  const [state, setState] = useState<{ loading: boolean; hits: LookupHit[] | null; error: string | null }>({ loading: false, hits: null, error: null });
  const [picked, setPicked] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState<string | null>(null);
  const run = async (text = q) => {
    if (text.trim().length < 2) return;
    setState({ loading: true, hits: null, error: null });
    try {
      const res = await api<{ hits: LookupHit[] }>(`/api/admin/review-lookup?kind=${kind}&q=${encodeURIComponent(text.trim())}`, {}, pt('The search could not be completed.'));
      setState({ loading: false, hits: res.hits, error: null });
    } catch (e) {
      setState({ loading: false, hits: null, error: (e as Error).message });
    }
  };
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      setQ(query);
      setPicked(null);
      void run(query);
    }
  };
  const useCover = async (hit: LookupHit) => {
    if (!hit.image || !onCover) return;
    setCoverBusy(hit.id);
    try {
      const img = await uploadFromUrl(hit.image);
      onCover({ id: img.id, url: img.preview, alt: img.alt || hit.title });
      toast(pt('Cover image added'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCoverBusy(null);
    }
  };

  return (
    <div className="grid gap-2 rounded-lg border bg-muted/30 px-3 py-2.5">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex items-center gap-2 text-start text-sm">
        <Sparkles className="size-4 shrink-0 text-[color:var(--watch)]" />
        <span className="grid min-w-0 flex-1">
          <span className="font-medium">{pt('Fill in automatically')}</span>
          <span className="text-xs text-muted-foreground">{pt('Finds the maker, link and cover by name ({kind}).', { kind: reviewKind(kind).label })}</span>
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-2">
          <div className="flex gap-2" role="search">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void run(); } }} placeholder={pt('Name to search for')} aria-label={pt('Name to search for')} className={field} />
            <button type="button" onClick={() => void run()} disabled={state.loading || q.trim().length < 2} className={cn(small, 'h-9 shrink-0')} aria-label={pt('Search')}>
              {state.loading ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
            </button>
          </div>
          {state.error && <p className="text-xs text-destructive">{state.error}</p>}
          {state.hits?.length === 0 && <p className="text-xs text-muted-foreground">{pt('Nothing found. Try the original title, or fewer words.')}</p>}
          {state.hits && state.hits.length > 0 && (
            <ul className="grid max-h-80 gap-1 overflow-y-auto">
              {state.hits.map((h) => (
                <li key={h.id} className={cn('flex items-center gap-2.5 rounded-md border bg-card p-1.5', picked === h.id && 'border-[color:var(--watch)]')}>
                  {h.image
                    ? <img src={h.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-12 shrink-0 rounded object-cover" />
                    : <span className="size-12 shrink-0 rounded bg-muted" aria-hidden="true" />}
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-medium">{h.title}{h.year ? <span className="tnum font-normal text-muted-foreground"> ({h.year})</span> : null}</span>
                    <span className="truncate text-xs text-muted-foreground">{[h.creator, h.note].filter(Boolean).join(' · ') || '—'}</span>
                    <span className="text-[0.6875rem] text-muted-foreground/80">{SOURCES[h.source]}</span>
                  </span>
                  <span className="flex shrink-0 flex-col gap-1">
                    <button type="button" onClick={() => { onPick(h); setPicked(h.id); toast(pt('Empty fields filled in')); }} className={cn(small, 'h-7 px-2 text-xs')}>
                      {picked === h.id ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}{pt('Use')}
                    </button>
                    {h.image && onCover && (
                      <button type="button" onClick={() => useCover(h)} disabled={coverBusy !== null} className={cn(small, 'h-7 px-2 text-xs')} title={hasCover ? pt('Replaces the current cover image') : undefined}>
                        {coverBusy === h.id ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}{pt('Cover')}
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <span className="flex items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
            <span>{pt('Only empty fields are filled in. Check what comes from open sources before publishing.')}</span>
            <button type="button" onClick={() => setOpen(false)} className="shrink-0 rounded p-1 hover:bg-accent hover:text-foreground" aria-label={pt('Close')}><X className="size-3.5" /></button>
          </span>
        </div>
      )}
    </div>
  );
}
