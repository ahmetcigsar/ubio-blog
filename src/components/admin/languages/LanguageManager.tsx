import { panelLocale, panelTag, pt } from '@/lib/pt';
import { adm } from '../../../lib/admin-path';
import { api } from '@/components/admin/api';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Languages, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { LanguageRow } from '@/lib/server/languages';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Progress } from '@/components/admin/ui/progress';
import { Switch } from '@/components/admin/ui/switch';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/admin/ui/alert-dialog';
import { Segmented } from '@/components/admin/ui/segmented';

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';

/** Kod yazarken önerilen diller. */
const COMMON = ['de', 'fr', 'es', 'it', 'pt', 'pt-BR', 'nl', 'ru', 'uk', 'pl', 'sv', 'da', 'no', 'fi', 'el', 'ar', 'fa', 'he', 'ja', 'ko', 'zh-Hans', 'zh-Hant', 'az', 'ka', 'ku'];
const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);

/** Dilin kendi dilindeki ve Türkçe adı (tarayıcının Intl verisinden). */
function names(code: string) {
  try {
    const own = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    const tr = new Intl.DisplayNames([panelTag()], { type: 'language' }).of(code);
    const up = (s?: string) => (s ? s.charAt(0).toLocaleUpperCase(code) + s.slice(1) : '');
    return { own: own && own !== code ? up(own) : '', tr: tr && tr !== code ? tr : '' };
  } catch {
    return { own: '', tr: '' };
  }
}

const sitePath = (r: LanguageRow) => (r.isDefault ? '/' : `/${r.code}`);

export default function LanguageManager({ initial, panel }: { initial: LanguageRow[]; panel: { code: string; name: string }[] }) {
  const [rows, setRows] = useState(initial);
  const [adding, setAdding] = useState<{ code: string; name: string; dir: 'ltr' | 'rtl'; dirTouched: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [making, setMaking] = useState<LanguageRow | null>(null);
  const current = rows.find((r) => r.isDefault);

  const call = async (init: RequestInit & { query?: string }) => {
    const json = await api(`/api/admin/language${init.query ?? ''}`, { ...init, headers: { 'Content-Type': 'application/json' } }, pt('The action could not be completed.'));
    setRows(json.languages as LanguageRow[]);
    return json;
  };

  const suggestion = useMemo(() => (adding?.code ? names(adding.code.trim()) : { own: '', tr: '' }), [adding?.code]);

  const add = async () => {
    if (!adding || busy) return;
    setBusy('add');
    setError('');
    try {
      const json = await call({ method: 'POST', body: JSON.stringify({ code: adding.code, name: adding.name || suggestion.own, dir: adding.dir }) });
      toast.success(pt('Language added: {code}. Prepare the translations, then switch it on.', { code: json.code }));
      setAdding(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };

  const toggle = async (r: LanguageRow, enabled: boolean) => {
    setBusy(r.code);
    try {
      await call({ method: 'PATCH', body: JSON.stringify({ code: r.code, enabled }) });
      toast.success(enabled ? pt('{name} is now on', { name: r.name }) : pt('{name} is now off', { name: r.name }));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };

  const makeDefault = async (r: LanguageRow) => {
    setBusy(r.code);
    try {
      await call({ method: 'PATCH', body: JSON.stringify({ default: r.code }) });
      // Panelin her sayfası varsayılan dili <html> etiketinden okur: sayfa yeni dille yeniden açılır.
      location.reload();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
      setMaking(null);
    }
  };

  const setPanel = async (code: string) => {
    setBusy('panel');
    try {
      await call({ method: 'PATCH', body: JSON.stringify({ panel: code }) });
      location.reload();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  };

  const move = async (from: number, to: number) => {
    // Varsayılan dil hep ilk sırada kalır.
    if (to < 1 || to >= rows.length) return;
    const before = rows;
    const next = [...rows];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    setRows(next);
    try {
      await call({ method: 'PATCH', body: JSON.stringify({ order: next.map((r) => r.code) }) });
    } catch (e) {
      setRows(before);
      toast.error((e as Error).message);
    }
  };

  const remove = async (r: LanguageRow) => {
    setBusy(r.code);
    try {
      await call({ method: 'DELETE', query: `?code=${encodeURIComponent(r.code)}` });
      toast.success(pt('Deleted: {name}', { name: r.name }));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setConfirm(null);
    setBusy(null);
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button onClick={() => { setAdding({ code: '', name: '', dir: 'ltr', dirTouched: false }); setError(''); }}><Plus />{pt('Add language')}</Button>
      </div>

      <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
        {rows.map((r, i) => {
          const pct = Math.round((r.translated / Math.max(1, r.total)) * 100);
          return (
            <li key={r.code} className="flex flex-wrap items-center gap-2 border-b px-2 py-2 last:border-b-0 sm:flex-nowrap sm:gap-3 sm:px-3">
              <span className="flex shrink-0 flex-col">
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, i - 1)} disabled={r.isDefault || i <= 1} aria-label={pt('{name}: move up', { name: r.name })}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, i + 1)} disabled={r.isDefault || i === rows.length - 1} aria-label={pt('{name}: move down', { name: r.name })}><ArrowDown /></Button>
              </span>
              <span className="min-w-0 flex-1 basis-52 px-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium" lang={r.code} dir={r.dir}>{r.name}</span>
                  <span className="rounded-full border px-2 py-0.5 font-mono text-xs text-muted-foreground">{r.code}</span>
                  {r.isDefault && <span className="rounded-full border px-2 py-0.5 text-xs font-medium">{pt('Default')}</span>}
                  {r.dir === 'rtl' && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{pt('Right to left')}</span>}
                </span>
                <span className="mt-1.5 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                  <Progress value={pct} className="h-1.5 w-28" aria-label={pt('{name}: share translated', { name: r.name })} />
                  <span className="tnum whitespace-nowrap">{pt('{translated} / {total} texts translated', { translated: r.translated, total: r.total })}</span>
                  {!r.isDefault && r.label !== r.name && <span className="hidden whitespace-nowrap lg:inline">· {r.label}</span>}
                </span>
              </span>
              <span className="ms-auto flex shrink-0 items-center gap-1">
                {!r.isDefault && <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setMaking(r)}>{pt('Make default')}</Button>}
                <Button variant="outline" size="sm" asChild><a href={adm(`/languages/${encodeURIComponent(r.code)}`)}><Languages />{pt('Translate')}</a></Button>
                {r.enabled && <Button variant="ghost" size="icon-sm" asChild><a href={sitePath(r)} target="_blank" rel="noopener" aria-label={pt('{name}: view on the site', { name: r.name })}><ExternalLink /></a></Button>}
                {!r.builtin && confirm !== r.code && <Button variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirm(r.code)} aria-label={pt('{name}: delete', { name: r.name })}><Trash2 /></Button>}
                {confirm === r.code && (
                  <>
                    <Button variant="destructive" size="sm" disabled={busy === r.code} onClick={() => remove(r)}>{pt('Delete')}</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>{pt('Cancel')}</Button>
                  </>
                )}
                <label className="ms-2 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                  <span className="hidden sm:inline">{r.enabled ? pt('On') : pt('Off')}</span>
                  <Switch checked={r.enabled} disabled={r.isDefault || busy === r.code} onCheckedChange={(v) => toggle(r, v)} aria-label={pt('{name}: show on the site', { name: r.name })} />
                </label>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{pt('Deleting a language removes only the language itself; translations of posts, entries and lists in that language are kept and come back if you add it again.')}</p>

      <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border bg-card p-5 shadow-tile">
        <div className="min-w-0">
          <label htmlFor="panel-language" className="font-medium">{pt('Panel language')}</label>
          <p id="panel-language-hint" className="text-[0.8125rem] text-muted-foreground">{pt('The language of this admin panel. Visitors are not affected.')}</p>
        </div>
        <select id="panel-language" aria-describedby="panel-language-hint" value={panelLocale()} disabled={busy !== null} onChange={(e) => void setPanel(e.target.value)} className={`${field} max-sm:h-11 sm:w-52`}>
          {panel.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
        </select>
      </section>

      <AlertDialog open={making !== null} onOpenChange={(o) => !o && !busy && setMaking(null)}>
        {making && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{pt('Make {label} the default language?', { label: making.label })}</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="grid gap-2 text-sm text-muted-foreground">
                  <p>{pt('{label} pages move to addresses without a prefix (/), and {label2} pages move under /{code}. Old addresses redirect to the new ones; no text is deleted, and you can switch back later.', { label: making.label, label2: current?.label, code: current?.code })}</p>
                  {making.untranslatedPosts > 0 && <p>{pt('{untranslatedPosts} published {untranslatedPosts|post has|posts have} no {label} translation; {untranslatedPosts|it appears|they appear} only on the pages of the language {untranslatedPosts|it was|they were} written in.', { untranslatedPosts: making.untranslatedPosts, label: making.label })}</p>}
                  <p>{pt('RSS readers will now see {label} posts at /rss.xml.', { label: making.label })}</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy !== null}>{pt('Cancel')}</AlertDialogCancel>
              <AlertDialogAction disabled={busy !== null} onClick={(e) => { e.preventDefault(); void makeDefault(making); }}>{busy === making.code && <Loader2 className="animate-spin" />}{pt('Make default')}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>

      <Dialog open={adding !== null} onOpenChange={(o) => !o && !busy && setAdding(null)}>
        {adding && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{pt('Add language')}</DialogTitle>
              <DialogDescription>{pt('The code appears in addresses (example.com/de). The language is added switched off; switch it on once the translations are ready.')}</DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="grid gap-4">
              <label className="grid gap-1.5">
                <span className={label}>{pt('Language code')}</span>
                <input
                  value={adding.code}
                  onChange={(e) => {
                    const code = e.target.value;
                    setAdding((a) => a && { ...a, code, dir: a.dirTouched ? a.dir : RTL.has(code.split('-')[0]!.toLowerCase()) ? 'rtl' : 'ltr' });
                  }}
                  list="dil-kodlari"
                  maxLength={20}
                  required
                  autoFocus
                  placeholder="de, fr, pt-BR…"
                  className={field}
                />
                <datalist id="dil-kodlari">{COMMON.filter((c) => !rows.some((r) => r.code === c)).map((c) => <option key={c} value={c}>{names(c).tr}</option>)}</datalist>
                {suggestion.tr && <span className="text-xs text-muted-foreground">{suggestion.tr}</span>}
              </label>
              <label className="grid gap-1.5">
                <span className={label}>{pt('Name shown in the language switcher')}</span>
                <input value={adding.name} onChange={(e) => setAdding((a) => a && { ...a, name: e.target.value })} maxLength={40} placeholder={suggestion.own || 'Deutsch'} className={field} />
                <span className="text-xs text-muted-foreground">{pt('Written in the language itself; if left empty, the suggested name is used.')}</span>
              </label>
              <div className="grid gap-1.5">
                <span className={label}>{pt('Text direction')}</span>
                <div><Segmented label={pt('Text direction')} value={adding.dir} onChange={(dir) => setAdding((a) => a && { ...a, dir, dirTouched: true })} options={[{ value: 'ltr', label: pt('Left to right') }, { value: 'rtl', label: pt('Right to left') }]} /></div>
              </div>
              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
              <DialogFooter>
                <Button type="button" variant="ghost" disabled={busy === 'add'} onClick={() => setAdding(null)}>{pt('Cancel')}</Button>
                <Button type="submit" disabled={busy === 'add' || !adding.code.trim()}>{busy === 'add' && <Loader2 className="animate-spin" />}{pt('Add')}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
