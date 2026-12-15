import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { useState } from 'react';
import { ChevronDown, CircleAlert, CircleCheck, CircleX } from 'lucide-react';
import { Switch } from '@/components/admin/ui/switch';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { ITEM_SEO_LIMITS, type ItemSeo } from '@/lib/item-seo';
import { cn } from '@/lib/utils';
import { renderTitle } from '@/lib/seo-title';
import { analyzeItemSeo, SCORE_LABEL, scoreTone, type CheckStatus } from '@/lib/seo-analysis';

const TONE: Record<CheckStatus, string> = { good: 'var(--read)', ok: 'var(--caution)', bad: 'var(--destructive)' };
const ICON = { good: CircleCheck, ok: CircleAlert, bad: CircleX } as const;

/** Sayfanın SEO puanı için içeriği (dile göre): kaydın notu ya da listenin girişi, görsel, öğe sayısı. */
export interface SeoContent { kind: 'record' | 'list'; text: (code: string) => string; image: boolean; items?: number }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
/** Arama sonucunda kesilmeden görünen yaklaşık uzunluklar. */
const TITLE_FIT = 60;
const DESC_FIT = 160;

const Count = ({ n, fit }: { n: number; fit: number }) => (
  <span className={cn('tnum text-xs', n > fit ? 'text-[color:var(--caution)]' : 'text-muted-foreground')}>{n} / {fit}</span>
);

/** Arama sonucu önizlemesi için sunucudan gelenler: başlık şablonu, ayraç, dile göre site adı ve sayfanın adresi. */
export interface SeoPreview {
  host: string;
  template: string;
  separator: string;
  siteNames: Record<string, string>;
  /** Dile göre sayfa adresi (henüz adresi yoksa yaklaşık). */
  url: (code: string) => string;
  /** Şablonun ek değişkenleri (%category%, %creator%, %year%). */
  vars?: Record<string, string | number | null | undefined>;
}

/** Kayıt ve liste düzenleyicilerindeki "Arama motorları" bölümü: dile göre arama başlığı ve açıklaması, noindex.
 *  Alanlar boşsa başlık şablonu ve otomatik açıklama kullanılır (yer tutucu bunları gösterir). */
export function SeoFields({ value, onChange, languages, titleOf, descriptionOf, noindexHint, preview, content }: {
  value: ItemSeo;
  onChange: (next: ItemSeo) => void;
  languages: AdminLanguage[];
  /** Boş bırakılırsa kullanılacak başlık ve açıklama (dile göre). */
  titleOf: (code: string) => string;
  descriptionOf: (code: string) => string;
  noindexHint?: string;
  preview?: SeoPreview;
  /** Verilirse bölüm başlığında sayfanın SEO puanı, içinde denetimler gösterilir. */
  content?: SeoContent;
}) {
  const filled = Boolean(value.noindex || Object.keys(value.title ?? {}).length || Object.keys(value.description ?? {}).length);
  const [open, setOpen] = useState(filled);
  const [lang, setLang] = useState(languages[0]?.code ?? '');
  const current = languages.find((l) => l.code === lang) ?? languages[0];
  if (!current) return null;
  const setText = (key: 'title' | 'description', text: string) => {
    const map = { ...(value[key] ?? {}) };
    if (text) map[current.code] = text;
    else delete map[current.code];
    onChange({ ...value, [key]: map });
  };
  const title = value.title?.[current.code] ?? '';
  const description = value.description?.[current.code] ?? '';
  const serpOf = (t: string) => (preview ? renderTitle(preview.template, { ...preview.vars, title: t, site: preview.siteNames[current.code] ?? '' }, preview.separator) : t);
  const report = content
    ? analyzeItemSeo({
        kind: content.kind, locale: current.code, serpTitle: serpOf(title || titleOf(current.code)), description: description || descriptionOf(current.code),
        customDescription: Boolean(description), text: content.text(current.code), image: content.image, items: content.items, noindex: Boolean(value.noindex),
      })
    : null;

  return (
    <section className="rounded-2xl border bg-card shadow-tile">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-3 text-start sm:px-6">
        <span className="text-sm font-semibold">{pt('Search engines')}</span>
        {value.noindex && <span className="rounded-full border px-2 py-0.5 text-[0.7rem] text-muted-foreground">{pt('Not indexed')}</span>}
        {!value.noindex && filled && <span className="rounded-full border px-2 py-0.5 text-[0.7rem] text-muted-foreground">{pt('Custom')}</span>}
        {report && (
          <span className="tnum ms-1 text-xs font-semibold" style={{ color: TONE[scoreTone(report.score)] }} title={pt('{v1}SEO score', { v1: languages.length > 1 ? `${current.name}: ` : '' })}>
            {report.score}<span className="font-normal text-muted-foreground"> / 100 · {SCORE_LABEL[scoreTone(report.score)]}</span>
          </span>
        )}
        <ChevronDown className={cn('ms-auto size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-4 border-t px-4 py-4 sm:px-6">
          <label className="flex items-start justify-between gap-4 text-sm">
            <span className="grid"><Rich text={pt('Hide from search engines<0>{v1}</0>', { v1: noindexHint ?? pt('The page becomes noindex and leaves the sitemap.') })} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
            <Switch checked={Boolean(value.noindex)} onCheckedChange={(v) => onChange({ ...value, noindex: v || undefined })} />
          </label>
          {languages.length > 1 && (
            <LocaleTabs label={pt('SEO language')} languages={languages} value={current.code} onChange={setLang} filled={(code) => Boolean(value.title?.[code] || value.description?.[code])} />
          )}
          <div key={current.code} className="grid gap-4" lang={current.code} dir={current.dir}>
            <label className="grid gap-1.5">
              <span className="flex items-baseline justify-between gap-2"><span className={label}>{pt('Search title{v1}', { v1: languages.length > 1 ? ` (${current.name})` : '' })}</span><Count n={(title || titleOf(current.code)).length} fit={TITLE_FIT} /></span>
              <input value={title} onChange={(e) => setText('title', e.target.value)} maxLength={ITEM_SEO_LIMITS.title} placeholder={titleOf(current.code)} className={field} />
              <span className="text-xs text-muted-foreground">{pt('Replaces %title% in the title template. If empty, the page name is used.')}</span>
            </label>
            <label className="grid gap-1.5">
              <span className="flex items-baseline justify-between gap-2"><span className={label}>{pt('Search description{v1}', { v1: languages.length > 1 ? ` (${current.name})` : '' })}</span><Count n={(description || descriptionOf(current.code)).length} fit={DESC_FIT} /></span>
              <textarea value={description} onChange={(e) => setText('description', e.target.value)} maxLength={ITEM_SEO_LIMITS.description} placeholder={descriptionOf(current.code) || pt('Generated automatically')} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} />
            </label>
          </div>
          {report && (
            <ul className="grid gap-1.5 rounded-xl border bg-background p-3" aria-label={pt('SEO checks')}>
              {report.groups[0]!.checks.map((x) => { const I = ICON[x.status]; return (
                <li key={x.id} className="flex items-start gap-2 text-[0.8125rem]">
                  <I className="mt-0.5 size-3.5 shrink-0" style={{ color: TONE[x.status] }} aria-label={SCORE_LABEL[x.status]} />
                  <span className="grid min-w-0">{x.label}{x.hint && <span className="text-xs text-muted-foreground">{x.hint}</span>}</span>
                </li>
              ); })}
            </ul>
          )}
          {preview && (() => {
            const serp = renderTitle(preview.template, { ...preview.vars, title: title || titleOf(current.code), site: preview.siteNames[current.code] ?? '' }, preview.separator);
            const desc = (description || descriptionOf(current.code)).slice(0, 160);
            const crumbs = preview.url(current.code).replace(/^\/|\/$/g, '').split('/').filter(Boolean);
            return (
              <div className="grid gap-0.5 rounded-xl border bg-background p-3" aria-label={pt('Search result preview')}>
                <span className="truncate text-[0.7rem] text-muted-foreground">https://{preview.host}{crumbs.length ? ` › ${crumbs.join(' › ')}` : ''}</span>
                <span className="line-clamp-1 text-[1.05rem] leading-snug text-[#1a0dab] dark:text-[#99c3ff]">{serp}</span>
                {desc && <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{desc}</span>}
                <span className={cn('tnum mt-1 text-[0.7rem]', serp.length > TITLE_FIT ? 'text-[color:var(--caution)]' : 'text-muted-foreground')}>{pt('Title {serp} {serp|character|characters}{v2}', { serp: serp.length, v2: serp.length > TITLE_FIT ? pt(' · may be cut off in search results') : '' })}</span>
              </div>
            );
          })()}
        </div>
      )}
    </section>
  );
}
