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
import { cn } from '@/lib/utils';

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
  { key: 'content', label: 'İçerik' },
  { key: 'design', label: 'Tasarım' },
  { key: 'time', label: 'Zaman' },
  { key: 'share', label: 'Paylaş' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const when = (iso: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: timeZone(), weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
/** "1 gün 2 saat", "3 saat 20 dakika", "12 dakika" */
function remaining(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), min = m % 60;
  if (d) return `${d} gün${h ? ` ${h} saat` : ''}`;
  if (h) return `${h} saat${min ? ` ${min} dakika` : ''}`;
  return `${min} dakika`;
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
  const [lang, setLang] = useState(languages[0]?.code ?? 'tr');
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
      const json = await api<{ page: MaintenancePage }>('/api/admin/maintenance', { method: 'POST', json: { page, texts } }, 'Bakım sayfası kaydedilemedi.');
      setPage(json.page);
      setSaved({ page: json.page, texts });
      toast.success('Bakım sayfası kaydedildi');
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
  const toTime = <button type="button" onClick={() => setTab('time')} className="font-medium text-foreground underline underline-offset-2">Zaman</button>;

  const preview = (
    <>
      {device === 'desktop' ? (
        <div className="relative aspect-[16/10] overflow-hidden rounded-lg border bg-background shadow-sm">
          <Frame src={src()} width={1280} height={800} title="Bakım sayfası önizlemesi" live onMeasure={setWeight} />
        </div>
      ) : (
        <div className="mx-auto w-[min(100%,17rem)] rounded-[2.2rem] border-[6px] border-foreground/85 bg-foreground/85 shadow-lg">
          <div className="relative aspect-[390/844] overflow-hidden rounded-[1.8rem] bg-background">
            <Frame src={src()} width={390} height={844} title="Bakım sayfası telefon önizlemesi" live onMeasure={setWeight} />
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
              <Section title="Metin" aside={<LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(code) => Boolean(texts[code]?.head || texts[code]?.text)} />}>
                <div className="grid gap-4 px-4 pb-4 sm:px-5">
                  <label className="grid gap-1.5">
                    <span className={LABEL}>Başlık</span>
                    <input value={current.head} maxLength={MAINTENANCE_LIMITS.head} onChange={(e) => setText('head', e.target.value)} placeholder={defaults[lang]?.head} lang={lang} dir={language?.dir} className={cn(FIELD, 'h-10 sm:h-9')} />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={LABEL}>Ziyaretçiye not</span>
                      <span className="tnum text-xs text-muted-foreground">{current.text.length}/{MAINTENANCE_LIMITS.text}</span>
                    </span>
                    <textarea value={current.text} maxLength={MAINTENANCE_LIMITS.text} rows={3} onChange={(e) => setText('text', e.target.value)} placeholder={defaults[lang]?.text} lang={lang} dir={language?.dir} className={cn(FIELD, 'resize-y py-2 leading-relaxed')} />
                  </label>
                  <p className="text-xs text-muted-foreground">Boş bırakılan alanda yer tutucudaki metin görünür.</p>
                </div>
              </Section>

              <Section title="Düğme">
                <div className="grid gap-3 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:px-5">
                  <label className="grid gap-1.5">
                    <span className={LABEL}>Yazısı{languages.length > 1 ? ` (${language?.name ?? lang})` : ''}</span>
                    <input value={current.cta} maxLength={MAINTENANCE_LIMITS.cta} onChange={(e) => setText('cta', e.target.value)} placeholder="Instagram'da takip et" lang={lang} dir={language?.dir} className={cn(FIELD, 'h-10 sm:h-9')} />
                  </label>
                  <label className="grid gap-1.5">
                    <span className={LABEL}>Adresi</span>
                    <input value={page.ctaUrl} maxLength={MAINTENANCE_LIMITS.url} onChange={(e) => set({ ctaUrl: e.target.value })} placeholder="https://… ya da mailto:…" inputMode="url" spellCheck={false} aria-invalid={badUrl || undefined} className={cn(FIELD, 'h-10 sm:h-9')} />
                  </label>
                  <p className={cn('text-xs sm:col-span-2', badUrl ? 'text-destructive' : 'text-muted-foreground')}>
                    {badUrl ? 'Adres https://, http:// ya da mailto: ile başlamalı.' : 'İsteğe bağlı. İkisi de doluysa başlığın altında bir düğme görünür; yazı her dil için ayrı, adres ortak.'}
                  </p>
                </div>
              </Section>

              <Section title="Sayfada görünenler">
                <ul className="divide-y border-t">
                  <Toggle label="Adınız" hint="Ad ve profil görseli; kapalıyken sayfada kim olduğunuz yazmaz." checked={page.showName} onChange={(v) => set({ showName: v })} />
                  <Toggle label="Profil görseli" hint="Kapalıyken görsel indirilmez, yerine adınızın baş harfi görünür." checked={page.avatar} disabled={!page.showName} onChange={(v) => set({ avatar: v })} />
                  <Toggle label="Geri sayım" hint={needsTime ? <>Tahmini dönüş girilince görünür: {toTime}</> : 'Kalan gün, saat, dakika ve saniye.'} checked={page.showCountdown} onChange={(v) => set({ showCountdown: v })} />
                  <Toggle label="İlerleme" hint={needsTime ? <>Tahmini dönüş girilince görünür: {toTime}</> : 'Bakımın ne kadarının geçtiği; başladığı andan tahmini dönüşe.'} checked={page.showProgress} onChange={(v) => set({ showProgress: v })} />
                  <Toggle label="Tahmini dönüş saati" hint={needsTime ? <>Tahmini dönüş girilince görünür: {toTime}</> : 'Sitenin ne zaman açılacağı (gün ve saat).'} checked={page.showBack} onChange={(v) => set({ showBack: v })} />
                  <Toggle label="Sosyal hesaplar" hint="Bağlantılar'daki hesaplar şablonun kendi biçiminde listelenir." checked={page.socials} onChange={(v) => set({ socials: v })} />
                </ul>
              </Section>
            </div>
          )}

          {tab === 'design' && (
            <div role="tabpanel" id="panel-design" aria-labelledby="tab-design" className="grid gap-4">
              <Section title="Şablon">
                <div className="grid grid-cols-3 gap-2.5 px-4 pb-4 sm:px-5" role="radiogroup" aria-label="Şablon">
                  {MAINTENANCE_TEMPLATES.map((t) => {
                    const on = page.template === t.key;
                    return (
                      <button key={t.key} type="button" role="radio" aria-checked={on} onClick={() => set({ template: t.key })}
                        className={cn('group grid gap-2 rounded-xl border p-1.5 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', on ? 'border-ring bg-accent ring-1 ring-ring' : 'hover:bg-accent/60')}>
                        <span className="relative block aspect-[16/10] overflow-hidden rounded-lg border bg-muted">
                          <Frame src={src(t.key)} width={1280} height={800} title={`${t.label} şablonu`} />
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

              <Section title="Renk ve yazı">
                <div className="grid gap-4 px-4 pb-4 sm:px-5">
                  {page.template === 'matrix' ? (
                    <p className="text-xs text-muted-foreground">Matrix şablonu her zaman siyah zeminde matrix yeşiliyle akar; vurgu rengi ve renk düzeni bu şablonda kullanılmaz.</p>
                  ) : (
                    <>
                      <div className="grid gap-1.5">
                        <span className={LABEL}>Vurgu rengi</span>
                        <Segmented label="Vurgu rengi" value={page.accent} onChange={(accent) => set({ accent })} className="justify-self-start" options={[
                          ...MAINTENANCE_ACCENTS.map((a) => ({
                            value: a.key as MaintenancePage['accent'],
                            label: <><span className="size-2.5 rounded-full bg-[var(--l)] dark:bg-[var(--d)]" style={{ '--l': a.light, '--d': a.dark } as React.CSSProperties} aria-hidden="true" />{a.label}</>,
                          })),
                          { value: 'custom', label: <><span className="size-2.5 rounded-full" style={{ background: page.customColor }} aria-hidden="true" />Özel</> },
                        ]} />
                        {page.accent === 'custom' && (
                          <div className="mt-1 grid gap-2">
                            <div className="flex items-center gap-2">
                              <input type="color" value={page.customColor} onChange={(e) => set({ customColor: e.target.value })} aria-label="Özel renk" className="h-9 w-12 cursor-pointer rounded-md border border-input bg-card p-1" />
                              <input value={page.customColor} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && set({ customColor: e.target.value })} maxLength={7} spellCheck={false} aria-label="Özel renk kodu" className={cn(FIELD, 'h-9 w-28 font-mono uppercase')} />
                            </div>
                            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: tones.light }} aria-hidden="true" />Açık düzende {tones.light}</span>
                              <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: tones.dark }} aria-hidden="true" />Koyu düzende {tones.dark}</span>
                              {(tones.light !== page.customColor.toLowerCase() || tones.dark !== page.customColor.toLowerCase()) && <span>Okunaklı kalsın diye ton ayarlandı.</span>}
                            </p>
                          </div>
                        )}
                      </div>
                      <div className="grid gap-1.5">
                        <span className={LABEL}>Renk düzeni</span>
                        <Segmented label="Renk düzeni" value={page.scheme} onChange={(scheme) => set({ scheme })} className="justify-self-start" options={[
                          { value: 'auto', label: 'Ziyaretçinin sistemi' }, { value: 'light', label: 'Açık' }, { value: 'dark', label: 'Koyu' },
                        ]} />
                      </div>
                    </>
                  )}
                  <div className="grid gap-1.5">
                    <span className={LABEL}>Yazı tipi</span>
                    <Segmented label="Yazı tipi" value={page.font} onChange={(font) => set({ font })} className="justify-self-start" options={[
                      { value: 'system', label: 'Cihazın yazı tipi' }, { value: 'site', label: 'Site yazı tipi' },
                    ]} />
                    <span className="text-xs text-muted-foreground">Cihazın yazı tipi dosya indirmez, sayfa anında açılır. Site yazı tipi (Mona Sans) yaklaşık 100 KB ekler.</span>
                  </div>
                </div>
              </Section>
            </div>
          )}

          {tab === 'time' && (
            <div role="tabpanel" id="panel-time" aria-labelledby="tab-time" className="grid gap-4">
              <Section title="Tahmini dönüş">
                <div className="grid gap-3 px-4 pb-1 sm:px-5">
                  <div className="flex items-center gap-2">
                    <input type="datetime-local" value={untilToInput(page.until)} min={minDate} onChange={(e) => set({ until: inputToUntil(e.target.value) })} aria-label="Tahmini dönüş (İstanbul saati)" className={cn(FIELD, 'h-10 sm:h-9 sm:max-w-64')} />
                    {page.until && (
                      <Button variant="ghost" size="icon" onClick={() => set({ until: '', autoOpen: false })} aria-label="Tahmini dönüşü kaldır"><X /></Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">Sitenin saat dilimiyle. Verilirse sayfada geri sayım, ilerleme ve dönüş saati görünebilir; arama motorlarına da o saatte yeniden gelmeleri söylenir.</p>
                </div>
                <ul className="mt-2 divide-y border-t">
                  <Toggle label="Süre dolunca siteyi kendiliğinden aç" hint="Açık bekleyen ziyaretçilerin sayfası da birkaç saniye içinde yenilenir." checked={page.autoOpen} disabled={!page.until} onChange={(v) => set({ autoOpen: v })} />
                </ul>
              </Section>
            </div>
          )}

          {tab === 'share' && (
            <div role="tabpanel" id="panel-share" aria-labelledby="tab-share" className="grid gap-4">
              <PreviewLink initial={link} />
            </div>
          )}

          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border bg-card/90 px-4 py-2.5 shadow-tile backdrop-blur sm:px-5 lg:bottom-3" role="region" aria-label="Kaydet">
            <span className={cn('mr-auto flex items-center gap-2 text-[0.8125rem]', dirty ? 'text-foreground' : 'text-muted-foreground')} aria-live="polite">
              <span className={cn('size-2 rounded-full', dirty ? 'bg-caution' : 'bg-read')} aria-hidden="true" />
              {dirty ? 'Kaydedilmemiş değişiklikler' : 'Tümü kayıtlı'}
            </span>
            <Button variant="ghost" onClick={() => setMobilePreview(true)} className="h-10 lg:hidden"><Eye />Önizle</Button>
            {dirty && <Button variant="ghost" onClick={discard} disabled={saving} className="h-10 sm:h-9"><RotateCcw />Geri al</Button>}
            <Button onClick={save} disabled={!dirty || saving} className="h-10 sm:h-9">
              {saving && <Loader2 className="animate-spin" />}Kaydet
            </Button>
          </div>
        </div>

        <section className={cn(CARD, 'hidden lg:sticky lg:top-[4.5rem] lg:block')} aria-label="Önizleme">
          <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
            <h2 className="text-sm font-semibold">Önizleme</h2>
            <div className="flex items-center gap-2">
              <Segmented label="Ekran" value={device} onChange={setDevice} options={[
                { value: 'desktop', label: <><Monitor className="size-3.5" />Masaüstü</> },
                { value: 'phone', label: <><Smartphone className="size-3.5" />Telefon</> },
              ]} />
              <a href={src()} target="_blank" rel="noopener" className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Önizlemeyi yeni sekmede aç" title="Yeni sekmede aç">
                <ExternalLink className="size-4" />
              </a>
            </div>
          </div>
          <div className="border-t bg-muted/40 p-3 sm:p-4">{preview}</div>
          <p className="flex items-center gap-2 border-t px-4 py-3 text-[0.8125rem] text-muted-foreground sm:px-5" aria-live="polite">
            <Gauge className="size-4 shrink-0" />
            {weight ? (
              <span>Sayfa ağırlığı <b className="tnum font-semibold text-foreground">{formatKb(weight.bytes)}</b> · {weight.requests} istek</span>
            ) : (
              <span>Sayfa ağırlığı ölçülüyor…</span>
            )}
          </p>
        </section>
      </div>

      {/* Telefonda önizleme: kaydetme çubuğundaki düğmeyle tam ekranda. */}
      <Dialog open={mobilePreview} onOpenChange={setMobilePreview}>
        <DialogContent className="max-h-[92dvh] w-[min(94vw,24rem)] gap-3 overflow-y-auto p-4">
          <DialogTitle className="text-base">Önizleme</DialogTitle>
          <DialogDescription className="sr-only">Bakım sayfasının kaydedilmemiş değişikliklerle telefondaki görünümü.</DialogDescription>
          <div className="relative mx-auto aspect-[390/844] w-full max-w-[18rem] overflow-hidden rounded-2xl border bg-background">
            {mobilePreview && <Frame src={src()} width={390} height={844} title="Bakım sayfası telefon önizlemesi" live />}
          </div>
          <a href={src()} target="_blank" rel="noopener" className="inline-flex items-center justify-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
            <ExternalLink className="size-3.5" />Yeni sekmede aç
          </a>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmStart} onOpenChange={setConfirmStart}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bakım başlatılsın mı?</AlertDialogTitle>
            <AlertDialogDescription>
              Ziyaretçiler siteyi değil, {MAINTENANCE_TEMPLATES.find((t) => t.key === page.template)?.label.toLocaleLowerCase('tr')} bakım sayfasını görecek. Siz oturum açıkken siteyi görmeye devam edersiniz.
              {dirty && ' Kaydedilmemiş değişiklikleriniz de kaydedilecek.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction disabled={busy || saving} onClick={(e) => { e.preventDefault(); void start(); }}>
              {(busy || saving) && <Loader2 className="animate-spin" />}{dirty ? 'Kaydet ve başlat' : 'Bakımı başlat'}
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
  if (enabled && since) facts.push(<>Başladı: <b className="font-medium text-foreground">{when(since)}</b></>);
  if (until) facts.push(until > now ? <>Tahmini dönüş: <b className="font-medium text-foreground">{when(page.until)}</b> ({remaining(until - now)} sonra{page.autoOpen ? ', site kendiliğinden açılacak' : ''})</> : <>Tahmini dönüş geçti: <b className="font-medium text-foreground">{when(page.until)}</b></>);
  else facts.push(<>Tahmini dönüş yok. <button type="button" onClick={onSetTime} className="font-medium text-foreground underline underline-offset-2">Saat ekle</button></>);
  facts.push(<>Şablon: <b className="font-medium text-foreground">{template}</b></>);

  return (
    <section className={cn('rounded-2xl border p-4 shadow-tile sm:p-5', enabled ? 'border-caution/40 bg-caution/10' : 'bg-card')} aria-labelledby="bakim-durum">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl', enabled ? 'bg-caution text-white dark:text-black' : 'bg-read/15 text-read')} aria-hidden="true">
          <Power className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="bakim-durum" className="text-lg font-semibold tracking-tight">{enabled ? 'Site bakımda' : 'Site açık'}</h2>
          <p className="text-[0.8125rem] text-muted-foreground">
            {enabled ? 'Ziyaretçiler bakım sayfasını görüyor; siz oturum açıkken siteyi normal görürsünüz.' : 'Ziyaretçiler siteyi normal görüyor. Bakımı başlatınca aşağıda hazırladığınız sayfayı görecekler.'}
          </p>
        </div>
        <Button variant={enabled ? 'outline' : 'default'} disabled={busy} onClick={enabled ? onStop : onStart} className="h-10 w-full sm:w-auto">
          {busy && <Loader2 className="animate-spin" />}{enabled ? 'Bakımı bitir' : 'Bakımı başlat'}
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
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length]!;
    onChange(next.key);
    list.current?.querySelector<HTMLButtonElement>(`#tab-${next.key}`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label="Bakım sayfası ayarları" onKeyDown={onKey} className="grid grid-cols-4 gap-1 rounded-xl border bg-card p-1 shadow-tile">
      {TABS.map((t) => (
        <button key={t.key} id={`tab-${t.key}`} type="button" role="tab" aria-selected={value === t.key} aria-controls={`panel-${t.key}`} tabIndex={value === t.key ? 0 : -1} onClick={() => onChange(t.key)}
          className={cn('h-10 rounded-lg text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:h-9', value === t.key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

const formatKb = (bytes: number) => `${(bytes / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} KB`;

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
          <span className={LABEL}>Başlık</span>
          <Segmented label="Başlık boyutu" value={page.minimalHead} onChange={(minimalHead) => set({ minimalHead })} className="justify-self-start" options={[
            { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Büyük, afiş gibi' },
          ]} />
        </div>
      )}
      {page.template === 'maximal' && (
        <div className={row}>
          <span className={LABEL}>Dev rakam</span>
          <Segmented label="Dev rakam" value={page.maximalGhost} onChange={(maximalGhost) => set({ maximalGhost })} className="justify-self-start" options={[
            { value: 'hours', label: 'Kalan saat' }, { value: 'initial', label: 'Baş harfiniz' }, { value: 'text', label: 'Kendi metniniz' },
          ]} />
          {page.maximalGhost === 'text' && (
            <input value={page.maximalGhostText} maxLength={MAINTENANCE_LIMITS.ghost} onChange={(e) => set({ maximalGhostText: e.target.value })} placeholder="v2" aria-label="Dev rakamın metni" className={cn(FIELD, 'h-10 w-28 sm:h-9')} />
          )}
          <span className="text-xs text-muted-foreground">
            {page.maximalGhost === 'hours' ? 'Tahmini dönüşe kalan saat; geri sayım kapalıysa baş harfiniz görünür.' : page.maximalGhost === 'text' ? `En çok ${MAINTENANCE_LIMITS.ghost} karakter; boş bırakılırsa baş harfiniz görünür.` : 'Adınızın ilk harfi.'}
          </span>
        </div>
      )}
      {page.template === 'matrix' && (
        <>
          <div className={row}>
            <span className={LABEL}>Akan karakterler</span>
            <Segmented label="Akan karakterler" value={page.matrixChars} onChange={(matrixChars) => set({ matrixChars })} className="justify-self-start" options={[
              { value: 'katakana', label: 'Film karakterleri' }, { value: 'binary', label: '0 ve 1' }, { value: 'text', label: 'Kendi metniniz' },
            ]} />
            {page.matrixChars === 'text' && (
              <input value={page.matrixText} maxLength={MAINTENANCE_LIMITS.matrix} onChange={(e) => set({ matrixText: e.target.value })} placeholder="ornek.com" aria-label="Akan metin" className={cn(FIELD, 'h-10 sm:h-9 sm:max-w-64')} />
            )}
            {page.matrixChars === 'text' && (
              <span className="text-xs text-muted-foreground">Sütunlar metni yazdığınız gibi yukarıdan aşağı taşır; okunabilsin diye karakterler değişmez. Boş bırakılırsa film karakterleri akar.</span>
            )}
          </div>
          <div className={row}>
            <span className={LABEL}>Akış hızı</span>
            <Segmented label="Akış hızı" value={page.matrixSpeed} onChange={(matrixSpeed) => set({ matrixSpeed })} className="justify-self-start" options={[
              { value: 'slow', label: 'Yavaş' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Hızlı' },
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
      const json = await api<{ url: string | null }>('/api/admin/maintenance-link', { method: 'POST', json: { on } }, 'Bağlantı değiştirilemedi.');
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
      toast.success('Bağlantı kopyalandı');
    } catch {
      toast.error('Kopyalanamadı; bağlantıyı elle seçip kopyalayın.');
    }
  };

  return (
    <Section title="Önizleme bağlantısı">
      <div className="grid gap-3 px-4 pb-4 sm:px-5">
        {url ? (
          <>
            <div className="flex items-center gap-2">
              <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Önizleme bağlantısı" className={cn(FIELD, 'h-10 min-w-0 flex-1 font-mono text-xs text-muted-foreground sm:h-9')} />
              <Button onClick={copy} className="h-10 sm:h-9"><Copy />Kopyala</Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm('renew')}><RefreshCw />Yenile</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm('off')} className="text-destructive hover:text-destructive"><X />Kapat</Button>
            </div>
          </>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => change(true, 'Önizleme bağlantısı oluşturuldu')} className="h-10 justify-self-start sm:h-9">
            {busy ? <Loader2 className="animate-spin" /> : <Link2 />}Bağlantı oluştur
          </Button>
        )}
        <p className="text-xs text-muted-foreground">Bağlantıyı açan kişi bakım sürerken siteyi 7 gün boyunca normal görür; arama motorları ve diğer ziyaretçiler bakım sayfasını görmeye devam eder.</p>
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={(v) => !v && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'renew' ? 'Bağlantı yenilensin mi?' : 'Bağlantı kapatılsın mı?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'renew'
                ? 'Yeni bir bağlantı oluşur. Eski bağlantı çalışmaz ve onunla siteye girmiş herkes yeniden bakım sayfasını görür.'
                : 'Bağlantı çalışmaz ve onunla siteye girmiş herkes yeniden bakım sayfasını görür. İstediğinizde yeni bir bağlantı oluşturabilirsiniz.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant={confirm === 'off' ? 'destructive' : 'default'} disabled={busy}
              onClick={(e) => { e.preventDefault(); void (confirm === 'renew' ? change(true, 'Bağlantı yenilendi') : change(false, 'Bağlantı kapatıldı')); }}>
              {confirm === 'renew' ? 'Yenile' : 'Kapat'}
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
          className={cn('absolute top-0 left-0 origin-top-left border-0', !live && 'pointer-events-none')}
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
