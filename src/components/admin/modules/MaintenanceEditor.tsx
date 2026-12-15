import { defaultLocale } from '@/lib/locale';
import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { timeZone } from '../../../lib/time';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Copy, Eye, ExternalLink, Gauge, Link2, Loader2, Monitor, Power, RefreshCw, RotateCcw, Smartphone, X } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { toast } from 'sonner';
import { api } from '@/components/admin/api';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { Switch } from '@/components/admin/ui/switch';
import { accentTones, inputToUntil, MAINTENANCE_ACCENTS, MAINTENANCE_LIMITS, MAINTENANCE_TEMPLATES, safeCtaUrl, untilToInput, type MaintenancePage, type MaintenanceTemplate } from '@/lib/maintenance';
import { arrowKey, cn } from '@/lib/utils';

export interface MaintenanceProps {
  languages: AdminLanguage[];
  page: MaintenancePage;
  /** Dile göre kayıtlı başlık, not ve düğme yazısı (yedeksiz: boşsa sitenin varsayılan metni kullanılır). */
  texts: Record<string, Texts>;
  /** Boş alanların yerine geçen varsayılan metinler (yer tutucu). */
  defaults: Record<string, Texts>;
  /** Önizleme bağlantısı; kapalıysa null. */
  link: string | null;
  /** Bakıma girilen an (ISO); site bakımda değilse null. */
  since: string | null;
}

/** Modül sayfasından gelenler: bakımın açık/kapalı durumu ve onu değiştiren işlem (modül anahtarı). */
interface Control { enabled: boolean; busy: boolean; onToggle: (on: boolean) => Promise<void> }

type Texts = { head: string; text: string; cta: string };
const EMPTY: Texts = { head: '', text: '', cta: '' };

const CARD = 'overflow-hidden rounded-2xl border bg-card shadow-tile';
const FIELD = 'w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const LABEL = 'text-[0.8125rem] font-medium text-muted-foreground';

const TABS = [
  { key: 'content', get label() { return pt('Content'); } },
  { key: 'design', get label() { return pt('Design'); } },
  { key: 'time', get label() { return pt('Time'); } },
  { key: 'share', get label() { return pt('Share ##verb'); } },
] as const;
type Tab = (typeof TABS)[number]['key'];

const when = (iso: string) => new Intl.DateTimeFormat(panelTag(), { timeZone: timeZone(), weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
/** "1 gün 2 saat", "3 saat 20 dakika", "12 dakika" */
function remaining(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), min = m % 60;
  if (d) return pt('{d} {d|day|days}{v2}', { d, v2: h ? ` ${pt('{n} {n|hour|hours}', { n: h })}` : '' });
  if (h) return `${pt('{n} {n|hour|hours}', { n: h })}${min ? ` ${pt('{n} {n|minute|minutes}', { n: min })}` : ''}`;
  return pt('{n} {n|minute|minutes}', { n: min });
}

/** Bakım modu sayfası. Üstte sitenin durumu ve tek ana eylem (bakımı başlat / bitir); altta sekmeli düzenleyici
 *  (İçerik, Tasarım, Zaman, Paylaş) ve canlı önizleme. Düzenleyicideki değişiklikler "Kaydet" ile yayına girer;
 *  başlatma, bitirme ve önizleme bağlantısı hemen uygulanır. Telefonda önizleme kaydetme çubuğundaki düğmeyle açılır. */
export default function MaintenanceEditor({ languages, page: initialPage, texts: initialTexts, defaults, link, since: initialSince, enabled, busy, onToggle }: MaintenanceProps & Control) {
  const [page, setPage] = useState(initialPage);
  const [texts, setTexts] = useState(initialTexts);
  const [saved, setSaved] = useState(() => ({ page: initialPage, texts: initialTexts }));
  const [since, setSince] = useState(initialSince);
  const [tab, setTab] = useState<Tab>('content');
  const [lang, setLang] = useState(languages[0]?.code ?? defaultLocale());
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop');
  const [saving, setSaving] = useState(false);
  const [confirmStart, setConfirmStart] = useState(false);
  const [mobilePreview, setMobilePreview] = useState(false);
  // Önizlemenin ölçülen ağırlığı: sayfa + indirdiği dosyalar (yazı tipi, profil görseli).
  const [weight, setWeight] = useState<{ bytes: number; requests: number } | null>(null);
  const dirty = JSON.stringify({ page, texts }) !== JSON.stringify(saved);
  const current = { ...EMPTY, ...texts[lang] };
  const language = languages.find((l) => l.code === lang);

  // Önizleme adresleri yazarken her tuşta değil, yazma durunca tazelenir.
  const draft = useDebounced({ page, head: current.head, text: current.text, cta: current.cta, locale: lang }, 450);
  const src = (template?: MaintenanceTemplate) => adm(`/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ ...draft, page: { ...draft.page, ...(template ? { template } : {}) } }))}`);

  const setText = (key: keyof Texts, value: string) => setTexts((t) => ({ ...t, [lang]: { ...EMPTY, ...t[lang], [key]: value } }));
  const set = (change: Partial<MaintenancePage>) => setPage((p) => ({ ...p, ...change }));
  const tones = accentTones(page);
  // Adres yazılmış ama kabul edilmiyorsa (https://, http:// ya da mailto: değil) uyarılır; kayıtta boşaltılırdı.
  const badUrl = page.ctaUrl.trim() !== '' && !safeCtaUrl(page.ctaUrl);

  const save = async () => {
    setSaving(true);
    try {
      const json = await api<{ page: MaintenancePage }>('/api/admin/maintenance', { method: 'POST', json: { page, texts } }, pt('The maintenance page could not be saved.'));
      setPage(json.page);
      setSaved({ page: json.page, texts });
      toast.success(pt('Maintenance page saved'));
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const discard = () => {
    setPage(saved.page);
    setTexts(saved.texts);
  };
  // Başlatırken kaydedilmemiş değişiklikler de kaydedilir: ziyaretçi ekranda gördüğünüzü görür.
  const start = async () => {
    if (dirty && !(await save())) return;
    await onToggle(true);
    setSince(new Date().toISOString());
    setConfirmStart(false);
  };
  const stop = async () => {
    await onToggle(false);
    setSince(null);
  };

  // Kaydedilmemiş değişiklikle sayfadan çıkılırken uyarılır.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const minDate = useMemo(() => untilToInput(new Date().toISOString()), []);
  const needsTime = !page.until;
  const toTime = <button type="button" onClick={() => setTab('time')} className="font-medium text-foreground underline underline-offset-2">{pt('Time')}</button>;

  const preview = (
    <>
      {device === 'desktop' ? (
        <div className="relative aspect-[16/10] overflow-hidden rounded-lg border bg-background shadow-sm">
          <Frame src={src()} width={1280} height={800} title={pt('Maintenance page preview')} live onMeasure={setWeight} />
        </div>
      ) : (
        <div className="mx-auto w-[min(100%,17rem)] rounded-[2.2rem] border-[6px] border-foreground/85 bg-foreground/85 shadow-lg">
          <div className="relative aspect-[390/844] overflow-hidden rounded-[1.8rem] bg-background">
            <Frame src={src()} width={390} height={844} title={pt('Maintenance page phone preview')} live onMeasure={setWeight} />
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="grid gap-4">
      <StatusCard enabled={enabled} busy={busy} page={saved.page} since={since} onStart={() => setConfirmStart(true)} onStop={stop} onSetTime={() => setTab('time')} />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid gap-4">
          <Tabs value={tab} onChange={setTab} />

          {tab === 'content' && (
            <div role="tabpanel" id="panel-content" aria-labelledby="tab-content" className="grid gap-4">
              <Section title={pt('Text')} aside={<LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(code) => Boolean(texts[code]?.head || texts[code]?.text)} />}>
                <div className="grid gap-4 px-4 pb-4 sm:px-5">
                  <label className="grid gap-1.5">
                    <span className={LABEL}>{pt('Title')}</span>
                    <input value={current.head} maxLength={MAINTENANCE_LIMITS.head} onChange={(e) => setText('head', e.target.value)} placeholder={defaults[lang]?.head} lang={lang} dir={language?.dir} className={cn(FIELD, 'h-10 sm:h-9')} />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={LABEL}>{pt('Note to visitors')}</span>
                      <span className="tnum text-xs text-muted-foreground">{current.text.length}/{MAINTENANCE_LIMITS.text}</span>
                    </span>
                    <textarea value={current.text} maxLength={MAINTENANCE_LIMITS.text} rows={3} onChange={(e) => setText('text', e.target.value)} placeholder={defaults[lang]?.text} lang={lang} dir={language?.dir} className={cn(FIELD, 'resize-y py-2 leading-relaxed')} />
                  </label>
                  <p className="text-xs text-muted-foreground">{pt('A field left empty shows the text in its placeholder.')}</p>
                </div>
              </Section>

              <Section title={pt('Button')}>
                <div className="grid gap-3 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:px-5">
                  <label className="grid gap-1.5">
                    <span className={LABEL}>{pt('Label{v1}', { v1: languages.length > 1 ? ` (${language?.name ?? lang})` : '' })}</span>
                    <input value={current.cta} maxLength={MAINTENANCE_LIMITS.cta} onChange={(e) => setText('cta', e.target.value)} placeholder={pt('Follow on Instagram')} lang={lang} dir={language?.dir} className={cn(FIELD, 'h-10 sm:h-9')} />
                  </label>
                  <label className="grid gap-1.5">
                    <span className={LABEL}>{pt('Address')}</span>
                    <input value={page.ctaUrl} maxLength={MAINTENANCE_LIMITS.url} onChange={(e) => set({ ctaUrl: e.target.value })} placeholder={pt('https://… or mailto:…')} inputMode="url" spellCheck={false} aria-invalid={badUrl || undefined} className={cn(FIELD, 'h-10 sm:h-9')} />
                  </label>
                  <p className={cn('text-xs sm:col-span-2', badUrl ? 'text-destructive' : 'text-muted-foreground')}>
                    {badUrl ? pt('The address must start with https://, http:// or mailto:.') : pt('Optional. When both are filled in, a button appears under the title; the label is set per language, the address is shared.')}
                  </p>
                </div>
              </Section>

              <Section title={pt('Shown on the page')}>
                <ul className="divide-y border-t">
                  <Toggle label={pt('Your name')} hint={pt('Name and profile picture; when off, the page does not say who you are.')} checked={page.showName} onChange={(v) => set({ showName: v })} />
                  <Toggle label={pt('Profile picture')} hint={pt('When off, the picture is not downloaded and your initial is shown instead.')} checked={page.avatar} disabled={!page.showName} onChange={(v) => set({ avatar: v })} />
                  <Toggle label={pt('Countdown')} hint={needsTime ? <>{pt('Shown once an estimated return is set:')} {toTime}</> : pt('Days, hours, minutes and seconds left.')} checked={page.showCountdown} onChange={(v) => set({ showCountdown: v })} />
                  <Toggle label={pt('Progress')} hint={needsTime ? <>{pt('Shown once an estimated return is set:')} {toTime}</> : pt('How much of the maintenance has passed, from its start to the estimated return.')} checked={page.showProgress} onChange={(v) => set({ showProgress: v })} />
                  <Toggle label={pt('Estimated return time')} hint={needsTime ? <>{pt('Shown once an estimated return is set:')} {toTime}</> : pt('When the site will open (day and time).')} checked={page.showBack} onChange={(v) => set({ showBack: v })} />
                  <Toggle label={pt('Social accounts')} hint={pt('The accounts from Links are listed in the template’s own style.')} checked={page.socials} onChange={(v) => set({ socials: v })} />
                </ul>
              </Section>
            </div>
          )}

          {tab === 'design' && (
            <div role="tabpanel" id="panel-design" aria-labelledby="tab-design" className="grid gap-4">
              <Section title={pt('Template')}>
                <div className="grid grid-cols-3 gap-2.5 px-4 pb-4 sm:px-5" role="radiogroup" aria-label={pt('Template')}>
                  {MAINTENANCE_TEMPLATES.map((t) => {
                    const on = page.template === t.key;
                    return (
                      <button key={t.key} type="button" role="radio" aria-checked={on} onClick={() => set({ template: t.key })}
                        className={cn('group grid gap-2 rounded-xl border p-1.5 text-start transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', on ? 'border-ring bg-accent ring-1 ring-ring' : 'hover:bg-accent/60')}>
                        <span className="relative block aspect-[16/10] overflow-hidden rounded-lg border bg-muted">
                          <Frame src={src(t.key)} width={1280} height={800} title={pt('{label} template', { label: t.label })} />
                        </span>
                        <span className="px-1 pb-0.5">
                          <span className="block text-sm font-semibold">{t.label}</span>
                          <span className="hidden text-xs text-muted-foreground sm:block">{t.text}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <TemplateOptions page={page} set={set} />
              </Section>

              <Section title={pt('Colour and type')}>
                <div className="grid gap-4 px-4 pb-4 sm:px-5">
                  {page.template === 'matrix' ? (
                    <p className="text-xs text-muted-foreground">{pt('The Matrix template always runs in matrix green on black; the accent colour and colour scheme are not used in this template.')}</p>
                  ) : (
                    <>
                      <div className="grid gap-1.5">
                        <span className={LABEL}>{pt('Accent colour')}</span>
                        <Segmented label={pt('Accent colour')} value={page.accent} onChange={(accent) => set({ accent })} className="justify-self-start" options={[
                          ...MAINTENANCE_ACCENTS.map((a) => ({
                            value: a.key as MaintenancePage['accent'],
                            label: <><span className="size-2.5 rounded-full bg-[var(--l)] dark:bg-[var(--d)]" style={{ '--l': a.light, '--d': a.dark } as React.CSSProperties} aria-hidden="true" />{a.label}</>,
                          })),
                          { value: 'custom', label: <><span className="size-2.5 rounded-full" style={{ background: page.customColor }} aria-hidden="true" />{pt('Custom')}</> },
                        ]} />
                        {page.accent === 'custom' && (
                          <div className="mt-1 grid gap-2">
                            <div className="flex items-center gap-2">
                              <input type="color" value={page.customColor} onChange={(e) => set({ customColor: e.target.value })} aria-label={pt('Custom colour')} className="h-9 w-12 cursor-pointer rounded-md border border-input bg-card p-1" />
                              <input value={page.customColor} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && set({ customColor: e.target.value })} maxLength={7} spellCheck={false} aria-label={pt('Custom colour code')} className={cn(FIELD, 'h-9 w-28 font-mono uppercase')} />
                            </div>
                            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: tones.light }} aria-hidden="true" />{pt('{light} in the light scheme', { light: tones.light })}</span>
                              <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: tones.dark }} aria-hidden="true" />{pt('{dark} in the dark scheme', { dark: tones.dark })}</span>
                              {(tones.light !== page.customColor.toLowerCase() || tones.dark !== page.customColor.toLowerCase()) && <span>{pt('The shade was adjusted to stay readable.')}</span>}
                            </p>
                          </div>
                        )}
                      </div>
                      <div className="grid gap-1.5">
                        <span className={LABEL}>{pt('Colour scheme')}</span>
                        <Segmented label={pt('Colour scheme')} value={page.scheme} onChange={(scheme) => set({ scheme })} className="justify-self-start" options={[
                          { value: 'auto', label: pt('Visitor’s system') }, { value: 'light', label: pt('Light') }, { value: 'dark', label: pt('Dark') },
                        ]} />
                      </div>
                    </>
                  )}
                  <div className="grid gap-1.5">
                    <span className={LABEL}>{pt('Typeface')}</span>
                    <Segmented label={pt('Typeface')} value={page.font} onChange={(font) => set({ font })} className="justify-self-start" options={[
                      { value: 'system', label: pt('The device’s font') }, { value: 'site', label: pt('The site’s font') },
                    ]} />
                    <span className="text-xs text-muted-foreground">{pt('The device’s font downloads no file, so the page opens at once. The site’s font (Mona Sans) adds about 100 KB.')}</span>
                  </div>
                </div>
              </Section>
            </div>
          )}

          {tab === 'time' && (
            <div role="tabpanel" id="panel-time" aria-labelledby="tab-time" className="grid gap-4">
              <Section title={pt('Estimated return')}>
                <div className="grid gap-3 px-4 pb-1 sm:px-5">
                  <div className="flex items-center gap-2">
                    <input type="datetime-local" value={untilToInput(page.until)} min={minDate} onChange={(e) => set({ until: inputToUntil(e.target.value) })} aria-label={pt('Estimated return')} className={cn(FIELD, 'h-10 sm:h-9 sm:max-w-64')} />
                    {page.until && (
                      <Button variant="ghost" size="icon" onClick={() => set({ until: '', autoOpen: false })} aria-label={pt('Remove the estimated return')}><X /></Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{pt('In the site’s time zone. If set, the page can show a countdown, progress and the return time, and search engines are told to come back at that time.')}</p>
                </div>
                <ul className="mt-2 divide-y border-t">
                  <Toggle label={pt('Open the site automatically when time is up')} hint={pt('Pages of visitors who are waiting also refresh within a few seconds.')} checked={page.autoOpen} disabled={!page.until} onChange={(v) => set({ autoOpen: v })} />
                </ul>
              </Section>
            </div>
          )}

          {tab === 'share' && (
            <div role="tabpanel" id="panel-share" aria-labelledby="tab-share" className="grid gap-4">
              <PreviewLink initial={link} />
            </div>
          )}

          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border bg-card/90 px-4 py-2.5 shadow-tile backdrop-blur sm:px-5 lg:bottom-3" role="region" aria-label={pt('Save')}>
            <span className={cn('me-auto flex items-center gap-2 text-[0.8125rem]', dirty ? 'text-foreground' : 'text-muted-foreground')} aria-live="polite">
              <span className={cn('size-2 rounded-full', dirty ? 'bg-caution' : 'bg-read')} aria-hidden="true" />
              {dirty ? pt('Unsaved changes') : pt('All changes saved')}
            </span>
            <Button variant="ghost" onClick={() => setMobilePreview(true)} className="h-10 lg:hidden"><Eye />{pt('Preview ##verb')}</Button>
            {dirty && <Button variant="ghost" onClick={discard} disabled={saving} className="h-10 sm:h-9"><RotateCcw />{pt('Undo')}</Button>}
            <Button onClick={save} disabled={!dirty || saving} className="h-10 sm:h-9">
              {saving && <Loader2 className="animate-spin" />}{pt('Save')}
            </Button>
          </div>
        </div>

        <section className={cn(CARD, 'hidden lg:sticky lg:top-[4.5rem] lg:block')} aria-label={pt('Preview')}>
          <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
            <h2 className="text-sm font-semibold">{pt('Preview')}</h2>
            <div className="flex items-center gap-2">
              <Segmented label={pt('Screen')} value={device} onChange={setDevice} options={[
                { value: 'desktop', label: <><Monitor className="size-3.5" />{pt('Desktop')}</> },
                { value: 'phone', label: <><Smartphone className="size-3.5" />{pt('Phone')}</> },
              ]} />
              <a href={src()} target="_blank" rel="noopener" className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={pt('Open the preview in a new tab')} title={pt('Open in a new tab')}>
                <ExternalLink className="size-4" />
              </a>
            </div>
          </div>
          <div className="border-t bg-muted/40 p-3 sm:p-4">{preview}</div>
          <p className="flex items-center gap-2 border-t px-4 py-3 text-[0.8125rem] text-muted-foreground sm:px-5" aria-live="polite">
            <Gauge className="size-4 shrink-0" />
            {weight ? (
              <span><Rich text={pt('Page weight <0>{bytes}</0> · {requests} {requests|request|requests}', { bytes: formatKb(weight.bytes), requests: weight.requests })} tags={[<b className="tnum font-semibold text-foreground" />]} /></span>
            ) : (
              <span>{pt('Measuring page weight…')}</span>
            )}
          </p>
        </section>
      </div>

      {/* Telefonda önizleme: kaydetme çubuğundaki düğmeyle tam ekranda. */}
      <Dialog open={mobilePreview} onOpenChange={setMobilePreview}>
        <DialogContent className="max-h-[92dvh] w-[min(94vw,24rem)] gap-3 overflow-y-auto p-4">
          <DialogTitle className="text-base">{pt('Preview')}</DialogTitle>
          <DialogDescription className="sr-only">{pt('How the maintenance page looks on a phone, with unsaved changes.')}</DialogDescription>
          <div className="relative mx-auto aspect-[390/844] w-full max-w-[18rem] overflow-hidden rounded-2xl border bg-background">
            {mobilePreview && <Frame src={src()} width={390} height={844} title={pt('Maintenance page phone preview')} live />}
          </div>
          <a href={src()} target="_blank" rel="noopener" className="inline-flex items-center justify-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
            <ExternalLink className="size-3.5" />{pt('Open in a new tab')}
          </a>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmStart} onOpenChange={setConfirmStart}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Start maintenance?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {pt('Visitors will see the {v1} maintenance page instead of the site. You keep seeing the site while signed in. {v2}', { v1: MAINTENANCE_TEMPLATES.find((t) => t.key === page.template)?.label.toLocaleLowerCase(panelTag()), v2: dirty && pt(' Your unsaved changes will be saved too.') })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={busy || saving} onClick={(e) => { e.preventDefault(); void start(); }}>
              {(busy || saving) && <Loader2 className="animate-spin" />}{dirty ? pt('Save and start') : pt('Start maintenance')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Sitenin durumu ve tek ana eylem. Kayıtlı ayarları gösterir (ziyaretçinin şu an gördüğü). */
function StatusCard({ enabled, busy, page, since, onStart, onStop, onSetTime }: { enabled: boolean; busy: boolean; page: MaintenancePage; since: string | null; onStart: () => void; onStop: () => void; onSetTime: () => void }) {
  // Kalan süre dakikada bir tazelenir.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const until = page.until ? Date.parse(page.until) : null;
  const template = MAINTENANCE_TEMPLATES.find((t) => t.key === page.template)?.label ?? '';
  const facts: ReactNode[] = [];
  if (enabled && since) facts.push(<><Rich text={pt('Started: <0>{since}</0>', { since: when(since) })} tags={[<b className="font-medium text-foreground" />]} /></>);
  if (until) facts.push(until > now ? <><Rich text={pt('Estimated return: <0>{until}</0> (in {v2}{v3})', { until: when(page.until), v2: remaining(until - now), v3: page.autoOpen ? pt(', the site opens automatically') : '' })} tags={[<b className="font-medium text-foreground" />]} /></> : <><Rich text={pt('The estimated return has passed: <0>{until}</0>', { until: when(page.until) })} tags={[<b className="font-medium text-foreground" />]} /></>);
  else facts.push(<>{pt('No estimated return.')} <button type="button" onClick={onSetTime} className="font-medium text-foreground underline underline-offset-2">{pt('Add a time')}</button></>);
  facts.push(<><Rich text={pt('Template: <0>{template}</0>', { template })} tags={[<b className="font-medium text-foreground" />]} /></>);

  return (
    <section className={cn('rounded-2xl border p-4 shadow-tile sm:p-5', enabled ? 'border-caution/40 bg-caution/10' : 'bg-card')} aria-labelledby="bakim-durum">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl', enabled ? 'bg-caution text-white dark:text-black' : 'bg-read/15 text-read')} aria-hidden="true">
          <Power className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="bakim-durum" className="text-lg font-semibold tracking-tight">{enabled ? pt('The site is in maintenance') : pt('The site is open')}</h2>
          <p className="text-[0.8125rem] text-muted-foreground">
            {enabled ? pt('Visitors see the maintenance page; while signed in you see the site as usual.') : pt('Visitors see the site as usual. Once you start maintenance they will see the page you prepare below.')}
          </p>
        </div>
        <Button variant={enabled ? 'outline' : 'default'} disabled={busy} onClick={enabled ? onStop : onStart} className="h-10 w-full sm:w-auto">
          {busy && <Loader2 className="animate-spin" />}{enabled ? pt('End maintenance') : pt('Start maintenance')}
        </Button>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-current/10 pt-3 text-[0.8125rem] text-muted-foreground">
        {facts.map((f, i) => <li key={i}>{f}</li>)}
      </ul>
    </section>
  );
}

/** Düzenleyicinin sekmeleri: ok tuşlarıyla gezilir, seçili sekme tek sekme durağıdır. */
function Tabs({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.key === value);
    const step = arrowKey(e.key) === 'ArrowRight' ? 1 : arrowKey(e.key) === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length]!;
    onChange(next.key);
    list.current?.querySelector<HTMLButtonElement>(`#tab-${next.key}`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label={pt('Maintenance page settings')} onKeyDown={onKey} className="grid grid-cols-4 gap-1 rounded-xl border bg-card p-1 shadow-tile">
      {TABS.map((t) => (
        <button key={t.key} id={`tab-${t.key}`} type="button" role="tab" aria-selected={value === t.key} aria-controls={`panel-${t.key}`} tabIndex={value === t.key ? 0 : -1} onClick={() => onChange(t.key)}
          className={cn('h-10 rounded-lg text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:h-9', value === t.key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

const formatKb = (bytes: number) => `${(bytes / 1024).toLocaleString(panelTag(), { maximumFractionDigits: 1 })} KB`;

/** Çerçevedeki sayfanın ağırlığı (sıkıştırmadan önce): belge ve indirdiği dosyalar. Aynı kökenden olduğu için okunabilir. */
function measure(frame: HTMLIFrameElement) {
  try {
    const p = frame.contentWindow!.performance;
    const size = (e: PerformanceResourceTiming) => e.encodedBodySize || e.decodedBodySize || e.transferSize || 0;
    const doc = p.getEntriesByType('navigation')[0] as PerformanceResourceTiming | undefined;
    const files = p.getEntriesByType('resource') as PerformanceResourceTiming[];
    return { bytes: (doc ? size(doc) : 0) + files.reduce((n, e) => n + size(e), 0), requests: 1 + files.length };
  } catch {
    return null;
  }
}

/** Seçili şablona özel ayarlar: şablon kartlarının altında, yalnızca o şablonunkiler. */
function TemplateOptions({ page, set }: { page: MaintenancePage; set: (change: Partial<MaintenancePage>) => void }) {
  const row = 'grid gap-1.5';
  return (
    <div className="grid gap-4 border-t px-4 py-4 sm:px-5">
      {page.template === 'minimal' && (
        <div className={row}>
          <span className={LABEL}>{pt('Title')}</span>
          <Segmented label={pt('Title size')} value={page.minimalHead} onChange={(minimalHead) => set({ minimalHead })} className="justify-self-start" options={[
            { value: 'normal', label: pt('Normal') }, { value: 'large', label: pt('Large, like a poster') },
          ]} />
        </div>
      )}
      {page.template === 'maximal' && (
        <div className={row}>
          <span className={LABEL}>{pt('Giant figure')}</span>
          <Segmented label={pt('Giant figure')} value={page.maximalGhost} onChange={(maximalGhost) => set({ maximalGhost })} className="justify-self-start" options={[
            { value: 'hours', label: pt('Hours left') }, { value: 'initial', label: pt('Your initial') }, { value: 'text', label: pt('Your own text') },
          ]} />
          {page.maximalGhost === 'text' && (
            <input value={page.maximalGhostText} maxLength={MAINTENANCE_LIMITS.ghost} onChange={(e) => set({ maximalGhostText: e.target.value })} placeholder="v2" aria-label={pt('Text of the giant figure')} className={cn(FIELD, 'h-10 w-28 sm:h-9')} />
          )}
          <span className="text-xs text-muted-foreground">
            {page.maximalGhost === 'hours' ? pt('Hours left until the estimated return; your initial is shown when the countdown is off.') : page.maximalGhost === 'text' ? pt('At most {ghost} {ghost|character|characters}; your initial is shown if left empty.', { ghost: MAINTENANCE_LIMITS.ghost }) : pt('The first letter of your name.')}
          </span>
        </div>
      )}
      {page.template === 'matrix' && (
        <>
          <div className={row}>
            <span className={LABEL}>{pt('Falling characters')}</span>
            <Segmented label={pt('Falling characters')} value={page.matrixChars} onChange={(matrixChars) => set({ matrixChars })} className="justify-self-start" options={[
              { value: 'katakana', label: pt('The film’s characters') }, { value: 'binary', label: '0 ve 1' }, { value: 'text', label: pt('Your own text') },
            ]} />
            {page.matrixChars === 'text' && (
              <input value={page.matrixText} maxLength={MAINTENANCE_LIMITS.matrix} onChange={(e) => set({ matrixText: e.target.value })} placeholder={pt('example.com')} aria-label={pt('Falling text')} className={cn(FIELD, 'h-10 sm:h-9 sm:max-w-64')} />
            )}
            {page.matrixChars === 'text' && (
              <span className="text-xs text-muted-foreground">{pt('The columns carry your text from top to bottom as you wrote it; the characters do not change, so it stays readable. If left empty, the film’s characters fall.')}</span>
            )}
          </div>
          <div className={row}>
            <span className={LABEL}>{pt('Speed')}</span>
            <Segmented label={pt('Speed')} value={page.matrixSpeed} onChange={(matrixSpeed) => set({ matrixSpeed })} className="justify-self-start" options={[
              { value: 'slow', label: pt('Slow') }, { value: 'normal', label: pt('Normal') }, { value: 'fast', label: pt('Fast') },
            ]} />
          </div>
        </>
      )}
    </div>
  );
}

/** Bakım sürerken siteyi gösteren gizli bağlantı. Kaydet'i beklemez: oluşturma, yenileme ve kapatma hemen geçerlidir. */
function PreviewLink({ initial }: { initial: string | null }) {
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'renew' | 'off' | null>(null);

  const change = async (on: boolean, done: string) => {
    setBusy(true);
    try {
      const json = await api<{ url: string | null }>('/api/admin/maintenance-link', { method: 'POST', json: { on } }, pt('The link could not be changed.'));
      setUrl(json.url);
      toast.success(done);
      setConfirm(null);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url!);
      toast.success(pt('Link copied'));
    } catch {
      toast.error(pt('Could not copy; select the link and copy it by hand.'));
    }
  };

  return (
    <Section title={pt('Preview link')}>
      <div className="grid gap-3 px-4 pb-4 sm:px-5">
        {url ? (
          <>
            <div className="flex items-center gap-2">
              <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={pt('Preview link')} className={cn(FIELD, 'h-10 min-w-0 flex-1 font-mono text-xs text-muted-foreground sm:h-9')} />
              <Button onClick={copy} className="h-10 sm:h-9"><Copy />{pt('Copy')}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm('renew')}><RefreshCw />{pt('Renew')}</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm('off')} className="text-destructive hover:text-destructive"><X />{pt('Close')}</Button>
            </div>
          </>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => change(true, pt('Preview link created'))} className="h-10 justify-self-start sm:h-9">
            {busy ? <Loader2 className="animate-spin" /> : <Link2 />}{pt('Create link')}
          </Button>
        )}
        <p className="text-xs text-muted-foreground">{pt('Anyone who opens the link sees the site as usual for 7 days during maintenance; search engines and other visitors keep seeing the maintenance page.')}</p>
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={(v) => !v && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'renew' ? pt('Renew the link?') : pt('Turn the link off?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'renew'
                ? pt('A new link is created. The old one stops working, and everyone who used it sees the maintenance page again.')
                : pt('The link stops working, and everyone who used it sees the maintenance page again. You can create a new link whenever you like.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant={confirm === 'off' ? 'destructive' : 'default'} disabled={busy}
              onClick={(e) => { e.preventDefault(); void (confirm === 'renew' ? change(true, pt('Link renewed')) : change(false, pt('Link turned off'))); }}>
              {confirm === 'renew' ? pt('Renew') : pt('Close')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3 sm:px-5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint: ReactNode; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <li>
      <label className={cn('flex items-center gap-4 px-4 py-3.5 sm:px-5', disabled && 'opacity-60')}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{label}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
        </span>
        <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
      </label>
    </li>
  );
}

/** Sayfayı gerçek boyutunda (örn. 1280×800) çizip kutuya sığacak kadar küçülten çerçeve. `live` değilse tıklanamaz (şablon kartları). */
function Frame({ src, width, height, title, live, onMeasure }: { src: string; width: number; height: number; title: string; live?: boolean; onMeasure?: (w: { bytes: number; requests: number } | null) => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e!.contentRect.width / width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <span ref={box} className="absolute inset-0 block">
      {scale > 0 && (
        <iframe
          src={src}
          title={title}
          loading="lazy"
          tabIndex={live ? undefined : -1}
          aria-hidden={live ? undefined : true}
          onLoad={onMeasure ? (e) => onMeasure(measure(e.currentTarget)) : undefined}
          className={cn('absolute top-0 start-0 origin-top-left border-0', !live && 'pointer-events-none')}
          style={{ width, height, transform: `scale(${scale})` }}
        />
      )}
    </span>
  );
}

function useDebounced<T>(value: T, ms: number) {
  const key = JSON.stringify(value);
  const [out, setOut] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ms]);
  return out;
}
