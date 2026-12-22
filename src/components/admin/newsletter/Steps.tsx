// E-bülten → Hoş geldin e-postaları: onaydan birkaç gün sonra kendiliğinden giden e-postalar. Her biri ayrı kaydedilir.
import { useState } from 'react';
import { Loader2, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { api } from '../api';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import MarkdownField from '../MarkdownField';
import { Switch } from '@/components/admin/ui/switch';

type Text = { subject?: string; body?: string };
export interface StepView { id: number | null; delayDays: number; subject: string; body: string; i18n: Record<string, Text>; enabled: boolean; sent: number }
interface Props { initial: StepView[]; languages: AdminLanguage[]; /** Sitenin varsayılan dili: metni `subject` ve `body`de. */ main: string; first: boolean; settingsHref: string; testEmail: string }

const MAX = 10;
const confirm = (message: string, button: string) => (window as unknown as { panelOnay: (m: string, b?: string) => Promise<boolean> }).panelOnay(message, button);

export default function Steps({ initial, languages, main, first, settingsHref, testEmail }: Props) {
  const [steps, setSteps] = useState(() => initial.map((s, i) => ({ ...s, key: i })));
  const add = () => {
    const last = Math.max(0, ...steps.map((s) => s.delayDays));
    setSteps([...steps, { id: null, delayDays: Math.min(90, last + 3), subject: '', body: '', i18n: {}, enabled: false, sent: 0, key: Math.max(-1, ...steps.map((s) => s.key)) + 1 }]);
  };
  return (
    <div className="grid gap-4">
      <p className="rounded-2xl border bg-card px-5 py-4 text-sm text-muted-foreground shadow-tile">
        <Rich
          text={first ? pt('The first welcome email goes out right after someone confirms; its text is in the <0>newsletter settings</0>. The emails below follow it.') : pt('The welcome email that goes out right after confirming is off; you can switch it on in the <0>newsletter settings</0>. The emails below work without it too.')}
          tags={[<a href={settingsHref} className="font-medium text-foreground underline underline-offset-2" />]}
        />{' '}
        {pt('Only people who confirm after an email is switched on get it; imported addresses do not.')}
      </p>
      {steps.map((s) => (
        <Step key={s.key} step={s} languages={languages} main={main} testEmail={testEmail} onGone={() => setSteps((all) => all.filter((x) => x.key !== s.key))} />
      ))}
      {steps.length < MAX && <button type="button" className="btn ghost small justify-self-start" onClick={add}><Plus className="size-4" />{pt('Add an email')}</button>}
    </div>
  );
}

function Step({ step, languages, main, testEmail, onGone }: { step: StepView; languages: AdminLanguage[]; main: string; testEmail: string; onGone: () => void }) {
  const [id, setId] = useState(step.id);
  const [delay, setDelay] = useState(String(step.delayDays));
  const [enabled, setEnabled] = useState(step.enabled);
  const [texts, setTexts] = useState<Record<string, Text>>({ ...step.i18n, [main]: { subject: step.subject, body: step.body } });
  const [lang, setLang] = useState(main);
  const [busy, setBusy] = useState<'save' | 'test' | 'delete' | null>(null);
  const [dirty, setDirty] = useState(step.id === null);
  const text = texts[lang] ?? {};
  const edit = (patch: Text) => {
    setTexts((all) => ({ ...all, [lang]: { ...all[lang], ...patch } }));
    setDirty(true);
  };
  const save = async (on = enabled) => {
    const { [main]: own, ...i18n } = texts;
    const { step: saved } = await api<{ step: { id: number; delayDays: number; enabled: boolean } }>('/api/admin/newsletter', { method: 'POST', json: { action: 'step-save', id, step: { delayDays: Number(delay), enabled: on, subject: own?.subject, body: own?.body, i18n } } });
    setId(saved.id);
    setDelay(String(saved.delayDays));
    setEnabled(saved.enabled);
    setDirty(false);
    return saved.id;
  };
  const run = async (kind: 'save' | 'test' | 'delete', fn: () => Promise<string | null>) => {
    setBusy(kind);
    try {
      const message = await fn();
      if (message) toast.success(message);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const field = `adim-${step.id ?? 'yeni'}-${lang}`;
  return (
    <section className="grid gap-4 rounded-2xl border bg-card p-5 shadow-tile">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="number" min={1} max={90} value={delay} onChange={(e) => { setDelay(e.target.value); setDirty(true); }} className="input w-20" aria-label={pt('Days after confirming')} />
          {pt('days after confirming')}
        </label>
        {step.sent > 0 && <span className="text-xs text-muted-foreground">{pt('sent {n} {n|time|times}', { n: step.sent })}</span>}
        <label className="ms-auto flex items-center gap-2 text-sm">
          {enabled ? pt('On') : pt('Off')}
          <Switch checked={enabled} disabled={busy !== null} aria-label={pt('Send this email')} onCheckedChange={(on) => void run('save', async () => { await save(on); return on ? pt('This email is on.') : pt('This email is off.'); })} />
        </label>
      </div>
      <LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(c) => Boolean(texts[c]?.subject?.trim() && texts[c]?.body?.trim())} />
      <div className="field">
        <label htmlFor={field}>{pt('Subject')}</label>
        <input id={field} value={text.subject ?? ''} maxLength={200} onChange={(e) => edit({ subject: e.target.value })} />
      </div>
      <div className="field">
        <span className="text-sm font-medium">{pt('Text (Markdown)')}</span>
        <MarkdownField key={lang} name="" value={text.body ?? ''} locale={lang} minHeight="10rem" onChange={(body) => edit({ body })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn small" disabled={busy !== null || !dirty} onClick={() => void run('save', async () => { await save(); return pt('Saved.'); })}>{busy === 'save' && <Loader2 className="size-4 animate-spin" />}{pt('Save')}</button>
        <button type="button" className="btn ghost small" disabled={busy !== null} onClick={() => void run('test', async () => (await api<{ message: string }>('/api/admin/newsletter', { method: 'POST', json: { action: 'step-test', id: dirty ? await save() : id, locale: lang, to: testEmail } })).message)}>
          {busy === 'test' ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}{pt('Send me a test')}
        </button>
        <button type="button" className="btn danger small ms-auto" disabled={busy !== null} onClick={() => void run('delete', async () => {
          if (id !== null && !(await confirm(pt('This email will be deleted and no longer sent to new subscribers.'), pt('Delete')))) return null;
          if (id !== null) await api('/api/admin/newsletter', { method: 'POST', json: { action: 'step-delete', id } });
          onGone();
          return null;
        })}><Trash2 className="size-4" />{pt('Delete')}</button>
      </div>
    </section>
  );
}
