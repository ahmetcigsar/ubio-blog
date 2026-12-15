import { panelLocale, pt } from '@/lib/pt';
import { adm } from '../../../lib/admin-path';
import { useSiteHost } from '../useSiteHost';
import { api } from '@/components/admin/api';
import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Progress } from '@/components/admin/ui/progress';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';

export interface MessageRow { key: string; own: string; en: string; file: string | null; value: string | null }

const field = 'w-full rounded-md border border-input bg-card px-3 py-2 text-[0.9375rem] leading-relaxed shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';

/** Anahtarların gruplanması: ilk parça bilinen bir ad alanıysa o, değilse "Genel". */
const GROUPS: Record<string, string> = {
  get nav() { return pt('Menu'); },
  get routes() { return pt('Addresses'); },
  get sectionIntro() { return pt('Section descriptions'); },
  get mail() { return pt('Emails'); },
  get footnotes() { return pt('Footnotes'); },
  get openOn() { return pt('External links'); },
  get themeNames() { return pt('Theme'); },
};
const groupOf = (key: string) => (key.includes('.') && GROUPS[key.split('.')[0]!] ? key.split('.')[0]! : '');
/** İletideki değişkenler: {n}, {name}… (ICU çoğul kalıbının içindekiler dahil). */
const varsOf = (s: string) => [...new Set([...s.matchAll(/\{\s*([A-Za-z_]\w*)/g)].map((m) => m[1]!))];

export default function MessageEditor({ code, name, dir, isDefault, rows: initial, total }: { code: string; name: string; dir: 'ltr' | 'rtl'; isDefault: boolean; rows: MessageRow[]; total: number }) {
  const host = useSiteHost();
  const [rows, setRows] = useState(initial);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Çevrilmemiş metin varsa sayfa onlarla açılır; hepsi çevriliyse gruplar katlı gelir (yüzlerce alan alt alta dizilmesin).
  const [filter, setFilter] = useState<'all' | 'missing' | 'routes'>(() => (initial.some((r) => !(r.value?.trim() || r.file)) ? 'missing' : 'all'));
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);

  // Dosyası olan dillerde (Türkçe, İngilizce) dosyadaki metin zaten çeviridir; panelde girilen onu geçersiz kılar.
  const current = (r: MessageRow) => draft[r.key] ?? r.value ?? '';
  const translated = (r: MessageRow) => Boolean(current(r).trim() || r.file);
  const done = rows.filter(translated).length;
  const changed = Object.keys(draft).filter((k) => (draft[k] ?? '') !== (rows.find((r) => r.key === k)?.value ?? ''));

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr');
    return rows.filter((r) => {
      if (filter === 'missing' && translated(r)) return false;
      if (filter === 'routes' && !r.key.startsWith('routes.')) return false;
      if (!needle) return true;
      return [r.key, r.own, r.en, current(r)].some((s) => s.toLocaleLowerCase('tr').includes(needle));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, q, draft]);

  const groups = useMemo(() => {
    const out = new Map<string, MessageRow[]>();
    for (const r of shown) {
      const g = groupOf(r.key);
      out.set(g, [...(out.get(g) ?? []), r]);
    }
    return [...out.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : 0));
  }, [shown]);

  const save = async () => {
    if (saving || !changed.length) return;
    setSaving(true);
    try {
      const messages = Object.fromEntries(changed.map((k) => [k, draft[k] ?? '']));
      const json = await api('/api/admin/language', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, messages }) }, pt('Could not be saved.'));
      const errs = (json.errors ?? {}) as Record<string, string>;
      // Kaydedilenler satırlara işlenir; hatalı olanlar taslakta kalır.
      setRows((rs) => rs.map((r) => (r.key in messages && !errs[r.key] ? { ...r, value: messages[r.key]?.trim() || null } : r)));
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => errs[k])));
      setErrors(errs);
      const bad = Object.keys(errs).length;
      if (bad) toast.error(pt('{bad} {bad|text|texts} could not be saved; correct the marked fields.', { bad }));
      else toast.success(pt('Translations saved'));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setSaving(false);
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild><a href={adm('/languages')}><ArrowLeft />{pt('Languages')}</a></Button>
        <span className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <Progress value={(done / Math.max(1, total)) * 100} className="h-1.5 w-32" aria-label={pt('Share translated')} />
          <span className="tnum">{pt('{done} / {total} texts translated', { done, total })}</span>
        </span>
      </div>
      <p className="max-w-2xl text-xs text-muted-foreground">
        {isDefault ? pt('A text left empty is shown with the default from the file.') : pt('A text left empty is shown in English. Leave names in {curly braces} as they are.')}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label={pt('Filter')} value={filter} onChange={setFilter} options={[{ value: 'all', label: pt('All') }, { value: 'missing', label: pt('Untranslated') }, { value: 'routes', label: pt('Addresses') }]} />
        <label className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search the texts')} className={cn(field, 'h-9 py-0 ps-8')} />
        </label>
      </div>

      {groups.length === 0 && <p className="rounded-2xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">{pt('No texts match this filter.')}</p>}

      {groups.map(([g, list]) => {
        // Arama ya da süzgeç varken bütün gruplar açık; "Tümü"nde gruplar dokununca açılır.
        const expanded = filter !== 'all' || Boolean(q.trim()) || groups.length === 1 || openGroups.has(g);
        const missing = list.filter((r) => !translated(r)).length;
        return (
        <section key={g} className="grid gap-2">
          <h2 className="text-sm font-semibold">
            <button type="button" aria-expanded={expanded} disabled={filter !== 'all' || Boolean(q.trim())}
              onClick={() => setOpenGroups((s) => { const n = new Set(s); if (n.has(g)) n.delete(g); else n.add(g); return n; })}
              className={cn('flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-start disabled:cursor-default', !expanded && 'border bg-card px-4 shadow-tile hover:bg-accent')}>
              <span className="flex-1">{g ? GROUPS[g] : pt('General')}</span>
              <span className="tnum text-xs font-normal text-muted-foreground">{missing > 0 ? <span className="font-semibold text-caution">{pt('{missing} missing ·', { missing })} </span> : null}{list.length}</span>
              {filter === 'all' && !q.trim() && <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', expanded && 'rotate-180')} />}
            </button>
          </h2>
          {expanded && <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
            {list.map((r) => {
              const vars = varsOf(r.own + r.en);
              const value = current(r);
              const isRoute = r.key.startsWith('routes.');
              const long = r.en.length > 70;
              return (
                <li key={r.key} className="grid gap-3 border-b px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                  <div className="min-w-0 text-[0.875rem]">
                    <p className="font-mono text-[0.75rem] text-muted-foreground">{r.key}</p>
                    <p className="mt-1 whitespace-pre-line" lang={r.own ? panelLocale() : 'en'}>{r.own || r.en}</p>
                    {r.own && code !== 'en' && <p className="mt-0.5 whitespace-pre-line text-muted-foreground" lang="en">{r.en}</p>}
                    {vars.length > 0 && (
                      <p className="mt-1.5 flex flex-wrap gap-1">
                        {vars.map((v) => <code key={v} className="rounded border px-1.5 py-0.5 text-[0.75rem]">{`{${v}}`}</code>)}
                      </p>
                    )}
                  </div>
                  <div className="grid content-start gap-1">
                    {long ? (
                      <textarea
                        value={value}
                        onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                        rows={Math.min(8, Math.max(2, Math.ceil((r.file ?? r.en).length / 60)))}
                        lang={code}
                        dir={dir}
                        placeholder={r.file ?? r.en}
                        aria-label={r.key}
                        aria-invalid={Boolean(errors[r.key])}
                        className={cn(field, errors[r.key] && 'border-destructive')}
                      />
                    ) : (
                      <input
                        value={value}
                        onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                        lang={code}
                        dir={isRoute ? 'ltr' : dir}
                        placeholder={r.file ?? r.en}
                        aria-label={r.key}
                        aria-invalid={Boolean(errors[r.key])}
                        className={cn(field, 'h-9 py-0', errors[r.key] && 'border-destructive')}
                      />
                    )}
                    {isRoute && r.key !== 'routes.page' && <span className="truncate text-xs text-muted-foreground">{host}{isDefault ? '' : `/${code}`}/{value.trim() || r.file || r.en}</span>}
                    {errors[r.key] && <span className="text-xs text-destructive" role="alert">{errors[r.key]}</span>}
                  </div>
                </li>
              );
            })}
          </ul>}
        </section>
        );
      })}

      <div className="sticky bottom-3 z-20 rounded-2xl border bg-card/90 px-4 py-3 shadow-tile backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">{changed.length ? pt('{changed} {changed|change|changes}', { changed: changed.length }) : pt('No changes')}</span>
          <span className="flex gap-2">
            {changed.length > 0 && <Button variant="ghost" disabled={saving} onClick={() => { setDraft({}); setErrors({}); }}>{pt('Cancel')}</Button>}
            <Button onClick={save} disabled={saving || !changed.length}>{saving && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
          </span>
        </div>
      </div>
    </div>
  );
}
