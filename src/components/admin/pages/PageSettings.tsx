import { panelLocale, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { Copy, CopyPlus, EyeOff, History, Link2, Menu, Trash2, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { PageKind, PageLayout } from '@/db/schema';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { Switch } from '@/components/admin/ui/switch';
import { fromInputDate, slugify } from '@/lib/format';
import { displayName, type Locale } from '@/lib/locale';
import { DESC_MAX, DESC_MIN, effectiveDescription, serpTitle, TITLE_MAX, type SeoReport } from '@/lib/seo-analysis';
import { cn } from '@/lib/utils';
import { adm } from '../../../lib/admin-path';
import type { AdminLanguage } from '../LocaleTabs';
import type { Draft } from '../post/MarkdownPane';
import { IndexLine, KeywordRankChart, LengthMeter, LinkSuggestions, SearchQueries, SeoPanel, type IndexState, type KeywordRank, type LinkTarget, type SearchQuery } from '../post/SeoPanel';
import { CoverSection, field, label, Section, type Cover } from '../post/Settings';
import { SocialPreview } from '../post/SocialPreview';

export type PageTab = 'sayfa' | 'yayin' | 'seo';
/** Sayfanın dile bağlı olmayan ayarları. */
export interface PageOptions {
  publishedAt: string;
  parentId: number | null;
  kind: PageKind;
  layout: PageLayout;
  toc: boolean;
  showDate: boolean;
  showChildren: boolean;
  seoNoindex: boolean;
  cover: Cover | null;
  /** Parola istensin mi ve yazılan yeni parola (boşsa kayıtlı parola kalır). */
  protect: boolean;
  password: string;
}
export interface ParentOption { id: number; title: string; slugs: Record<Locale, string> }

const KINDS: { key: PageKind; label: () => string; hint: () => string }[] = [
  { key: 'page', label: () => pt('Page'), hint: () => pt('An ordinary page.') },
  { key: 'profile', label: () => pt('About a person'), hint: () => pt('Tells search engines that the page is about you (ProfilePage).') },
  { key: 'faq', label: () => pt('Questions and answers'), hint: () => pt('Each heading is a question and the text below it is the answer (FAQPage).') },
  { key: 'collection', label: () => pt('List of works or links'), hint: () => pt('A page that gathers subpages or links (CollectionPage).') },
];

function Toggle({ text, hint, checked, onChange, disabled }: { text: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="grid">{text}{hint && <span className="text-xs text-muted-foreground">{hint}</span>}</span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

/** Sayfa düzenleyicisinin ayar paneli: "Sayfa" (adres, tür, görünüm, kapak), "Yayın" ve "SEO". */
export function PageSettings(p: {
  tab: PageTab;
  onTab: (t: PageTab) => void;
  options: PageOptions;
  onOptions: (patch: Partial<PageOptions>) => void;
  published: boolean;
  /** Kayıtlı sayfa ileri bir tarihe zamanlanmışsa yazılışı. */
  scheduledFor?: string;
  onUnpublish?: () => void;
  locale: Locale;
  languages: AdminLanguage[];
  onLocale: (l: Locale) => void;
  draft: Draft;
  onDraft: (patch: Partial<Draft>) => void;
  /** Adresin başı: "/", "/en/" ve varsa üst sayfanın adresi. */
  base: string;
  parents: ParentOption[];
  childPages: { id: number; title: string }[];
  hasPassword: boolean;
  onCoverFile: (f: File) => void;
  onCoverLibrary: () => void;
  outline?: React.ReactNode;
  /** SEO bulgusunun metindeki yerine gider (bkz. SeoPanel). */
  onShowCheck?: (check: string) => (() => void) | null;
  menu: { on: boolean; disabled: boolean; onToggle: (on: boolean) => void };
  /** Gizli önizleme bağlantısı; kaydedilmemiş ya da yayındaki sayfada yoktur. */
  preview?: { url: string; onToggle: (on: boolean) => void };
  onRevisions?: () => void;
  /** Önizleme bağlantısından bırakılan notlar (bkz. DraftNotes). */
  notes?: React.ReactNode;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onSuggest?: () => void;
  seo: { report: SeoReport; siteName: string; host: string; cardUrl: string | null; stale: boolean; titleTemplate: string; separator: string; linkPool: LinkTarget[]; pageId: number | null; queries: SearchQuery[]; rank: KeywordRank | null; indexed: IndexState | null };
}) {
  const { options: o, onOptions, draft: d, onDraft, locale, seo } = p;
  const slug = d.slugTouched ? d.slug : slugify(d.title) || d.slug;
  const future = (fromInputDate(o.publishedAt)?.getTime() ?? 0) > Date.now();
  const desc = effectiveDescription(d);
  const fullTitle = serpTitle({ seoTitle: d.seoTitle, title: d.title, siteName: seo.siteName, titleTemplate: seo.titleTemplate, separator: seo.separator });
  const kind = KINDS.find((k) => k.key === o.kind) ?? KINDS[0]!;
  const langBadge = p.languages.length > 1 && <span className="text-xs text-muted-foreground uppercase">{locale}</span>;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(pt('Link copied'));
    } catch {
      toast.error(pt('Could not copy; select the link and copy it by hand.'));
    }
  };
  const quiet = 'flex h-9 items-center justify-center gap-2 rounded-lg border text-sm text-muted-foreground hover:bg-accent hover:text-foreground';

  const pageTab = (
    <>
      <Section title={pt('Details')} aside={p.languages.length > 1 && <Segmented label={pt('Language')} value={locale} onChange={p.onLocale} options={p.languages.map((l) => ({ value: l.code, label: l.code.toUpperCase() }))} />}>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Address')}</span>
          <div className="adres flex h-9 items-center overflow-hidden rounded-md border border-field bg-control focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/60">
            <span className="max-w-[55%] shrink-0 truncate border-e bg-muted px-2.5 text-xs leading-9 text-muted-foreground" title={p.base}>{p.base}</span>
            <input value={slug} maxLength={120} onChange={(e) => onDraft({ slug: e.target.value, slugTouched: e.target.value !== '' })} placeholder={pt('generated-from-the-title')} spellCheck={false} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none" />
          </div>
          <span className="text-xs text-muted-foreground">
            {d.slugTouched ? pt('Set by hand. Clear it to generate it from the title.') : pt('Generated from the title.')}
            {p.published && pt(' If you change it, the old address redirects to the new one.')}
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="flex justify-between"><span className={label}>{pt('Introduction')}</span><span className="tnum text-xs text-muted-foreground">{d.excerpt.length} / 300</span></span>
          <textarea value={d.excerpt} maxLength={300} onChange={(e) => onDraft({ excerpt: e.target.value })} placeholder={pt('Optional: a sentence or two shown under the title.')} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Parent page')}</span>
          <select value={o.parentId ? String(o.parentId) : ''} disabled={p.childPages.length > 0} onChange={(e) => onOptions({ parentId: Number(e.target.value) || null })} className={cn(field, 'pe-8 disabled:opacity-60')}>
            <option value="">{pt('None')}</option>
            {p.parents.map((x) => <option key={x.id} value={String(x.id)}>{x.title}</option>)}
          </select>
          <span className="text-xs text-muted-foreground">{p.childPages.length ? pt('This page has subpages, so it cannot be placed under another page.') : pt('The address starts with the parent page’s address.')}</span>
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Page type')}</span>
          <select value={o.kind} onChange={(e) => onOptions({ kind: e.target.value as PageKind })} className={cn(field, 'pe-8')}>
            {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label()}</option>)}
          </select>
          <span className="text-xs text-muted-foreground">{kind.hint()}</span>
        </label>
      </Section>

      <Section title={pt('Layout')}>
        <div className="flex items-center justify-between gap-3 text-sm">
          {pt('Width')}
          <Segmented label={pt('Width')} value={o.layout} onChange={(layout) => onOptions({ layout })} options={[{ value: 'narrow', label: pt('Narrow') }, { value: 'wide', label: pt('Wide') }]} />
        </div>
        <Toggle text={pt('Table of contents')} hint={pt('Shown when the text has at least three headings.')} checked={o.toc} onChange={(toc) => onOptions({ toc })} />
        <Toggle text={pt('Show the update date')} checked={o.showDate} onChange={(showDate) => onOptions({ showDate })} />
        {p.childPages.length > 0 && <Toggle text={pt('List the subpages')} hint={p.childPages.map((c) => c.title).join(', ')} checked={o.showChildren} onChange={(showChildren) => onOptions({ showChildren })} />}
      </Section>

      <CoverSection cover={o.cover} onChange={(cover) => onOptions({ cover })} onFile={p.onCoverFile} onLibrary={p.onCoverLibrary} />
      {p.outline && <Section title={pt('Outline')}>{p.outline}</Section>}
    </>
  );

  const publishTab = (
    <>
      <Section title={pt('Publishing')}>
        {p.onUnpublish && (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="grid">
              {p.scheduledFor
                ? <Rich text={pt('Scheduled<0>Will be published on {scheduledFor}.</0>', { scheduledFor: p.scheduledFor })} tags={[<span className="text-xs text-muted-foreground" />]} />
                : <Rich text={pt('Published<0>If you move it to drafts, it leaves the site; its address is kept.</0>')} tags={[<span className="text-xs text-muted-foreground" />]} />}
            </span>
            <Button variant="outline" size="sm" onClick={p.onUnpublish}><EyeOff />{p.scheduledFor ? pt('Remove schedule') : pt('Unpublish')}</Button>
          </div>
        )}
        <label className="grid gap-1.5">
          <span className={label}>{pt('Publish date')}</span>
          <input type="datetime-local" value={o.publishedAt} onChange={(e) => onOptions({ publishedAt: e.target.value })} className={field} />
          <span className="text-xs text-muted-foreground">{future ? pt('A future date: the page stays hidden until then.') : pt('If empty, the moment you publish is used.')}</span>
        </label>
        <Toggle text={pt('In the site menu')} hint={p.menu.disabled ? pt('Save the page first.') : p.published ? pt('Order and names are under Site → Menu and home page.') : pt('The link appears once the page is published.')} checked={p.menu.on} disabled={p.menu.disabled} onChange={p.menu.onToggle} />
        {p.menu.on && <a href={adm('/site?section=layout')} className="flex items-center gap-1.5 justify-self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"><Menu className="size-3.5" />{pt('Edit the menu')}</a>}
      </Section>

      <Section title={pt('Password')}>
        <Toggle text={pt('Ask for a password')} hint={pt('Visitors enter it before they see the page. The page is left out of search engines, the sitemap and site search.')} checked={o.protect} onChange={(protect) => onOptions({ protect, password: '' })} />
        {o.protect && (
          <label className="grid gap-1.5">
            <span className={label}>{p.hasPassword ? pt('New password') : pt('Password')}</span>
            <input type="text" value={o.password} maxLength={200} autoComplete="off" spellCheck={false} onChange={(e) => onOptions({ password: e.target.value })} placeholder={p.hasPassword ? pt('Leave empty to keep the current one') : pt('At least 4 characters')} className={field} />
          </label>
        )}
      </Section>

      {p.preview && (
        <Section title={pt('Preview link')}>
          {p.preview.url ? (
            <>
              <input readOnly value={p.preview.url} onFocus={(e) => e.currentTarget.select()} className={cn(field, 'text-xs')} aria-label={pt('Preview link')} />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => copy(p.preview!.url)} className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-accent"><Copy className="size-3.5" /> {pt('Copy')}</button>
                <button type="button" onClick={() => p.preview!.onToggle(false)} className="flex h-8 items-center rounded-md px-2.5 text-sm text-destructive hover:bg-destructive/10">{pt('Turn off link')}</button>
              </div>
              <span className="text-xs text-muted-foreground">{pt('Anyone with this link can read the page without signing in. If you turn it off, the old link stops working.')}</span>
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">{pt('Create a secret link that needs no sign-in, so someone can read the page before you publish it.')}</span>
              <button type="button" onClick={() => p.preview!.onToggle(true)} className="flex h-8 items-center gap-1.5 justify-self-start rounded-md border px-2.5 text-sm hover:bg-accent"><Link2 className="size-3.5" /> {pt('Create link')}</button>
            </>
          )}
        </Section>
      )}
      {p.notes && <Section title={pt('Notes on the draft')}>{p.notes}</Section>}
      {p.onRevisions && <button type="button" onClick={p.onRevisions} className={quiet}><History className="size-4" /> {pt('Version history')}</button>}
      {p.onDuplicate && <button type="button" onClick={p.onDuplicate} className={quiet}><CopyPlus className="size-4" /> {pt('Create a draft copy')}</button>}
      {p.onDelete && <button type="button" onClick={p.onDelete} className="flex h-9 items-center justify-center gap-2 rounded-lg text-sm text-destructive hover:bg-destructive/10"><Trash2 className="size-4" /> {pt('Move to the trash')}</button>}
    </>
  );

  const keyword = (focusKeyword: string) => onDraft({ focusKeyword });
  const seoTab = (
    <>
      <Section title={pt('SEO analysis')} aside={langBadge}>
        <SeoPanel page report={seo.report} keyword={d.focusKeyword} onKeyword={keyword} suggestions={[]} locale={locale} onShow={p.onShowCheck} />
        <IndexLine state={seo.indexed} />
        <KeywordRankChart rank={seo.rank} />
        <SearchQueries page rows={seo.queries} keyword={d.focusKeyword} onKeyword={keyword} locale={locale} />
        <LinkSuggestions page pool={seo.linkPool} postId={seo.pageId ? -seo.pageId : null} locale={locale} body={d.body} tags={[]} keyword={d.focusKeyword} />
      </Section>
      <Section
        title={pt('Search and sharing')}
        aside={
          <span className="flex items-center gap-2">
            {p.onSuggest && <button type="button" onClick={p.onSuggest} className="flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-accent" title={pt('Suggest an introduction, search title and description, and focus keyword')}><WandSparkles className="size-3.5" />{pt('Suggest')}</button>}
            {langBadge}
          </span>
        }
      >
        <label className="grid gap-1.5">
          <span className={label}>{pt('Search title')}</span>
          <input value={d.seoTitle} maxLength={120} onChange={(e) => onDraft({ seoTitle: e.target.value })} placeholder={d.title || pt('If empty, the page’s title is used')} className={field} />
          <LengthMeter value={fullTitle.length} min={30} max={TITLE_MAX} hard={75} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Search description')}</span>
          <textarea value={d.seoDescription} maxLength={300} onChange={(e) => onDraft({ seoDescription: e.target.value })} placeholder={pt('If empty, the introduction is used, or the start of the text if there is none.')} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
          <LengthMeter value={desc.text.length} min={DESC_MIN} max={DESC_MAX} hard={200} />
        </label>
        <SocialPreview
          host={seo.host}
          crumbs={[...p.base.replace(/^\/|\/$/g, '').split('/').filter(Boolean), slug || '…']}
          serpTitle={fullTitle}
          socialTitle={d.seoTitle || d.title || pt('Untitled')}
          description={desc.text}
          cardUrl={seo.cardUrl}
          coverUrl={o.cover?.url ?? null}
          stale={seo.stale}
        />
        <div className="border-t pt-3">
          <Toggle text={pt('Hide from search engines')} hint={o.protect ? pt('Pages with a password are always hidden.') : o.seoNoindex ? pt('The page opens, but it is not indexed (noindex) and is left out of the sitemap.') : pt('The page is indexed and included in the sitemap.')} checked={o.seoNoindex || o.protect} disabled={o.protect} onChange={(seoNoindex) => onOptions({ seoNoindex })} />
        </div>
      </Section>
    </>
  );

  return (
    <div className="grid gap-3">
      <div className="sticky top-0 z-10 bg-background pb-1">
        <Segmented
          label={pt('Settings section')}
          className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
          value={p.tab}
          onChange={p.onTab}
          options={[
            { value: 'sayfa', label: pt('Page') },
            { value: 'yayin', label: pt('Publishing') },
            { value: 'seo', label: <>SEO{seo.report.stats.words > 0 && <span className="size-1.5 rounded-full" style={{ background: seo.report.score >= 80 ? 'var(--success)' : seo.report.score >= 50 ? 'var(--caution)' : 'var(--destructive)' }} />}</> },
          ]}
        />
      </div>
      {p.tab === 'yayin' ? publishTab : p.tab === 'seo' ? seoTab : pageTab}
      {p.languages.length > 1 && p.tab !== 'yayin' && <p className="px-1 text-xs text-muted-foreground">{pt('Text fields are for {locale}; the other settings apply to every language.', { locale: displayName(locale, panelLocale()) })}</p>}
    </div>
  );
}
