import { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import {
  DEFAULT_FAMILY, FONT_CATEGORIES, FONTS, ROLES, SIZE_MAX, SIZE_MIN, SYSTEM_FAMILY, defaultStyle, familyStack, familyWeights, fontById,
  isDefaultStyle, serializeTypography, type Role, type RoleKey, type RoleStyle, type Typography,
} from '@/lib/fonts';
import { cn } from '@/lib/utils';

const WEIGHT_NAMES: Record<number, string> = {
  100: 'İnce', 200: 'Çok hafif', 300: 'Hafif', 400: 'Normal', 500: 'Orta', 600: 'Yarı kalın', 700: 'Kalın', 800: 'Çok kalın', 900: 'Siyah',
};
const MONA = "'Mona Sans Variable', 'Site Sans Fallback', ui-sans-serif, system-ui, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

type Status = 'loading' | 'ready' | string;

/** Paneldeki önizleme için ailenin @font-face kurallarını bir kez ekler (dosyalar sunucuda hazırlanır). */
function useFontLoader(families: string[]) {
  const [status, setStatus] = useState<Record<string, Status>>({});
  useEffect(() => {
    for (const id of families) {
      if (!fontById(id) || status[id]) continue;
      setStatus((s) => ({ ...s, [id]: 'loading' }));
      fetch(`/api/yonetim/yazi-tipi?aile=${encodeURIComponent(id)}`)
        .then(async (res) => {
          const json = (await res.json().catch(() => ({}))) as { css?: string; error?: string };
          if (!res.ok || !json.css) throw new Error(json.error ?? 'Yazı tipi yüklenemedi.');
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

/** Site → Görünüm → Yazı tipleri: her yazı rolü için aile, kalınlık ve boyut; değer formun gizli alanıyla gider. */
export default function TypographyEditor({ initial, siteName }: { initial: Typography; siteName: string }) {
  const [t, setT] = useState<Typography>(initial);
  const used = useMemo(() => [...new Set(ROLES.map((r) => t[r.key].family))], [t]);
  const status = useFontLoader(used);
  const changed = ROLES.some((r) => !isDefaultStyle(t[r.key]));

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

  return (
    <div className="grid gap-3">
      <input type="hidden" name="typography" value={serializeTypography(t)} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-xs text-muted-foreground">
          Her yazı türü için ayrı aile, kalınlık ve boyut seçebilirsiniz. "Sitedeki kalınlıklar" her öğenin kendi kalınlığını korur; boyut, sitedeki boyutların yüzdesidir
          ve ekran genişliğine göre ölçeklenmeye devam eder. Yazı tipleri Google Fonts'tandır, hepsi açık lisanslıdır (SIL Open Font License) ve Türkçe harfleri taşır.
          Kaydedince dosyalar bir kez indirilip sitenizden sunulur; ziyaretçiler Google'a bağlanmaz.
        </p>
        {changed && (
          <button type="button" className="btn ghost small" onClick={() => setT(Object.fromEntries(ROLES.map((r) => [r.key, defaultStyle()])) as Typography)}>
            <RotateCcw className="size-3.5" /> Hepsini varsayılana döndür
          </button>
        )}
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {ROLES.map((role) => {
          const st = t[role.key];
          const weights = familyWeights(st.family);
          const s = status[st.family];
          const loading = Boolean(fontById(st.family)) && (s === undefined || s === 'loading');
          const failed = s && s !== 'loading' && s !== 'ready' ? s : null;
          const id = `typo-${role.key}`;
          return (
            <div key={role.key} className={cn('grid min-w-0 content-start gap-3 rounded-xl border p-4', !isDefaultStyle(st) && 'border-foreground/25')}>
              <div className="flex items-start justify-between gap-2">
                <div className="grid gap-0.5">
                  <span className="text-sm font-medium">{role.label}</span>
                  <span className="text-xs text-muted-foreground">{role.hint}</span>
                </div>
                {!isDefaultStyle(st) && (
                  <button type="button" className="btn ghost small !px-2" title="Varsayılana döndür" onClick={() => update(role.key, defaultStyle())}>
                    <RotateCcw className="size-3.5" /><span className="sr-only">{role.label}: varsayılana döndür</span>
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div className="field">
                  <label htmlFor={`${id}-family`}>Aile</label>
                  <select id={`${id}-family`} value={st.family} onChange={(e) => update(role.key, { family: e.target.value })}>
                    <option value={DEFAULT_FAMILY}>{role.defaultLabel} (varsayılan)</option>
                    <option value={SYSTEM_FAMILY}>Cihazın sistem yazısı</option>
                    {FONT_CATEGORIES.map((c) => (
                      <optgroup key={c.key} label={c.label}>
                        {FONTS.filter((f) => f.category === c.key).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`${id}-weight`}>Kalınlık</label>
                  <select id={`${id}-weight`} value={st.weight ?? ''} onChange={(e) => update(role.key, { weight: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Sitedeki kalınlıklar</option>
                    {weights.map((w) => <option key={w} value={w}>{w} · {WEIGHT_NAMES[w]}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`${id}-size`} className="text-[0.8125rem] font-medium text-muted-foreground">Boyut</label>
                  <output htmlFor={`${id}-size`} className="text-sm tabular-nums">%{st.size}</output>
                </div>
                <input id={`${id}-size`} type="range" min={SIZE_MIN} max={SIZE_MAX} step={5} value={st.size} className="w-full accent-[var(--write)]"
                  onChange={(e) => update(role.key, { size: Number(e.target.value) })} />
              </div>

              <div className="relative min-h-16 overflow-hidden rounded-lg border bg-background px-4 py-3" aria-live="polite">
                <p
                  lang="tr"
                  className={cn('break-words transition-opacity', loading && 'opacity-40')}
                  style={{
                    fontFamily: stackOf(role),
                    fontWeight: st.weight ?? role.defaultWeight,
                    fontSize: `calc(${role.previewSize} * ${st.size / 100})`,
                    lineHeight: role.key === 'head' ? 1.05 : role.key === 'sub' ? 1.2 : 1.5,
                    letterSpacing: role.key === 'head' ? '-0.03em' : role.key === 'sub' ? '-0.015em' : undefined,
                  }}
                >
                  {role.key === 'brand' ? siteName || role.sample : role.sample}
                </p>
                {loading && <span className="absolute end-3 top-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Hazırlanıyor</span>}
                {failed && <p className="mt-2 text-xs text-destructive">{failed}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
