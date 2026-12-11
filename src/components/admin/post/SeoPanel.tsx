import { useState } from 'react';
import { ChevronDown, CircleAlert, CircleCheck, CircleX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SCORE_LABEL, scoreTone, type CheckStatus, type SeoReport } from '@/lib/seo-analysis';

export const TONE_VAR: Record<CheckStatus, string> = { good: 'var(--read)', ok: 'var(--caution)', bad: 'var(--destructive)' };
const ICON = { good: CircleCheck, ok: CircleAlert, bad: CircleX };

/** Puan halkası: 0–100, renk puana göre. */
export function ScoreRing({ score, size = 44, label = true }: { score: number; size?: number; label?: boolean }) {
  const tone = TONE_VAR[scoreTone(score)];
  const r = size / 2 - 3;
  const len = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`SEO puanı ${score} / 100`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={4} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth={4} strokeLinecap="round" strokeDasharray={`${(len * score) / 100} ${len}`} />
      </svg>
      {label && <span className="tnum absolute text-[0.8125rem] font-semibold">{score}</span>}
    </span>
  );
}

/** Düzenleyicinin üst çubuğundaki küçük puan rozeti. */
export function ScoreBadge({ score, onClick }: { score: number; onClick?: () => void }) {
  const tone = TONE_VAR[scoreTone(score)];
  return (
    <button
      type="button"
      onClick={onClick}
      title={`SEO puanı: ${score} / 100 (${SCORE_LABEL[scoreTone(score)]}). Ayrıntılar için tıklayın.`}
      className="tnum flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-semibold hover:bg-accent"
    >
      <span className="size-2 rounded-full" style={{ background: tone }} />
      SEO {score}
    </button>
  );
}

// Örnek odak kelime metnin dilindedir; çevirisi olmayan dilde İngilizcesi gösterilir.
const KEYWORD_HINT: Record<string, string> = { tr: 'ör. sinema salonu', en: 'e.g. movie theater' };

/** Rank Math benzeri SEO analizi: odak kelime, puan ve denetim grupları. */
export function SeoPanel({ report, keyword, onKeyword, suggestions, locale }: { report: SeoReport; keyword: string; onKeyword: (v: string) => void; suggestions: string[]; locale: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({ basic: true });
  const tone = scoreTone(report.score);
  const issues = report.groups.flatMap((g) => g.checks).filter((c) => c.status !== 'good').length;
  const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
  const current = keyword.split(',').map((k) => k.trim().toLocaleLowerCase(locale)).filter(Boolean);
  const offer = suggestions.filter((s) => !current.includes(s.toLocaleLowerCase(locale))).slice(0, 5);

  return (
    <div className="grid gap-3.5" id="seo-analizi">
      <div className="flex items-center gap-3">
        <ScoreRing score={report.score} />
        <div className="grid min-w-0">
          <span className="text-sm font-semibold" style={{ color: TONE_VAR[tone] }}>{SCORE_LABEL[tone]}</span>
          <span className="text-xs text-muted-foreground">{issues ? `${issues} öneri` : 'Bütün denetimler tamam'} · {report.stats.words} kelime</span>
        </div>
      </div>

      <label className="grid gap-1.5">
        <span className="text-[0.8125rem] font-medium text-muted-foreground">Odak anahtar kelime</span>
        <input value={keyword} onChange={(e) => onKeyword(e.target.value)} maxLength={200} placeholder={KEYWORD_HINT[locale] ?? KEYWORD_HINT.en} className={field} />
        <span className="text-xs text-muted-foreground">Yazının bulunmasını istediğiniz arama. Virgülle birden çok yazabilirsiniz; puan ilkine göre hesaplanır.</span>
        {offer.length > 0 && (
          <span className="flex flex-wrap items-center gap-1" aria-label="Etiketlerden öneri">
            <span className="text-xs text-muted-foreground">Etiketlerden:</span>
            {offer.map((t) => (
              <button key={t} type="button" onClick={() => onKeyword(current.length ? `${keyword.replace(/,\s*$/, '')}, ${t}` : t)} className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-solid hover:text-foreground">
                + {t}
              </button>
            ))}
          </span>
        )}
      </label>

      <div className="grid gap-1.5">
        {report.groups.map((g) => {
          const bad = g.checks.filter((c) => c.status === 'bad').length;
          const ok = g.checks.filter((c) => c.status === 'ok').length;
          const isOpen = open[g.id] ?? false;
          return (
            <section key={g.id} className="rounded-lg border">
              <button
                type="button"
                onClick={() => setOpen((o) => ({ ...o, [g.id]: !isOpen }))}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium hover:bg-accent/60"
              >
                <span className="flex-1">{g.title}</span>
                {bad > 0 && <span className="tnum rounded-full px-1.5 text-[0.7rem] font-semibold text-white dark:text-black" style={{ background: TONE_VAR.bad }}>{bad}</span>}
                {ok > 0 && <span className="tnum rounded-full px-1.5 text-[0.7rem] font-semibold text-white dark:text-black" style={{ background: TONE_VAR.ok }}>{ok}</span>}
                {!bad && !ok && <CircleCheck className="size-4" style={{ color: TONE_VAR.good }} aria-label="Tamam" />}
                <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
              </button>
              {isOpen && (
                <ul className="grid gap-2 border-t px-3 py-2.5">
                  {g.checks.map((c) => {
                    const Icon = ICON[c.status];
                    return (
                      <li key={c.id} className="flex gap-2 text-[0.8125rem] leading-snug">
                        <Icon className="mt-px size-4 shrink-0" style={{ color: TONE_VAR[c.status] }} aria-label={c.status === 'good' ? 'Tamam' : c.status === 'ok' ? 'Geliştirilebilir' : 'Eksik'} />
                        <span className="grid gap-0.5">
                          <span>{c.label}</span>
                          {c.hint && <span className="text-xs text-muted-foreground">{c.hint}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** Karakter sayacı ve ince ilerleme çubuğu: aralığın içindeyse yeşil, dışındaysa turuncu, çok aşıldıysa kırmızı. */
export function LengthMeter({ value, min, max, unit = 'karakter', hard }: { value: number; min: number; max: number; unit?: string; hard?: number }) {
  const status: CheckStatus = value === 0 ? 'bad' : value > (hard ?? max * 1.25) ? 'bad' : value < min || value > max ? 'ok' : 'good';
  const pct = Math.min(100, (value / (hard ?? max * 1.25)) * 100);
  return (
    <span className="grid gap-1">
      <span className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="block h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: TONE_VAR[status] }} />
      </span>
      <span className="tnum text-[0.7rem]" style={{ color: status === 'good' ? 'var(--muted-foreground)' : TONE_VAR[status] }}>
        {value} {unit} · önerilen {min}–{max}
      </span>
    </span>
  );
}
