// Bülten yazma ekranı: dil sekmeleri, konu, önizleme yazısı ve metin; yanında e-postanın canlı hâli. Taslağı kaydetme,
// zamanlama ve gönderme sayfanın formuyla yapılır (pages/admin/newsletter/[id]); önizleme, denetim ve deneme /api/admin/newsletter ile.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, CircleAlert, CircleCheck, Info, Loader2, MailCheck, Monitor, Moon, MousePointerClick, Newspaper, Send, Smartphone, Sun, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { panelTag, pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { api } from '../api';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import MarkdownField from '../MarkdownField';
import { insertBlock } from '../post/markdown';

type Text = { subject?: string; preheader?: string; body?: string };
interface Check { tone: 'ok' | 'info' | 'warn' | 'error'; title: string; text?: string }
interface Props {
  /** Kaydedilmiş taslak mı (yeni bültende false). */
  saved: boolean;
  initial: { subject: string; preheader: string; body: string; locale: string; audience: string; translations: Record<string, Text> };
  languages: AdminLanguage[];
  /** Onaylı abone sayısı: hepsi ve dil başına. */
  counts: Record<string, number>;
  /** Modül açık ve e-posta kurulu mu. */
  ready: boolean;
  /** Zamanlanmışsa tarih kutusunun değeri ve okunur hâli. */
  sendAt: string;
  sendAtText: string;
  timeZone: string;
  testEmail: string;
  siteUrl: string;
}

const TONE = { ok: { icon: CircleCheck, color: 'var(--read)' }, info: { icon: Info, color: 'var(--muted-foreground)' }, warn: { icon: TriangleAlert, color: 'var(--caution)' }, error: { icon: CircleAlert, color: 'var(--destructive)' } };
const n = (x: number) => x.toLocaleString(panelTag());

export default function LetterEditor({ saved, initial, languages, counts, ready, sendAt, sendAtText, timeZone, testEmail, siteUrl }: Props) {
  const { subject, preheader, body, translations } = initial;
  const [main, setMain] = useState(initial.locale);
  const [texts, setTexts] = useState<Record<string, Text>>({ ...translations, [initial.locale]: { subject, preheader, body } });
  const [lang, setLang] = useState(initial.locale);
  const [audience, setAudience] = useState(initial.audience);
  const [to, setTo] = useState(testEmail);
  const [testing, setTesting] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState(false);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const onArea = useCallback((el: HTMLTextAreaElement | null) => void (area.current = el), []);
  const text = texts[lang] ?? {};
  const edit = (patch: Text) => setTexts((all) => ({ ...all, [lang]: { ...all[lang], ...patch } }));
  const { [main]: own, ...rest } = texts;
  const letter = { subject: own?.subject ?? '', preheader: own?.preheader ?? '', body: own?.body ?? '', locale: main, audience, translations: rest };
  const field = (name: string) => `bulten-${name}-${lang}`;

  const check = async () => {
    setChecking(true);
    try {
      const r = await api<{ checks: Check[] }>('/api/admin/newsletter', { method: 'POST', json: { action: 'check', letter } });
      setChecks(r.checks);
    } catch (err) {
      setChecks(null);
      toast.error((err as Error).message);
    } finally {
      setChecking(false);
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      const r = await api<{ message: string }>('/api/admin/newsletter', { method: 'POST', json: { action: 'test', letter, locale: lang, to } });
      toast.success(r.message);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTesting(false);
    }
  };
  /** Blok, imlecin bulunduğu satırın altına girer; seçili metnin ya da yarım satırın yerine geçmez. */
  const block = (md: string, select?: [number, number]) => {
    const el = area.current;
    if (!el) return;
    const end = el.value.indexOf('\n', el.selectionEnd);
    el.setSelectionRange(end < 0 ? el.value.length : end, end < 0 ? el.value.length : end);
    insertBlock(el, md, select);
  };
  const addButton = () => {
    const label = pt('Button text');
    block(`[[${label}]](https://)`, [2, 2 + label.length]);
  };
  const blocked = checks?.some((c) => c.tone === 'error') ?? false;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <input type="hidden" name="subject" value={letter.subject} />
      <input type="hidden" name="preheader" value={letter.preheader} />
      <input type="hidden" name="body" value={letter.body} />
      <input type="hidden" name="translations" value={JSON.stringify(rest)} />

      <div className="grid min-w-0 gap-5 rounded-2xl border bg-card p-5 shadow-tile sm:p-6">
        {languages.length > 1 && (
          <div className="grid gap-1.5">
            <LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(c) => Boolean(texts[c]?.subject?.trim() && texts[c]?.body?.trim())} />
            <p className="text-xs text-muted-foreground">{pt('Each subscriber gets the text in their own language. If a language has no subject or text, its subscribers get the English text or, without one, the main language.')}</p>
          </div>
        )}
        <div className="field">
          <label htmlFor={field('konu')}>{pt('Subject')}</label>
          <input id={field('konu')} value={text.subject ?? ''} maxLength={200} placeholder={pt('The title shown in the inbox')} onChange={(e) => edit({ subject: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={field('on')}>{pt('Preview text')}</label>
          <input id={field('on')} value={text.preheader ?? ''} maxLength={200} onChange={(e) => edit({ preheader: e.target.value })} />
          <p className="text-xs text-muted-foreground">{pt('Shown next to the subject in the inbox. If empty, the first words of the text are used.')}</p>
        </div>
        <div className="field">
          <span className="text-sm font-medium">{pt('Text (Markdown)')}</span>
          <MarkdownField key={lang} name="" label={pt('Text (Markdown)')} value={text.body ?? ''} locale={lang} minHeight="18rem" onArea={onArea} onChange={(b) => edit({ body: b })} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn ghost small" onClick={() => setPicking(true)}><Newspaper className="size-4" />{pt('Post card')}</button>
            <button type="button" className="btn ghost small" onClick={addButton}><MousePointerClick className="size-4" />{pt('Button ##email')}</button>
          </div>
          <p className="text-xs text-muted-foreground">{pt('The address of one of your posts on its own line becomes a card (with its rating if it is a review); [[Text]](address) on its own line becomes a button. Link clicks are counted without being tied to a person.')}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="field">
            <label htmlFor="audience">{pt('Recipients')}</label>
            <select id="audience" name="audience" value={audience} onChange={(e) => setAudience(e.target.value)}>
              <option value="all">{pt('All confirmed subscribers ({v1})', { v1: n(counts.all ?? 0) })}</option>
              {languages.map((l) => <option key={l.code} value={l.code}>{pt('{name} subscribers only ({v2})', { name: l.name, v2: n(counts[l.code] ?? 0) })}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="locale">{pt('Main language')}</label>
            <select id="locale" name="locale" value={main} onChange={(e) => { setMain(e.target.value); setLang(e.target.value); }}>{languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="sendAt">{pt('Schedule ({timeZone} time)', { timeZone })}</label>
          <div className="flex flex-wrap items-center gap-2">
            <input id="sendAt" name="sendAt" type="datetime-local" defaultValue={sendAt} className="max-w-60" />
            <button className="btn ghost small" name="intent" value="zamanla" data-onay={pt('The newsletter will be sent automatically to all selected subscribers at the time you chose.')} data-onay-dugme={pt('Schedule')} disabled={!ready}><CalendarClock className="size-4" />{pt('Schedule')}</button>
            {sendAt && <button className="btn ghost small" name="intent" value="zamanlama-kaldir">{pt('Remove schedule')}</button>}
          </div>
          {sendAt && <p className="text-xs text-muted-foreground">{pt('Scheduled: {sendAt}. You can edit it until then; the last saved text is sent.', { sendAt: sendAtText })}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t pt-5">
          <button className="btn ghost small" name="intent" value="kaydet">{saved ? pt('Save') : pt('Save draft')}</button>
          <span className="flex-1" />
          <button type="button" className="btn small" disabled={!ready} onClick={() => { setAsking(true); void check(); }}><Send className="size-4" />{pt('Send to subscribers')}</button>
        </div>
      </div>

      <div className="grid min-w-0 gap-4 xl:sticky xl:top-20">
        <Preview letter={letter} lang={lang} />
        <section className="grid gap-3 rounded-2xl border bg-card p-5 shadow-tile" aria-label={pt('Test and check')}>
          <div className="field">
            <label htmlFor="deneme">{pt('Send a test to')}</label>
            <div className="flex gap-2">
              <input id="deneme" type="email" value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void test(); } }} className="min-w-0 flex-1" />
              <button type="button" className="btn ghost small shrink-0" disabled={testing} onClick={() => void test()}>{testing ? <Loader2 className="size-4 animate-spin" /> : <MailCheck className="size-4" />}{pt('Send ##test')}</button>
            </div>
          </div>
          <button type="button" className="btn ghost small justify-self-start" disabled={checking} onClick={() => void check()}>{checking && <Loader2 className="size-4 animate-spin" />}{pt('Check before sending')}</button>
          {checks && !asking && <Checks list={checks} />}
        </section>
      </div>

      <AlertDialog open={asking} onOpenChange={setAsking}>
        {/* Pencere sayfanın sonuna çizilir: gönderme düğmesi formuna `form` özniteliğiyle bağlanır. */}
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Send this newsletter?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('This will be sent to {v1} confirmed {v1|subscriber|subscribers}. An email that was sent cannot be taken back.', { v1: n(counts[audience] ?? 0) })}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-[45vh] overflow-y-auto" aria-live="polite">
            {checking ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{pt('Checking the text and its links…')}</p> : checks && <Checks list={checks} />}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <button form="bulten" name="intent" value="gonder" className={cn('btn small', blocked && 'danger')} disabled={checking}>{blocked ? pt('Send anyway') : pt('Send')}</button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PostPicker open={picking} lang={lang} onClose={() => setPicking(false)} onPick={(p) => { setPicking(false); setTimeout(() => block(siteUrl + p), 0); }} />
    </div>
  );
}

function Checks({ list }: { list: Check[] }) {
  return (
    <ul className="grid gap-2.5">
      {list.map((c, i) => {
        const { icon: Icon, color } = TONE[c.tone];
        return (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            <Icon className="mt-0.5 size-4 shrink-0" style={{ color }} />
            <span className="grid min-w-0"><span className="font-medium">{c.title}</span>{c.text && <span className="text-[0.8125rem] break-words text-muted-foreground">{c.text}</span>}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** E-postanın canlı hâli: metin değiştikçe sunucuda yeniden kurulur. Çerçevede betik çalışmaz. */
function Preview({ letter, lang }: { letter: object; lang: string }) {
  const [mail, setMail] = useState<{ subject: string; html: string } | null>(null);
  const [width, setWidth] = useState<'phone' | 'desktop'>('phone');
  const [dark, setDark] = useState(false);
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify([letter, lang]);
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setMail(await api('/api/admin/newsletter', { method: 'POST', json: { action: 'preview', letter, locale: lang }, signal: stop.signal }));
        setFailed(false);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setFailed(true);
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Bilgisayar görünümü 680 piksel genişlikte çizilip kutuya sığdırılır.
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(width === 'desktop' ? Math.min(1, el.clientWidth / 680) : 1);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [width]);
  return (
    <section className="grid gap-3 rounded-2xl border bg-card p-4 shadow-tile" aria-label={pt('Preview')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label={pt('Preview size')} value={width} onChange={setWidth} options={[{ value: 'phone', label: <><Smartphone className="size-3.5" />{pt('Phone')}</> }, { value: 'desktop', label: <><Monitor className="size-3.5" />{pt('Computer')}</> }]} />
        <button type="button" className="btn ghost small" aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? <Sun className="size-4" /> : <Moon className="size-4" />}{dark ? pt('Light') : pt('Dark')}</button>
      </div>
      {failed && <p className="text-xs text-destructive" role="alert">{pt('The preview could not be updated.')}</p>}
      <div ref={box} className={cn('h-[34rem] overflow-hidden rounded-xl border', width === 'phone' && 'mx-auto w-full max-w-[23.5rem]')}>
        {mail && (
          <iframe title={pt('Preview of the email')} sandbox="" srcDoc={mail.html} className="block border-0"
            style={{ colorScheme: dark ? 'dark' : 'light', width: width === 'desktop' ? 680 : '100%', height: `${34 / scale}rem`, transform: scale === 1 ? undefined : `scale(${scale})`, transformOrigin: '0 0' }} />
        )}
      </div>
    </section>
  );
}

/** Yazı kartı için yazı arama (yayındaki yazılar). */
function PostPicker({ open, lang, onClose, onPick }: { open: boolean; lang: string; onClose: () => void; onPick: (path: string) => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<{ title: string; path: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      api<{ items: { kind: string; title: string; path: string }[] }>(`/api/admin/link-search?dil=${encodeURIComponent(lang)}&son=1&q=${encodeURIComponent(q)}`, { signal: stop.signal }).then((r) => setItems(r.items.filter((x) => x.kind === 'post')), () => undefined);
    }, q ? 250 : 0);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [open, q, lang]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{pt('Add a post card')}</DialogTitle>
          <DialogDescription>{pt('The card shows the cover image, title and summary of the post.')}</DialogDescription>
        </DialogHeader>
        <input className="input" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search posts')} aria-label={pt('Search posts')} />
        <ul className="grid max-h-72 overflow-y-auto">
          {items.map((p) => <li key={p.path}><button type="button" className="w-full truncate rounded-lg px-3 py-2.5 text-start text-sm hover:bg-accent" onClick={() => onPick(p.path)}>{p.title}</button></li>)}
          {items.length === 0 && <li className="px-3 py-2.5 text-sm text-muted-foreground">{pt('No matching posts')}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
