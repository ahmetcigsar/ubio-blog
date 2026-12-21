import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '@/lib/admin-path';
import type { ReviewDraft } from '@/lib/server/admin';
import type { ReviewCategoryOption } from '@/lib/server/reviews';
import type { ReviewDisclosure } from '@/db/schema';
import { averageRating, ratingMax, ratingText, REVIEW_DISCLOSURES, REVIEW_LIMITS, reviewKind, type ReviewScale } from '@/lib/reviews';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';
import { Rating } from './Rating';

/** Düzenleyicideki taslağın inceleme metinleri (dile göre). */
export interface ReviewTexts { reviewItem?: string; reviewVerdict?: string; reviewPros?: string; reviewCons?: string }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const area = cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]');

/** Yazı düzenleyicisinin "İnceleme" bölümü (Reviews modülü açıkken): "Bu bir inceleme" anahtarı açılınca puan, inceleme
 *  kategorisi, ölçüt puanları ve incelenen şeyin bilgileri görünür. Puan, kategori ve bağlantı bütün dillerde aynıdır;
 *  ad, kısa hüküm, artılar ve eksiler düzenlenen dile aittir (`lang`: birden çok dil varsa alan adlarının yanında yazar). */
export function ReviewSection({ value, onChange, categories, texts, onTexts, lang, itemPlaceholder, scale }: {
  value: ReviewDraft;
  onChange: (patch: Partial<ReviewDraft>) => void;
  categories: ReviewCategoryOption[];
  texts: ReviewTexts;
  onTexts: (patch: ReviewTexts) => void;
  lang?: string;
  /** Ad boş bırakılırsa sitede görünecek olan: varsayılan dildeki ad ya da yazının başlığı. */
  itemPlaceholder: string;
  scale: ReviewScale;
}) {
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
            <span className={label}>{pt('Rating')}</span>
            <span className="flex flex-wrap items-center gap-3">
              <Rating value={value.rating} onChange={(rating) => onChange({ rating })} size="lg" scale={scale} label={pt('Rating')} />
              <span className="tnum text-sm text-muted-foreground">{value.rating ? shown(value.rating) : pt('No rating yet')}</span>
            </span>
            {average !== null && average !== value.rating && (
              <button type="button" onClick={() => onChange({ rating: average })} className="justify-self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">{pt('Use the average of the criteria ({average})', { average: shown(average) })}</button>
            )}
          </div>

          <label className="grid gap-1.5">
            <span className={label}>{pt('Review category')}</span>
            <select value={value.categoryId ? String(value.categoryId) : ''} onChange={(e) => onChange({ categoryId: Number(e.target.value) || null })} className={cn(field, 'pe-8')}>
              <option value="">{pt('No category')}</option>
              {tops.flatMap((top) => [
                <option key={top.id} value={String(top.id)}>{top.title}</option>,
                ...categories.filter((c) => c.parentId === top.id).map((c) => <option key={c.id} value={String(c.id)}>{`\u00a0\u00a0\u00a0${top.title} › ${c.title}`}</option>),
              ])}
            </select>
            <span className="text-xs text-muted-foreground">
              <Rich text={categories.length ? pt('The same in every language. Categories and subcategories are managed under <0>Reviews</0>.') : pt('No review categories yet. Create them under <0>Reviews</0>.')} tags={[<a href={adm('/reviews')} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-foreground" />]} />
            </span>
          </label>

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
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <label className="grid content-start gap-1.5">
              <span className={label}>{local(pt('Pros'))}</span>
              <textarea value={texts.reviewPros ?? ''} onChange={(e) => onTexts({ reviewPros: e.target.value })} placeholder={pt('One per line')} className={area} />
            </label>
            <label className="grid content-start gap-1.5">
              <span className={label}>{local(pt('Cons'))}</span>
              <textarea value={texts.reviewCons ?? ''} onChange={(e) => onTexts({ reviewCons: e.target.value })} placeholder={pt('One per line')} className={area} />
            </label>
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
