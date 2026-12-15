import { panelLocale, panelPercent, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2, RotateCcw } from 'lucide-react';
import {
  DEFAULT_FAMILY, FONT_CATEGORIES, FONTS, ROLES, SIZE_MAX, SIZE_MIN, SYSTEM_FAMILY, defaultStyle, familyStack, familyWeights, fontById,
  isDefaultStyle, serializeTypography, type Role, type RoleKey, type RoleStyle, type Typography,
} from '@/lib/fonts';
import { cn } from '@/lib/utils';

const WEIGHT_NAMES: Record<number, string> = {
  get 100() { return pt('Thin'); }, get 200() { return pt('Extra light'); }, get 300() { return pt('Light ##weight'); }, get 400() { return pt('Normal'); }, get 500() { return pt('Medium'); }, get 600() { return pt('Semibold'); }, get 700() { return pt('Bold'); }, get 800() { return pt('Extra bold'); }, get 900() { return pt('Black'); },
};
const MONA = "'Mona Sans Variable', 'Site Sans Fallback', ui-sans-serif, system-ui, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
/** Her zaman görünen roller; diğerleri "Diğer yazı türleri" altında. */
const PRIMARY: RoleKey[] = ['head', 'body'];

type Status = 'loading' | 'ready' | string;

/** Paneldeki önizleme için ailenin @font-face kurallarını bir kez ekler (dosyalar sunucuda hazırlanır). */
function useFontLoader(families: string[]) {
  const [status, setStatus] = useState<Record<string, Status>>({});
  useEffect(() => {
    for (const id of families) {
      if (!fontById(id) || status[id]) continue;
      setStatus((s) => ({ ...s, [id]: 'loading' }));
      fetch(`/api/admin/font?aile=${encodeURIComponent(id)}`)
        .then(async (res) => {
          const json = (await res.json().catch(() => ({}))) as { css?: string; error?: string };
          if (!res.ok || !json.css) throw new Error(json.error ?? pt('The typeface could not be loaded.'));
          const style = document.createElement('style');
          style.dataset.font = id;
          style.textContent = json.css;
          document.head.append(style);
          await document.fonts.load(`400 1em "${fontById(id)!.name}"`).catch(() => {});
          setStatus((s) => ({ ...s, [id]: 'ready' }));
        })
        .catch((err: Error) => setStatus((s) => ({ ...s, [id]: err.message })));
    }
  }, [families.join(',')]);
  return status;
}

/** Site → Görünüm → Yazı tipleri: her yazı türü bir satır; satıra tıklayınca aile, kalınlık ve boyut açılır.
 *  Değer formun gizli alanıyla gider. */
export default function TypographyEditor({ initial, siteName }: { initial: Typography; siteName: string }) {
  const [t, setT] = useState<Typography>(initial);
  const [open, setOpen] = useState<RoleKey | null>(null);
  const [more, setMore] = useState(() => ROLES.some((r) => !PRIMARY.includes(r.key) && !isDefaultStyle(initial[r.key])));
  const used = useMemo(() => [...new Set(ROLES.map((r) => t[r.key].family))], [t]);
  const status = useFontLoader(used);
  const changed = ROLES.some((r) => !isDefaultStyle(t[r.key]));
  // Düğmeyle yapılan değişiklikler (varsayılana döndürme) girdi olayı üretmez: formun kaydet çubuğuna haber verilir.
  const field = useRef<HTMLInputElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    field.current?.form?.dispatchEvent(new Event('admin:dirty'));
  }, [t]);

  const update = (key: RoleKey, patch: Partial<RoleStyle>) =>
    setT((prev) => {
      const next = { ...prev[key], ...patch };
      // Yeni ailede olmayan kalınlık sitedeki kalınlıklara döner.
      if (next.weight !== null && !familyWeights(next.family).includes(next.weight)) next.weight = null;
      return { ...prev, [key]: next };
    });

  /** Rolün önizlemedeki yazı ailesi: varsayılanda alıntı yazı rolünü, kod sistemin mono yazısını izler. */
  const stackOf = (role: Role): string => {
    const st = t[role.key];
    if (st.family !== DEFAULT_FAMILY) return familyStack(st.family) ?? MONA;
    if (role.key === 'code') return MONO;
    if (role.key === 'quote') return stackOf(ROLES.find((r) => r.key === 'body')!);
    return MONA;
  };
  const familyName = (role: Role, st: RoleStyle) =>
    st.family === DEFAULT_FAMILY ? role.defaultLabel : st.family === SYSTEM_FAMILY ? pt('System font') : fontById(st.family)!.name;
  const summary = (role: Role, st: RoleStyle) =>
    [familyName(role, st), st.weight ? `${st.weight}` : null, st.size !== 100 ? panelPercent(st.size) : null].filter(Boolean).join(' · ');

  const row = (role: Role) => {
    const st = t[role.key];
    const isOpen = open === role.key;
    const weights = familyWeights(st.family);
    const s = status[st.family];
    const loading = Boolean(fontById(st.family)) && (s === undefined || s === 'loading');
    const failed = s && s !== 'loading' && s !== 'ready' ? s : null;
    const id = `typo-${role.key}`;
    const sample = role.key === 'brand' ? siteName || role.sample : role.sample;
    const previewStyle = {
      fontFamily: stackOf(role),
      fontWeight: st.weight ?? role.defaultWeight,
      letterSpacing: role.key === 'head' ? '-0.03em' : role.key === 'sub' ? '-0.015em' : undefined,
    };
    return (
      <li key={role.key} className={cn('border-b last:border-b-0', isOpen && 'bg-muted/40')}>
        <button type="button" aria-expanded={isOpen} aria-controls={`${id}-panel`} onClick={() => setOpen(isOpen ? null : role.key)}
          className="grid w-full grid-cols-[8.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-start hover:bg-accent/60 max-sm:grid-cols-[minmax(0,1fr)_auto]">
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">{role.label}</span>
            <span className={cn('truncate text-xs', isDefaultStyle(st) ? 'text-muted-foreground' : 'text-foreground')}>{summary(role, st)}</span>
          </span>
          <span className={cn('truncate text-lg max-sm:hidden', loading && 'opacity-40', isOpen && 'invisible')} style={previewStyle} lang={panelLocale()}>{sample}</span>
          <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
        </button>
        {isOpen && (
          <div id={`${id}-panel`} className="grid gap-4 px-4 pt-1 pb-4">
            <p className="text-xs text-muted-foreground">{role.hint}</p>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div className="field">
                <label htmlFor={`${id}-family`}>{pt('Family')}</label>
                <select id={`${id}-family`} value={st.family} onChange={(e) => update(role.key, { family: e.target.value })}>
                  <option value={DEFAULT_FAMILY}>{pt('{defaultLabel} (default)', { defaultLabel: role.defaultLabel })}</option>
                  <option value={SYSTEM_FAMILY}>{pt('The device’s system font')}</option>
                  {FONT_CATEGORIES.map((c) => (
                    <optgroup key={c.key} label={c.label}>
                      {FONTS.filter((f) => f.category === c.key).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${id}-weight`}>{pt('Weight')}</label>
                <select id={`${id}-weight`} value={st.weight ?? ''} onChange={(e) => update(role.key, { weight: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">{pt('As on the site')}</option>
                  {weights.map((w) => <option key={w} value={w}>{w} · {WEIGHT_NAMES[w]}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${id}-size`}><Rich text={pt('Size <0>{size}%</0>', { size: st.size })} tags={[<span className="tabular-nums text-foreground" />]} /></label>
                <input id={`${id}-size`} type="range" min={SIZE_MIN} max={SIZE_MAX} step={5} value={st.size} className="mt-2.5 w-full accent-[var(--write)]"
                  onChange={(e) => update(role.key, { size: Number(e.target.value) })} />
              </div>
            </div>
            <div className="relative overflow-hidden rounded-lg border bg-background px-4 py-3" aria-live="polite">
              <p lang={panelLocale()} className={cn('break-words transition-opacity', loading && 'opacity-40')}
                style={{ ...previewStyle, fontSize: `calc(${role.previewSize} * ${st.size / 100})`, lineHeight: role.key === 'head' ? 1.05 : role.key === 'sub' ? 1.2 : 1.5 }}>
                {sample}
              </p>
              {loading && <span className="absolute end-3 top-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> {pt('Getting ready')}</span>}
              {failed && <p className="mt-2 text-xs text-destructive">{failed}</p>}
            </div>
            {!isDefaultStyle(st) && (
              <div><button type="button" className="btn ghost small" onClick={() => update(role.key, defaultStyle())}><RotateCcw className="size-3.5" /> {pt('Reset to default')}</button></div>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="grid gap-3">
      <input ref={field} type="hidden" name="typography" value={serializeTypography(t)} />
      <p className="text-xs text-muted-foreground">
        {pt('Google Fonts families with open licences; once saved they are served from your site and visitors do not connect to Google. Size is a percentage of the sizes on the site.')}
      </p>
      <ul className="overflow-hidden rounded-xl border">{ROLES.filter((r) => PRIMARY.includes(r.key)).map(row)}</ul>
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} /> {pt('Other typefaces ({v1})', { v1: ROLES.length - PRIMARY.length })}
      </button>
      {more && <ul className="overflow-hidden rounded-xl border">{ROLES.filter((r) => !PRIMARY.includes(r.key)).map(row)}</ul>}
      {changed && (
        <div>
          <button type="button" className="btn ghost small" onClick={() => setT(Object.fromEntries(ROLES.map((r) => [r.key, defaultStyle()])) as Typography)}>
            <RotateCcw className="size-3.5" /> {pt('Reset all to default')}
          </button>
        </div>
      )}
    </div>
  );
}
