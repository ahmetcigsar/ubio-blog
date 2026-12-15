import { adm } from '../../../lib/admin-path';
import { useRef } from 'react';
import { Copy, CopyPlus, EyeOff, History, ImagePlus, Link2, Trash2, WandSparkles, X } from 'lucide-react';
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

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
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
  announce: boolean;
  /** E-bülten modülü etkin mi: pasifken "Abonelere duyur" gizlenir. */
  newsletter?: boolean;
  /** Haftalık özetin günü ve saati; yazılar tek tek duyuruluyorsa boş. */
  digest?: string | null;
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
  /** Yapay zekâ önerileri (özet, arama alanları, odak kelime, etiketler); anahtar yoksa yok. */
  onSuggest?: () => void;
  /** Gizli önizleme bağlantısı; yazı henüz kaydedilmediyse yoktur. */
  preview?: { token: string | null; slugs: Record<Locale, string>; live: boolean; onToggle: (on: boolean) => void };
  onDuplicate?: () => void;
  /** Duyuru e-postası: önizleme adresi ve deneme gönderimi (yazı kaydedildiyse). */
  announcement?: { previewUrl: (l: Locale) => string; onTest: (l: Locale) => void };
  onLocale: (l: Locale) => void;
  onPost: (patch: { status?: 'draft' | 'published'; publishedAt?: string; commentsOpen?: boolean; featured?: boolean; announce?: boolean; seoNoindex?: boolean; cover?: Cover | null; socialImage?: Cover | null }) => void;
  onDraft: (l: Locale, patch: Partial<Draft>) => void;
  onCoverFile: (f: File) => void;
  onCoverLibrary: () => void;
  /** Paylaşım kartı için kütüphaneden seçilen görsel. */
  socialImage: Cover | null;
  onSocialLibrary: () => void;
  onDelete?: () => void;
  onRevisions?: () => void;
  /** SEO analizi ve paylaşım kartı önizlemesi. */
  seo: { report: SeoReport; siteName: string; host: string; cardUrl: string | null; stale: boolean; titleTemplate: string; separator: string; linkPool: LinkTarget[]; postId: number | null; queries: SearchQuery[]; rank: KeywordRank | null; indexed: IndexState | null; changes: SeoChange[] };
}) {
  const { status, publishedAt, commentsOpen, featured, announce, seoNoindex, notified, cover, locale, languages, paths, drafts, tagPool, preview, onPost, onDraft } = props;
  const base = `${paths[locale]}/`;
  const d = drafts[locale];
  const picker = useRef<HTMLInputElement>(null);
  const slugShown = d.slugTouched ? d.slug : slugify(d.title) || d.slug;
  const tags = d.tags.split(',').map((t) => t.trim()).filter(Boolean);
  // Bu dilde kaydedilmiş metin yoksa önizleme bağlantısı ilk kaydedilmiş dildeki adrese gider.
  const previewLocale = preview ? [locale, ...languages.map((l) => l.code)].find((l) => preview.slugs[l]) : undefined;
  const previewSlug = preview && previewLocale ? preview.slugs[previewLocale]! : '';
  const previewUrl = preview?.token && previewLocale ? `${location.origin}${paths[previewLocale]}/${previewSlug}?onizleme=${preview.token}` : '';
  const copyPreview = async () => {
    try {
      await navigator.clipboard.writeText(previewUrl);
      toast.success('Bağlantı kopyalandı');
    } catch {
      toast.error('Kopyalanamadı; bağlantıyı elle seçip kopyalayın.');
    }
  };
  const future = (fromInputDate(publishedAt)?.getTime() ?? 0) > Date.now();
  const desc = effectiveDescription(d);
  const excerpt = desc.text;
  const shownTitle = d.seoTitle || d.title || 'Başlıksız';
  const fullSerpTitle = serpTitle({ seoTitle: d.seoTitle, title: d.title, siteName: props.seo.siteName, titleTemplate: props.seo.titleTemplate, separator: props.seo.separator });

  const publishTab = (
    <>
      <Section title="Yayın">
        {props.onUnpublish && (
          <div className="flex items-center justify-between gap-3 text-sm">
            {props.scheduledFor ? (
              <>
                <span className="grid">Zamanlandı<span className="text-xs text-muted-foreground">{props.scheduledFor} tarihinde yayımlanacak.</span></span>
                <Button variant="outline" size="sm" onClick={props.onUnpublish}><EyeOff />Zamanlamayı kaldır</Button>
              </>
            ) : (
              <>
                <span className="grid">Yayında<span className="text-xs text-muted-foreground">Taslağa alınca sitede görünmez; adresi korunur.</span></span>
                <Button variant="outline" size="sm" onClick={props.onUnpublish}><EyeOff />Yayından kaldır</Button>
              </>
            )}
          </div>
        )}
        <label className="grid gap-1.5">
          <span className={label}>Yayın tarihi</span>
          <input type="datetime-local" value={publishedAt} onChange={(e) => onPost({ publishedAt: e.target.value })} className={field} />
          <span className="text-xs text-muted-foreground">
            {future ? 'İleri bir tarih: yazı o zamana kadar gizli kalır.' : 'Boşsa yayımladığınız an yazılır.'}
          </span>
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          Yorumlara açık
          <Switch checked={commentsOpen} onCheckedChange={(v) => onPost({ commentsOpen: v })} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="grid">Öne çıkar<span className="text-xs text-muted-foreground">Yazı listesinin ve ana sayfanın başında durur.</span></span>
          <Switch checked={featured} onCheckedChange={(v) => onPost({ featured: v })} />
        </label>
        {props.newsletter !== false && (<>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="grid">Abonelere duyur<span className="text-xs text-muted-foreground">{notified ? 'Bu yazı abonelere duyuruldu.' : announce ? (props.digest ? `Haftalık özetle gider (${props.digest}).` : 'Yayımlandıktan 10–15 dakika sonra e-posta gider.') : 'Bu yazı için e-posta gönderilmez.'}</span></span>
          <Switch checked={announce} disabled={notified} onCheckedChange={(v) => onPost({ announce: v })} />
        </label>
        {announce && !notified && (
          <label className="grid gap-1.5 text-sm">
            <span className="text-[0.8125rem] font-medium text-muted-foreground">E-postaya kişisel not <span className="font-normal">(isteğe bağlı, {displayName(locale, 'tr')})</span></span>
            <textarea value={d.newsletterNote ?? ''} maxLength={500} rows={3} placeholder="Bu yazıyı neden yazdığınızı ya da kime göre olduğunu bir iki cümleyle anlatın."
              onChange={(e) => onDraft(locale, { newsletterNote: e.target.value })}
              className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
            <span className="text-xs text-muted-foreground">Duyuru e-postasında başlığın üstünde görünür; sitede yer almaz.</span>
          </label>
        )}
        {props.announcement && d.title.trim() && (
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a href={props.announcement.previewUrl(locale)} target="_blank" rel="noopener" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">E-postayı önizle</a>
            <button type="button" onClick={() => props.announcement!.onTest(locale)} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Bana deneme gönder</button>
            <span className="basis-full text-xs text-muted-foreground">Kaydedilmiş {displayName(locale, 'tr')} metinle hazırlanır.</span>
          </span>
        )}
        </>)}
      </Section>

      {preview && !preview.live && (
        <Section title="Önizleme bağlantısı">
          {previewUrl ? (
            <>
              <input readOnly value={previewUrl} onFocus={(e) => e.currentTarget.select()} className={cn(field, 'text-xs')} aria-label="Önizleme bağlantısı" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={copyPreview} className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-accent"><Copy className="size-3.5" /> Kopyala</button>
                <button type="button" onClick={() => preview.onToggle(false)} className="flex h-8 items-center rounded-md px-2.5 text-sm text-destructive hover:bg-destructive/10">Bağlantıyı kapat</button>
              </div>
              <span className="text-xs text-muted-foreground">Bu bağlantıyı bilen herkes yazıyı giriş yapmadan okuyabilir. Yazı yayımlanınca gerekmez; kapatırsanız eski bağlantı çalışmaz.</span>
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">Yayımlamadan önce birine okutmak için giriş gerektirmeyen gizli bir bağlantı oluşturun.{!previewSlug && ' Önce yazıyı kaydedin.'}</span>
              <button type="button" disabled={!previewSlug} onClick={() => preview.onToggle(true)} className="flex h-8 items-center gap-1.5 justify-self-start rounded-md border px-2.5 text-sm hover:bg-accent disabled:opacity-50"><Link2 className="size-3.5" /> Bağlantı oluştur</button>
            </>
          )}
        </Section>
      )}
      {props.onRevisions && (
        <button type="button" onClick={props.onRevisions} className="flex h-9 items-center justify-center gap-2 rounded-lg border text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <History className="size-4" /> Sürüm geçmişi
        </button>
      )}

      {props.onDuplicate && (
        <button type="button" onClick={props.onDuplicate} className="flex h-9 items-center justify-center gap-2 rounded-lg border text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <CopyPlus className="size-4" /> Taslak kopyasını oluştur
        </button>
      )}

      {props.onDelete && (
        <button type="button" onClick={props.onDelete} className="flex h-9 items-center justify-center gap-2 rounded-lg text-sm text-destructive hover:bg-destructive/10">
          <Trash2 className="size-4" /> Çöp kutusuna taşı
        </button>
      )}
    </>
  );
  const postTab = (
    <>
      <Section
        title="Ayrıntılar"
        aside={languages.length > 1 && <Segmented label="Dil" value={locale} onChange={props.onLocale} options={languages.map((l) => ({ value: l.code, label: l.code.toUpperCase() }))} />}
      >
        <label className="grid gap-1.5">
          <span className={label}>Adres</span>
          <div className="flex h-9 items-center overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25">
            <span className="shrink-0 border-r bg-muted px-2.5 text-xs leading-9 text-muted-foreground">{base}</span>
            <input
              value={slugShown}
              onChange={(e) => onDraft(locale, { slug: e.target.value, slugTouched: e.target.value !== '' })}
              placeholder="baslik-uretilir"
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none"
            />
          </div>
          <span className="text-xs text-muted-foreground">
            {d.slugTouched ? 'Elle belirlendi. Silerseniz başlıktan üretilir.' : 'Başlıktan üretiliyor.'}
            {status === 'published' && ' Yayındaki bir yazının adresini değiştirirseniz eski adres yenisine yönlendirilir.'}
          </span>
        </label>
        <div className="grid gap-1.5">
          <span className={label}>Etiketler</span>
          <TagInput key={locale} value={d.tags} onChange={(v) => onDraft(locale, { tags: v })} pool={tagPool[locale] ?? []} locale={locale} />
        </div>
        <label className="grid gap-1.5">
          <span className={label}>Seri</span>
          <input value={d.series} maxLength={80} list={`seriler-${locale}`} onChange={(e) => onDraft(locale, { series: e.target.value })} placeholder="Yok" className={field} />
          <datalist id={`seriler-${locale}`}>{(props.seriesPool[locale] ?? []).map((x) => <option key={x} value={x} />)}</datalist>
          <span className="text-xs text-muted-foreground">Aynı seri adını taşıyan yazılar sitede yayın sırasıyla birbirine bağlanır.</span>
        </label>
        <label className="grid gap-1.5">
          <span className="flex justify-between"><span className={label}>Özet</span><span className="tnum text-xs text-muted-foreground">{d.excerpt.length} / 400</span></span>
          <textarea value={d.excerpt} maxLength={400} onChange={(e) => onDraft(locale, { excerpt: e.target.value })} placeholder="Boşsa yazının başından alınır." className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} />
        </label>
      </Section>

      <Section title="Kapak görseli">
        {cover ? (
          <>
            <div className="group relative overflow-hidden rounded-lg border bg-muted">
              <img src={cover.url} alt="" className="aspect-[1.91/1] w-full object-cover" />
              <button type="button" onClick={() => onPost({ cover: null })} className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-black/60 text-white opacity-90 hover:opacity-100" aria-label="Kapak görselini kaldır">
                <X className="size-4" />
              </button>
            </div>
            <label className="grid gap-1.5">
              <span className={label}>Kısa açıklama (alt metin)</span>
              <input value={cover.alt} maxLength={200} onChange={(e) => onPost({ cover: { ...cover, alt: e.target.value } })} className={field} />
            </label>
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <button type="button" onClick={() => picker.current?.click()} className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Görseli değiştir</button>
              <button type="button" onClick={props.onCoverLibrary} className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Kütüphaneden seç</button>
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
              if (f) props.onCoverFile(f);
            }}
            className="grid aspect-[1.91/1] w-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground hover:border-ring hover:text-foreground"
          >
            <span className="grid justify-items-center gap-1.5"><ImagePlus className="size-5" />Görsel seçin ya da sürükleyin</span>
          </button>
        )}
        {!cover && <button type="button" onClick={props.onCoverLibrary} className="justify-self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Kütüphaneden seç</button>}
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) props.onCoverFile(f);
            e.target.value = '';
          }}
        />
      </Section>

      {props.outline && (
        <Section title="Anahat">
          {props.outline}
        </Section>
      )}
    </>
  );
  const seoTab = (
    <>
      <Section title="SEO analizi" aside={<span className="text-xs text-muted-foreground uppercase">{locale}</span>}>
        <SeoPanel report={props.seo.report} keyword={d.focusKeyword} onKeyword={(v) => onDraft(locale, { focusKeyword: v })} suggestions={tags} locale={locale} />
        <IndexLine state={props.seo.indexed} />
        <KeywordRankChart rank={props.seo.rank} marks={props.seo.changes.map((c) => c.day)} />
        <ChangeImpact changes={props.seo.changes} />
        <SearchQueries rows={props.seo.queries} keyword={d.focusKeyword} onKeyword={(v) => onDraft(locale, { focusKeyword: v })} locale={locale} />
        <LinkSuggestions pool={props.seo.linkPool} postId={props.seo.postId} locale={locale} body={d.body} tags={tags} keyword={d.focusKeyword} />
      </Section>

      <Section
        title="Arama ve paylaşım"
        aside={
          <span className="flex items-center gap-2">
            {props.onSuggest && (
              <button type="button" onClick={props.onSuggest} className="flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-accent" title="Özet, kısa yanıt, arama başlığı ve açıklaması, odak kelime ve etiket öner">
                <WandSparkles className="size-3.5" />Öner
              </button>
            )}
            <span className="text-xs text-muted-foreground uppercase">{locale}</span>
          </span>
        }
      >
        <label className="grid gap-1.5">
          <span className={label}>Arama başlığı</span>
          <input value={d.seoTitle} maxLength={120} onChange={(e) => onDraft(locale, { seoTitle: e.target.value })} placeholder={d.title || 'Boşsa yazının başlığı kullanılır'} className={field} />
          <LengthMeter value={fullSerpTitle.length} min={30} max={TITLE_MAX} hard={75} />
          {props.seo.report.stats.titlePixels !== null && (
            <span className="text-[0.7rem] text-muted-foreground">Şablon: {props.seo.titleTemplate} (<a href={adm('/seo?section=titles')} className="underline underline-offset-2">SEO → Başlıklar</a>) · yaklaşık {props.seo.report.stats.titlePixels} / 580 piksel</span>
          )}
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Arama açıklaması</span>
          <textarea value={d.seoDescription} maxLength={300} onChange={(e) => onDraft(locale, { seoDescription: e.target.value })} placeholder="Boşsa özet, o da boşsa yazının başı kullanılır." className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
          <LengthMeter value={excerpt.length} min={DESC_MIN} max={DESC_MAX} hard={200} />
          {desc.source !== 'seo' && <span className="text-[0.7rem] text-muted-foreground">Şu an {desc.source === 'excerpt' ? 'özet' : 'yazının başı'} kullanılıyor.</span>}
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Kısa yanıt</span>
          <textarea value={d.summary ?? ''} maxLength={600} onChange={(e) => onDraft(locale, { summary: e.target.value })} placeholder="Yazının sorusuna iki üç cümlelik doğrudan yanıt: önce sonuç, sonra önemli bir ayrıntı." className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
          <LengthMeter value={(d.summary ?? '').length} min={120} max={450} hard={600} />
          <span className="text-[0.7rem] text-muted-foreground">ChatGPT, Claude, Perplexity gibi asistanlar için: yazının Markdown sürümünün ve llms-full.txt’nin başına, şemaya da özet (abstract) olarak girer. Sitede gösterilmesi <a href={adm('/seo?section=ai#okunabilirlik')} className="underline underline-offset-2">SEO → Yapay zekâ</a>’dan açılır.</span>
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
          <summary className="cursor-pointer text-[0.8125rem] font-medium text-muted-foreground">Paylaşım kartı (Facebook, X, LinkedIn)</summary>
          <div className="mt-3 grid gap-3">
            <label className="grid gap-1.5">
              <span className={label}>Paylaşım başlığı</span>
              <input value={d.socialTitle} maxLength={120} onChange={(e) => onDraft(locale, { socialTitle: e.target.value })} placeholder={shownTitle} className={field} />
              <LengthMeter value={(d.socialTitle || shownTitle).length} min={20} max={70} hard={95} />
            </label>
            <label className="grid gap-1.5">
              <span className={label}>Paylaşım açıklaması</span>
              <textarea value={d.socialDescription} maxLength={300} onChange={(e) => onDraft(locale, { socialDescription: e.target.value })} placeholder={excerpt} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
              <LengthMeter value={(d.socialDescription || excerpt).length} min={50} max={200} hard={300} />
            </label>
            <div className="grid gap-1.5">
              <span className={label}>Paylaşım görseli</span>
              <div className="flex items-center gap-2">
                {props.socialImage && <img src={props.socialImage.url} alt="" className="h-10 w-[4.75rem] rounded border object-cover" />}
                <button type="button" onClick={props.onSocialLibrary} className="h-8 rounded-md border px-2.5 text-xs hover:bg-accent">{props.socialImage ? 'Değiştir' : 'Kütüphaneden seç'}</button>
                {props.socialImage && <button type="button" onClick={() => onPost({ socialImage: null })} className="h-8 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">Kaldır</button>}
              </div>
              <span className="text-[0.7rem] text-muted-foreground">Boşsa paylaşım kartı kapaktan ve başlıktan kendiliğinden üretilir. Önerilen boyut 1200 × 630.</span>
            </div>
            <span className="text-[0.7rem] text-muted-foreground">Boş alanlar arama başlığını ve açıklamasını kullanır. Başlık ve açıklama dile göre, görsel bütün dillerde aynıdır.</span>
          </div>
        </details>
        <label className="flex items-center justify-between gap-3 border-t pt-3 text-sm">
          <span className="grid">Arama motorlarında gösterme<span className="text-xs text-muted-foreground">{seoNoindex ? 'Yazı açılır ama dizine girmez (noindex) ve site haritasında yer almaz.' : 'Yazı dizine girer ve site haritasında yer alır.'}</span></span>
          <Switch checked={seoNoindex} onCheckedChange={(v) => onPost({ seoNoindex: v })} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Canonical adres</span>
          <input value={d.canonicalUrl} maxLength={500} onChange={(e) => onDraft(locale, { canonicalUrl: e.target.value })} placeholder="Boşsa yazının kendi adresi" inputMode="url" spellCheck={false} className={field} />
          <span className="text-[0.7rem] text-muted-foreground">Yazı önce başka bir yerde yayımlandıysa oranın tam adresini yazın; arama motorları asıl sayfa olarak orayı gösterir.</span>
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
          label="Ayar bölümü"
          className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
          value={props.tab}
          onChange={props.onTab}
          options={[
            { value: 'yazi', label: 'Yazı' },
            { value: 'yayin', label: 'Yayın' },
            { value: 'seo', label: <>SEO{props.seo.report.stats.words > 0 && <span className="size-1.5 rounded-full" style={{ background: props.seo.report.score >= 80 ? 'var(--read)' : props.seo.report.score >= 50 ? 'var(--caution)' : 'var(--destructive)' }} />}</> },
          ]}
        />
      </div>
      {props.tab === 'yayin' ? publishTab : props.tab === 'seo' ? seoTab : postTab}
    </div>
  );
}
