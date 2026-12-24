import type { Share } from '@/lib/server/outbox';
import { panelLocale, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { useRef, useState } from 'react';
import { api } from '@/components/admin/api';
import { Copy, CopyPlus, EyeOff, History, ImagePlus, Link2, Plus, Trash2, WandSparkles, X } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { toast } from 'sonner';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';
import { slugify } from '@/lib/format';
import type { Draft } from './MarkdownPane';
import { ChangeImpact, IndexLine, KeywordRankChart, LengthMeter, LinkSuggestions, SearchQueries, SeoPanel, type IndexState, type KeywordRank, type LinkTarget, type SearchQuery, type SeoChange } from './SeoPanel';
import { SocialPreview } from './SocialPreview';
import { TagInput } from './TagInput';
import { fromInputDate } from '@/lib/format';
import { DESC_MAX, DESC_MIN, effectiveDescription, serpTitle, TITLE_MAX, type SeoReport } from '@/lib/seo-analysis';
import { displayName, type Locale } from '@/lib/locale';
import type { AdminLanguage } from '../LocaleTabs';

export type { Locale };
export interface Cover { id: string; url: string; alt: string }

export const field = 'h-9 w-full rounded-md border border-field bg-control px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60';
export const label = 'text-ui font-medium text-muted-foreground';

/** Kategori seçimi; listede olmayan kategori buradan da açılır (Yazılar → Kategoriler'e gitmeden). Adresi ve
 *  diğer dillerdeki adı sonra Kategoriler sayfasından düzenlenir. */
function CategoryField({ value, onChange, initial }: { value: number | null; onChange: (id: number | null) => void; initial: { id: number; title: string }[] }) {
  const [options, setOptions] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    const title = name.trim();
    if (!title || busy) return;
    setBusy(true);
    try {
      const json = await api<{ id: number; categories: { id: number; title: string }[] }>('/api/admin/post-category', { method: 'POST', json: { title } }, pt('The category could not be saved.'));
      setOptions(json.categories.map((c) => ({ id: c.id, title: c.title })));
      onChange(json.id);
      setAdding(false);
      setName('');
      toast.success(pt('Category created: {title}', { title }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-1.5">
      <label htmlFor="yazi-kategori" className={label}>{pt('Category')}</label>
      {adding ? (
        <div className="flex gap-1.5">
          <input
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void create();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setAdding(false);
              }
            }}
            placeholder={pt('Category name')}
            aria-label={pt('New category name')}
            className={field}
          />
          <Button size="sm" className="h-9" onClick={() => void create()} disabled={busy || !name.trim()}>{pt('Add')}</Button>
          <Button size="sm" variant="ghost" className="h-9" onClick={() => setAdding(false)}>{pt('Cancel')}</Button>
        </div>
      ) : (
        <select
          id="yazi-kategori"
          value={value ? String(value) : ''}
          onChange={(e) => (e.target.value === 'yeni' ? setAdding(true) : onChange(Number(e.target.value) || null))}
          className={cn(field, 'pe-8')}
        >
          <option value="">{pt('No category')}</option>
          {options.map((c) => <option key={c.id} value={String(c.id)}>{c.title}</option>)}
          <option value="yeni">{pt('+ New category…')}</option>
        </select>
      )}
      <span className="text-xs text-muted-foreground">
        {options.length ? pt('The same in every language.') : pt('No categories yet. Choose “+ New category…” to create one.')}
      </span>
    </div>
  );
}

export function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-tile">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      <div className="grid gap-3.5">{children}</div>
    </section>
  );
}

/** Kapak görseli: yükleme, bırakma, kütüphane ve alt metin (yazı ve sayfa düzenleyicisinde ortak). */
export function CoverSection({ cover, onChange, onFile, onLibrary }: { cover: Cover | null; onChange: (c: Cover | null) => void; onFile: (f: File) => void; onLibrary: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <Section title={pt('Cover image')}>
      {cover ? (
        <>
          <div className="group relative overflow-hidden rounded-lg border bg-muted">
            <img src={cover.url} alt="" className="aspect-[1.91/1] w-full object-cover" />
            <button type="button" onClick={() => onChange(null)} className="absolute top-2 end-2 grid size-7 place-items-center rounded-full bg-black/60 text-white opacity-90 hover:opacity-100" aria-label={pt('Remove cover image')}>
              <X className="size-4" />
            </button>
          </div>
          <label className="grid gap-1.5">
            <span className={label}>{pt('Short description (alt text)')}</span>
            <input value={cover.alt} maxLength={200} onChange={(e) => onChange({ ...cover, alt: e.target.value })} className={field} />
          </label>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <button type="button" onClick={() => picker.current?.click()} className="dokun text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{pt('Replace image')}</button>
            <button type="button" onClick={onLibrary} className="dokun text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{pt('Choose from the library')}</button>
          </span>
        </>
      ) : (
        <button
          type="button"
          onClick={() => picker.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
            if (f) onFile(f);
          }}
          className="grid aspect-[1.91/1] w-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground hover:border-ring hover:text-foreground"
        >
          <span className="grid justify-items-center gap-1.5"><ImagePlus className="size-5" />{pt('Choose or drop an image')}</span>
        </button>
      )}
      {!cover && <button type="button" onClick={onLibrary} className="dokun justify-self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{pt('Choose from the library')}</button>}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </Section>
  );
}

export type SettingsTab = 'yazi' | 'yayin' | 'seo';

export function Settings(props: {
  /** Panelde açık bölüm. */
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  status: 'draft' | 'published';
  /** Yazı yayındaysa: onay sorup taslağa alır. */
  onUnpublish?: () => void;
  /** Kayıtlı yazı ileri bir tarihe zamanlanmış (henüz sitede değil). */
  scheduledFor?: string;
  publishedAt: string;
  commentsOpen: boolean;
  featured: boolean;
  /** Yazının kategorisi ve seçilebilecek kategoriler (bütün dillerde aynı). */
  categoryId: number | null;
  categories: { id: number; title: string }[];
  /** İnceleme bölümü (Reviews modülü açıkken): "Bu bir inceleme" anahtarı ve alanları. */
  review?: React.ReactNode;
  announce: boolean;
  /** E-bülten modülü etkin mi: pasifken "Abonelere duyur" gizlenir. */
  newsletter?: boolean;
  /** Haftalık özetin günü ve saati; yazılar tek tek duyuruluyorsa boş. */
  digest?: string | null;
  /** Bağlı sosyal ağlar ve bu yazının paylaşımları. */
  networks: string[];
  syndicate: boolean;
  shares: Share[];
  /** SEO: yazı dizine girmesin. */
  seoNoindex: boolean;
  /** Abonelere duyuruldu: anahtar artık bir şey değiştirmez. */
  notified: boolean;
  cover: Cover | null;
  locale: Locale;
  /** Sitenin dilleri (panel sırası, varsayılan dil ilk). */
  languages: AdminLanguage[];
  /** Dil başına yazıların adresi: /yazilar · /en/posts */
  paths: Record<Locale, string>;
  drafts: Record<Locale, Draft>;
  /** Sitedeki etiketler, dil başına: öneri olarak gösterilir. */
  tagPool: Record<Locale, string[]>;
  /** Kullanılan seri adları, dil başına. */
  seriesPool: Record<Locale, string[]>;
  /** Anahat ve yazı bilgileri (düzenleyicideki metinden). */
  outline?: React.ReactNode;
  /** SEO bulgusunun metindeki yerine gider (bkz. SeoPanel). */
  onShowCheck?: (check: string) => (() => void) | null;
  /** Yapay zekâ önerileri (özet, arama alanları, odak kelime, etiketler); anahtar yoksa yok. */
  onSuggest?: () => void;
  /** Gizli önizleme bağlantısı; yazı henüz kaydedilmediyse yoktur. */
  preview?: { origin: string; token: string | null; slugs: Record<Locale, string>; live: boolean; onToggle: (on: boolean) => void };
  onDuplicate?: () => void;
  /** Duyuru e-postası: önizleme adresi ve deneme gönderimi (yazı kaydedildiyse). */
  announcement?: { previewUrl: (l: Locale) => string; onTest: (l: Locale) => void };
  onLocale: (l: Locale) => void;
  onPost: (patch: { status?: 'draft' | 'published'; publishedAt?: string; commentsOpen?: boolean; featured?: boolean; categoryId?: number | null; wordGoal?: number | null; announce?: boolean; syndicate?: boolean; seoNoindex?: boolean; cover?: Cover | null; socialImage?: Cover | null }) => void;
  onDraft: (l: Locale, patch: Partial<Draft>) => void;
  onCoverFile: (f: File) => void;
  onCoverLibrary: () => void;
  /** Paylaşım kartı için kütüphaneden seçilen görsel. */
  socialImage: Cover | null;
  onSocialLibrary: () => void;
  onDelete?: () => void;
  onRevisions?: () => void;
  /** Önizleme bağlantısından bırakılan notlar (bkz. DraftNotes). */
  notes?: React.ReactNode;
  /** SEO analizi ve paylaşım kartı önizlemesi. */
  seo: { report: SeoReport; siteName: string; host: string; cardUrl: string | null; stale: boolean; titleTemplate: string; separator: string; linkPool: LinkTarget[]; postId: number | null; queries: SearchQuery[]; rank: KeywordRank | null; indexed: IndexState | null; changes: SeoChange[] };
}) {
  const { status, publishedAt, commentsOpen, featured, announce, seoNoindex, notified, cover, locale, languages, paths, drafts, tagPool, preview, onPost, onDraft } = props;
  const base = `${paths[locale]}/`;
  const d = drafts[locale];
  const slugShown = d.slugTouched ? d.slug : slugify(d.title) || d.slug;
  const tags = d.tags.split(',').map((t) => t.trim()).filter(Boolean);
  // Bu dilde kaydedilmiş metin yoksa önizleme bağlantısı ilk kaydedilmiş dildeki adrese gider.
  const previewLocale = preview ? [locale, ...languages.map((l) => l.code)].find((l) => preview.slugs[l]) : undefined;
  const previewSlug = preview && previewLocale ? preview.slugs[previewLocale]! : '';
  const previewUrl = preview?.token && previewLocale ? `${preview.origin}${paths[previewLocale]}/${previewSlug}?onizleme=${preview.token}` : '';
  const copyPreview = async () => {
    try {
      await navigator.clipboard.writeText(previewUrl);
      toast.success(pt('Link copied'));
    } catch {
      toast.error(pt('Could not copy; select the link and copy it by hand.'));
    }
  };
  const future = (fromInputDate(publishedAt)?.getTime() ?? 0) > Date.now();
  const desc = effectiveDescription(d);
  const excerpt = desc.text;
  const shownTitle = d.seoTitle || d.title || pt('Untitled');
  const fullSerpTitle = serpTitle({ seoTitle: d.seoTitle, title: d.title, siteName: props.seo.siteName, titleTemplate: props.seo.titleTemplate, separator: props.seo.separator });

  const publishTab = (
    <>
      <Section title={pt('Publishing')}>
        {props.onUnpublish && (
          <div className="flex items-center justify-between gap-3 text-sm">
            {props.scheduledFor ? (
              <>
                <span className="grid"><Rich text={pt('Scheduled<0>Will be published on {scheduledFor}.</0>', { scheduledFor: props.scheduledFor })} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
                <Button variant="outline" size="sm" onClick={props.onUnpublish}><EyeOff />{pt('Remove schedule')}</Button>
              </>
            ) : (
              <>
                <span className="grid"><Rich text={pt('Published<0>If you move it to drafts, it leaves the site; its address is kept.</0>')} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
                <Button variant="outline" size="sm" onClick={props.onUnpublish}><EyeOff />{pt('Unpublish')}</Button>
              </>
            )}
          </div>
        )}
        <label className="grid gap-1.5">
          <span className={label}>{pt('Publish date')}</span>
          <input type="datetime-local" value={publishedAt} onChange={(e) => onPost({ publishedAt: e.target.value })} className={field} />
          <span className="text-xs text-muted-foreground">
            {future ? pt('A future date: the post stays hidden until then.') : pt('If empty, the moment you publish is used.')}
          </span>
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          {pt('Open to comments')}
          <Switch checked={commentsOpen} onCheckedChange={(v) => onPost({ commentsOpen: v })} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="grid"><Rich text={pt('Featured<0>Stays at the top of the post list and the home page.</0>')} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
          <Switch checked={featured} onCheckedChange={(v) => onPost({ featured: v })} />
        </label>
        {props.newsletter !== false && (<>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="grid"><Rich text={pt('Announce to subscribers<0>{v1}</0>', { v1: notified ? pt('This post was announced to subscribers.') : announce ? (props.digest ? pt('Goes out with the digest ({digest}).', { digest: props.digest }) : pt('An email goes out 10–15 minutes after publishing.')) : pt('No email is sent for this post.') })} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
          <Switch checked={announce} disabled={notified} onCheckedChange={(v) => onPost({ announce: v })} />
        </label>
        {announce && !notified && (
          <label className="grid gap-1.5 text-sm">
            <span className="text-ui font-medium text-muted-foreground"><Rich text={pt('Personal note in the email <0>(optional, {locale})</0>', { locale: displayName(locale, panelLocale()) })} tags={[<span className="font-normal" />]} /></span>
            <textarea value={d.newsletterNote ?? ''} maxLength={500} rows={3} placeholder={pt('Say in a sentence or two why you wrote this post or who it is for.')}
              onChange={(e) => onDraft(locale, { newsletterNote: e.target.value })}
              className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
            <span className="text-xs text-muted-foreground">{pt('Shown above the title in the announcement email; it does not appear on the site.')}</span>
          </label>
        )}
        {props.announcement && d.title.trim() && (
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a href={props.announcement.previewUrl(locale)} target="_blank" rel="noopener" className="dokun text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{pt('Preview the email')}</a>
            <button type="button" onClick={() => props.announcement!.onTest(locale)} className="dokun text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{pt('Send me a test')}</button>
            <span className="basis-full text-xs text-muted-foreground">{pt('Made from the saved {locale} text.', { locale: displayName(locale, panelLocale()) })}</span>
          </span>
        )}
        </>)}
        {(props.networks.length > 0 || props.shares.length > 0) && (
          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="grid"><Rich text={pt('Share on {networks}<0>{v1}</0>', { networks: props.networks.join(', ') || props.shares.map((x) => x.network).join(', '), v1: props.syndicate ? pt('The title, excerpt and link are posted about 10 minutes after publishing.') : pt('Nothing is posted for this post.') })} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
            <Switch checked={props.syndicate} disabled={!props.networks.length} onCheckedChange={(v) => onPost({ syndicate: v })} />
          </label>
        )}
        {props.shares.length > 0 && (
          <ul className="grid gap-1 text-xs text-muted-foreground">
            {props.shares.map((x) => (
              <li key={x.network}>
                {x.url ? <a href={x.url} target="_blank" rel="noopener" className="underline-offset-4 hover:text-foreground hover:underline">{pt('Shared on {network}', { network: x.network })}</a>
                  : x.state === 'failed' ? <span className="text-destructive">{pt('Could not be shared on {network}: {error} Switch sharing off and on again to retry.', { network: x.network, error: x.error ?? '' })}</span>
                  : pt('{network}: waiting to be sent', { network: x.network })}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {preview && !preview.live && (
        <Section title={pt('Preview link')}>
          {previewUrl ? (
            <>
              <input readOnly value={previewUrl} onFocus={(e) => e.currentTarget.select()} className={cn(field, 'text-xs')} aria-label={pt('Preview link')} />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={copyPreview} className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-accent"><Copy className="size-3.5" /> {pt('Copy')}</button>
                <button type="button" onClick={() => preview.onToggle(false)} className="flex h-8 items-center rounded-md px-2.5 text-sm text-destructive hover:bg-destructive/10">{pt('Turn off link')}</button>
              </div>
              <span className="text-xs text-muted-foreground">{pt('Anyone with this link can read the post without signing in. It is not needed once the post is published; if you turn it off, the old link stops working.')}</span>
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">{pt('Create a secret link that needs no sign-in, so someone can read the post before you publish it.{v1}', { v1: !previewSlug && pt(' Save the post first.') })}</span>
              <button type="button" disabled={!previewSlug} onClick={() => preview.onToggle(true)} className="flex h-8 items-center gap-1.5 justify-self-start rounded-md border px-2.5 text-sm hover:bg-accent disabled:opacity-50"><Link2 className="size-3.5" /> {pt('Create link')}</button>
            </>
          )}
        </Section>
      )}
      {props.notes && <Section title={pt('Notes on the draft')}>{props.notes}</Section>}
      {props.onRevisions && (
        <button type="button" onClick={props.onRevisions} className="flex h-9 items-center justify-center gap-2 rounded-lg border text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <History className="size-4" /> {pt('Version history')}
        </button>
      )}

      {props.onDuplicate && (
        <button type="button" onClick={props.onDuplicate} className="flex h-9 items-center justify-center gap-2 rounded-lg border text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <CopyPlus className="size-4" /> {pt('Create a draft copy')}
        </button>
      )}

      {props.onDelete && (
        <button type="button" onClick={props.onDelete} className="flex h-9 items-center justify-center gap-2 rounded-lg text-sm text-destructive hover:bg-destructive/10">
          <Trash2 className="size-4" /> {pt('Move to the trash')}
        </button>
      )}
    </>
  );
  const postTab = (
    <>
      {props.review}
      <Section
        title={pt('Details')}
        aside={languages.length > 1 && <Segmented label={pt('Language')} value={locale} onChange={props.onLocale} options={languages.map((l) => ({ value: l.code, label: l.code.toUpperCase() }))} />}
      >
        <label className="grid gap-1.5">
          <span className={label}>{pt('Address')}</span>
          <div className="adres flex h-9 items-center overflow-hidden rounded-md border border-field bg-control focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/60">
            <span className="shrink-0 border-e bg-muted px-2.5 text-xs leading-9 text-muted-foreground">{base}</span>
            <input
              value={slugShown}
              onChange={(e) => onDraft(locale, { slug: e.target.value, slugTouched: e.target.value !== '' })}
              placeholder={pt('generated-from-the-title')}
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none"
            />
          </div>
          <span className="text-xs text-muted-foreground">
            {d.slugTouched ? pt('Set by hand. Clear it to generate it from the title.') : pt('Generated from the title.')}
            {status === 'published' && pt(' If you change the address of a published post, the old one redirects to it.')}
          </span>
        </label>
        <CategoryField value={props.categoryId} onChange={(categoryId) => onPost({ categoryId })} initial={props.categories} />
        <div className="grid gap-1.5">
          <span className={label}>{pt('Tags')}</span>
          <TagInput key={locale} value={d.tags} onChange={(v) => onDraft(locale, { tags: v })} pool={tagPool[locale] ?? []} locale={locale} />
        </div>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Series')}</span>
          <input value={d.series} maxLength={80} list={`seriler-${locale}`} onChange={(e) => onDraft(locale, { series: e.target.value })} placeholder={pt('None')} className={field} />
          <datalist id={`seriler-${locale}`}>{(props.seriesPool[locale] ?? []).map((x) => <option key={x} value={x} />)}</datalist>
          <span className="text-xs text-muted-foreground">{pt('Posts with the same series name are linked to each other on the site in publishing order.')}</span>
        </label>
        <label className="grid gap-1.5">
          <span className="flex justify-between"><span className={label}>{pt('Excerpt')}</span><span className="tnum text-xs text-muted-foreground">{d.excerpt.length} / 400</span></span>
          <textarea value={d.excerpt} maxLength={400} onChange={(e) => onDraft(locale, { excerpt: e.target.value })} placeholder={pt('If empty, the start of the post is used.')} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} />
        </label>
      </Section>

      <CoverSection cover={cover} onChange={(cover) => onPost({ cover })} onFile={props.onCoverFile} onLibrary={props.onCoverLibrary} />

      {props.outline && (
        <Section title={pt('Outline')}>
          {props.outline}
        </Section>
      )}
    </>
  );
  const seoTab = (
    <>
      <Section title={pt('SEO analysis')} aside={<span className="text-xs text-muted-foreground uppercase">{locale}</span>}>
        <SeoPanel report={props.seo.report} keyword={d.focusKeyword} onKeyword={(v) => onDraft(locale, { focusKeyword: v })} suggestions={tags} locale={locale} onShow={props.onShowCheck} />
        <IndexLine state={props.seo.indexed} />
        <KeywordRankChart rank={props.seo.rank} marks={props.seo.changes.map((c) => c.day)} />
        <ChangeImpact changes={props.seo.changes} />
        <SearchQueries rows={props.seo.queries} keyword={d.focusKeyword} onKeyword={(v) => onDraft(locale, { focusKeyword: v })} locale={locale} />
        <LinkSuggestions pool={props.seo.linkPool} postId={props.seo.postId} locale={locale} body={d.body} tags={tags} keyword={d.focusKeyword} />
      </Section>

      <Section
        title={pt('Search and sharing')}
        aside={
          <span className="flex items-center gap-2">
            {props.onSuggest && (
              <button type="button" onClick={props.onSuggest} className="flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-accent" title={pt('Suggest an excerpt, short answer, search title and description, focus keyword and tags')}>
                <WandSparkles className="size-3.5" />{pt('Suggest')}
              </button>
            )}
            <span className="text-xs text-muted-foreground uppercase">{locale}</span>
          </span>
        }
      >
        <label className="grid gap-1.5">
          <span className={label}>{pt('Search title')}</span>
          <input value={d.seoTitle} maxLength={120} onChange={(e) => onDraft(locale, { seoTitle: e.target.value })} placeholder={d.title || pt('If empty, the post’s title is used')} className={field} />
          <LengthMeter value={fullSerpTitle.length} min={30} max={TITLE_MAX} hard={75} />
          {props.seo.report.stats.titlePixels !== null && (
            <span className="text-2xs text-muted-foreground"><Rich text={pt('Template: {titleTemplate} (<0>SEO → Titles</0>) · about {titlePixels} / 580 pixels', { titleTemplate: props.seo.titleTemplate, titlePixels: props.seo.report.stats.titlePixels })} tags={[<a href={adm('/seo?section=titles')} className="underline underline-offset-2" />]} /></span>
          )}
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Search description')}</span>
          <textarea value={d.seoDescription} maxLength={300} onChange={(e) => onDraft(locale, { seoDescription: e.target.value })} placeholder={pt('If empty, the excerpt is used, or the start of the post if there is none.')} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
          <LengthMeter value={excerpt.length} min={DESC_MIN} max={DESC_MAX} hard={200} />
          {desc.source !== 'seo' && <span className="text-2xs text-muted-foreground">{pt('Currently using the {v1}.', { v1: desc.source === 'excerpt' ? pt('excerpt') : pt('start of the post') })}</span>}
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Short answer')}</span>
          <textarea value={d.summary ?? ''} maxLength={600} onChange={(e) => onDraft(locale, { summary: e.target.value })} placeholder={pt('A direct answer of two or three sentences to the post’s question: first the conclusion, then one important detail.')} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
          <LengthMeter value={(d.summary ?? '').length} min={120} max={450} hard={600} />
          <span className="text-2xs text-muted-foreground"><Rich text={pt('For assistants such as ChatGPT, Claude and Perplexity: it goes at the top of the post’s Markdown version and llms-full.txt, and into the schema as the abstract. Showing it on the site is switched on under <0>SEO → AI</0>.')} tags={[<a href={adm('/seo?section=ai#okunabilirlik')} className="underline underline-offset-2" />]} /></span>
        </label>
        <SocialPreview
          host={props.seo.host}
          crumbs={[...base.replace(/^\/|\/$/g, '').split('/'), slugShown || '…']}
          serpTitle={fullSerpTitle}
          socialTitle={d.socialTitle || shownTitle}
          description={excerpt}
          socialDescription={d.socialDescription}
          cardUrl={props.socialImage?.url ?? props.seo.cardUrl}
          coverUrl={cover?.url ?? null}
          stale={props.seo.stale}
        />
        <details className="rounded-lg border px-3 py-2.5" open={Boolean(d.socialTitle || d.socialDescription || props.socialImage)}>
          <summary className="cursor-pointer text-ui font-medium text-muted-foreground pointer-coarse:py-2.5">{pt('Share card (Facebook, X, LinkedIn)')}</summary>
          <div className="mt-3 grid gap-3">
            <label className="grid gap-1.5">
              <span className={label}>{pt('Share title')}</span>
              <input value={d.socialTitle} maxLength={120} onChange={(e) => onDraft(locale, { socialTitle: e.target.value })} placeholder={shownTitle} className={field} />
              <LengthMeter value={(d.socialTitle || shownTitle).length} min={20} max={70} hard={95} />
            </label>
            <label className="grid gap-1.5">
              <span className={label}>{pt('Share description')}</span>
              <textarea value={d.socialDescription} maxLength={300} onChange={(e) => onDraft(locale, { socialDescription: e.target.value })} placeholder={excerpt} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
              <LengthMeter value={(d.socialDescription || excerpt).length} min={50} max={200} hard={300} />
            </label>
            <div className="grid gap-1.5">
              <span className={label}>{pt('Share image')}</span>
              <div className="flex items-center gap-2">
                {props.socialImage && <img src={props.socialImage.url} alt="" className="h-10 w-[4.75rem] rounded-sm border object-cover" />}
                <button type="button" onClick={props.onSocialLibrary} className="h-8 rounded-md border px-2.5 text-xs hover:bg-accent">{props.socialImage ? pt('Replace') : pt('Choose from the library')}</button>
                {props.socialImage && <button type="button" onClick={() => onPost({ socialImage: null })} className="h-8 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">{pt('Remove')}</button>}
              </div>
              <span className="text-2xs text-muted-foreground">{pt('If empty, the share card is made from the cover and the title. Recommended size 1200 × 630.')}</span>
            </div>
            <span className="text-2xs text-muted-foreground">{pt('Empty fields use the search title and description. The title and description are per language; the image is the same in all languages.')}</span>
          </div>
        </details>
        <label className="flex items-center justify-between gap-3 border-t pt-3 text-sm">
          <span className="grid"><Rich text={pt('Hide from search engines<0>{v1}</0>', { v1: seoNoindex ? pt('The post opens, but it is not indexed (noindex) and is left out of the sitemap.') : pt('The post is indexed and included in the sitemap.') })} tags={[<span className="text-xs text-muted-foreground" />]} /></span>
          <Switch checked={seoNoindex} onCheckedChange={(v) => onPost({ seoNoindex: v })} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Canonical address')}</span>
          <input dir="ltr" value={d.canonicalUrl} maxLength={500} onChange={(e) => onDraft(locale, { canonicalUrl: e.target.value })} placeholder={pt('If empty, the post’s own address')} inputMode="url" spellCheck={false} className={field} />
          <span className="text-2xs text-muted-foreground">{pt('If the post was first published somewhere else, enter its full address there; search engines show that page as the original.')}</span>
        </label>
      </Section>
    </>
  );

  return (
    <div className="grid gap-3">
      {/* Panel üç bölüme ayrılır: yazarken en çok gerekenler (etiket, özet, kapak) "Yazı"da, yayın ayarları ve
          yazı işlemleri "Yayın"da, arama ve paylaşım "SEO"da. Son seçilen bölüm hatırlanır. */}
      <div className="sticky top-0 z-10 bg-background pb-1">
        <Segmented
          label={pt('Settings section')}
          className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
          value={props.tab}
          onChange={props.onTab}
          options={[
            { value: 'yazi', label: pt('Post') },
            { value: 'yayin', label: pt('Publishing') },
            { value: 'seo', label: <>SEO{props.seo.report.stats.words > 0 && <span className="size-1.5 rounded-full" style={{ background: props.seo.report.score >= 80 ? 'var(--success)' : props.seo.report.score >= 50 ? 'var(--caution)' : 'var(--destructive)' }} />}</> },
          ]}
        />
      </div>
      {props.tab === 'yayin' ? publishTab : props.tab === 'seo' ? seoTab : postTab}
    </div>
  );
}
