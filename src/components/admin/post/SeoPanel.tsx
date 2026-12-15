import { panelTag, pt } from '@/lib/pt';
import { timeZone } from '../../../lib/time';
import { useEffect, useState } from 'react';
import { Check, ChevronDown, CircleAlert, CircleCheck, CircleX, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SCORE_LABEL, scoreTone, type CheckStatus, type SeoReport } from '@/lib/seo-analysis';
import { plainCommas } from '@/lib/words';

export const TONE_VAR: Record<CheckStatus, string> = { good: 'var(--read)', ok: 'var(--caution)', bad: 'var(--destructive)' };
const ICON = { good: CircleCheck, ok: CircleAlert, bad: CircleX };

/** Puan halkası: 0–100, renk puana göre. */
export function ScoreRing({ score, size = 44, label = true }: { score: number; size?: number; label?: boolean }) {
  const tone = TONE_VAR[scoreTone(score)];
  const r = size / 2 - 3;
  const len = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={pt('SEO score {score} / 100', { score })}>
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
      title={pt('SEO score: {score} / 100 ({v2}). Click for details.', { score, v2: SCORE_LABEL[scoreTone(score)] })}
      className="tnum flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-semibold hover:bg-accent"
    >
      <span className="size-2 rounded-full" style={{ background: tone }} />
      {pt('SEO {score}', { score })}
    </button>
  );
}

// Örnek odak kelime metnin dilindedir; çevirisi olmayan dilde İngilizcesi gösterilir.
const KEYWORD_HINT: Record<string, string> = { tr: 'ör. sinema salonu', en: 'e.g. movie theater' };

/** Rank Math benzeri SEO analizi: odak kelime, puan ve denetim grupları. */
export function SeoPanel({ report, keyword, onKeyword, suggestions, locale }: { report: SeoReport; keyword: string; onKeyword: (v: string) => void; suggestions: string[]; locale: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({ basic: true });
  const tone = scoreTone(report.score);
  // Ağırlığı olmayan (bilgi amaçlı) denetimler öneri sayılmaz: ör. isteğe bağlı odak kelime.
  const issues = report.groups.flatMap((g) => g.checks).filter((c) => c.status !== 'good' && c.weight > 0).length;
  const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
  const current = keyword.split(',').map((k) => k.trim().toLocaleLowerCase(locale)).filter(Boolean);
  const offer = suggestions.filter((s) => !current.includes(s.toLocaleLowerCase(locale))).slice(0, 5);

  return (
    <div className="grid gap-3.5" id="seo-analizi">
      <div className="flex items-center gap-3">
        <ScoreRing score={report.score} />
        <div className="grid min-w-0">
          <span className="text-sm font-semibold" style={{ color: TONE_VAR[tone] }}>{SCORE_LABEL[tone]}</span>
          <span className="text-xs text-muted-foreground">{pt('{v1} · {words} {words|word|words}', { v1: issues ? pt('{issues} {issues|suggestion|suggestions}', { issues }) : pt('All checks passed'), words: report.stats.words })}</span>
        </div>
      </div>

      <label className="grid gap-1.5">
        <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Focus keyword')}</span>
        <input value={keyword} onChange={(e) => onKeyword(plainCommas(e.target.value))} maxLength={200} placeholder={KEYWORD_HINT[locale] ?? KEYWORD_HINT.en} className={field} />
        <span className="text-xs text-muted-foreground">{pt('Optional: the search you want this post to be found for. Filling it in turns on the keyword checks; you can enter several separated by commas, and the score uses the first.')}</span>
        {offer.length > 0 && (
          <span className="flex flex-wrap items-center gap-1" aria-label={pt('Suggested from tags')}>
            <span className="text-xs text-muted-foreground">{pt('From tags:')}</span>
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
                className="flex w-full items-center gap-2 px-3 py-2 text-start text-sm font-medium hover:bg-accent/60"
              >
                <span className="flex-1">{g.title}</span>
                {bad > 0 && <span className="tnum rounded-full px-1.5 text-[0.7rem] font-semibold text-white dark:text-black" style={{ background: TONE_VAR.bad }}>{bad}</span>}
                {ok > 0 && <span className="tnum rounded-full px-1.5 text-[0.7rem] font-semibold text-white dark:text-black" style={{ background: TONE_VAR.ok }}>{ok}</span>}
                {!bad && !ok && <CircleCheck className="size-4" style={{ color: TONE_VAR.good }} aria-label={pt('OK')} />}
                <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
              </button>
              {isOpen && (
                <ul className="grid gap-2 border-t px-3 py-2.5">
                  {g.checks.map((c) => {
                    const Icon = ICON[c.status];
                    return (
                      <li key={c.id} className="flex gap-2 text-[0.8125rem] leading-snug">
                        <Icon className="mt-px size-4 shrink-0" style={{ color: TONE_VAR[c.status] }} aria-label={c.status === 'good' ? pt('OK') : c.status === 'ok' ? pt('Could be improved') : pt('Missing')} />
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
export function LengthMeter({ value, min, max, hard }: { value: number; min: number; max: number; hard?: number }) {
  const status: CheckStatus = value === 0 ? 'bad' : value > (hard ?? max * 1.25) ? 'bad' : value < min || value > max ? 'ok' : 'good';
  const pct = Math.min(100, (value / (hard ?? max * 1.25)) * 100);
  return (
    <span className="grid gap-1">
      <span className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="block h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: TONE_VAR[status] }} />
      </span>
      <span className="tnum text-[0.7rem]" style={{ color: status === 'good' ? 'var(--muted-foreground)' : TONE_VAR[status] }}>
        {pt('{value} {value|character|characters} · recommended {min}–{max}', { value, min, max })}
      </span>
    </span>
  );
}

/** İç bağlantı önerisi için yayındaki bir yazı. */
export interface LinkTarget { postId: number; locale: string; title: string; path: string; keyword: string; tags: string[] }

const words = (s: string, locale: string) => s.toLocaleLowerCase(locale).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);

/** Yazının metnine ve etiketlerine göre bağlantı verilebilecek yazılar: ortak etiket, metinde geçen odak kelime
 *  ve başlık kelimeleri puanlanır; zaten bağlantı verilmiş olanlar önerilmez. Markdown bağlantısı kopyalanır. */
export function LinkSuggestions({ pool, postId, locale, body, tags, keyword }: { pool: LinkTarget[]; postId: number | null; locale: string; body: string; tags: string[]; keyword: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  // Metinde adı geçen ama bağlantısı verilmemiş kayıtlar (film, kitap, albüm…): sunucuda aranır, yazmayı bırakınca yenilenir.
  const [mentions, setMentions] = useState<{ title: string; path: string }[]>([]);
  useEffect(() => {
    if (body.trim().length < 20) return setMentions([]);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/mentions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body, locale }), signal: ctrl.signal });
        if (res.ok) setMentions((await res.json()).items ?? []);
      } catch {
        /* öneri gelmezse liste boş kalır */
      }
    }, 1200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [body, locale]);
  const text = body.toLocaleLowerCase(locale);
  const bodyWords = new Set(words(body, locale));
  const own = new Set(tags.map((t) => t.toLocaleLowerCase(locale)));
  const mine = keyword.split(',')[0]?.trim().toLocaleLowerCase(locale) ?? '';
  const ranked = pool
    .filter((p) => p.locale === locale && p.postId !== postId && !body.includes(`](${p.path}`) && !body.includes(`href="${p.path}"`))
    .map((p) => {
      const kw = p.keyword.toLocaleLowerCase(locale);
      const score =
        p.tags.filter((t) => own.has(t.toLocaleLowerCase(locale))).length * 3 +
        (kw && text.includes(kw) ? 4 : 0) +
        (kw && kw === mine ? -10 : 0) +
        words(p.title, locale).filter((w) => bodyWords.has(w)).length;
      return { ...p, score };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  if (!pool.some((p) => p.locale === locale && p.postId !== postId) && !mentions.length) return null;
  const copy = async (p: { title: string; path: string }) => {
    await navigator.clipboard.writeText(`[${p.title}](${p.path})`).catch(() => {});
    setCopied(p.path);
    setTimeout(() => setCopied((c) => (c === p.path ? null : c)), 1500);
  };
  return (
    <div className="mt-3.5 grid gap-1.5 border-t pt-3.5">
      <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Internal link suggestions')}</span>
      {ranked.length === 0 ? (
        <span className="text-xs text-muted-foreground">{pt('No posts match the text and tags. Suggestions appear as the post grows.')}</span>
      ) : (
        <ul className="grid gap-1">
          {ranked.map((p) => (
            <li key={p.path}>
              <button type="button" onClick={() => copy(p)} title={pt('Copy the Markdown link')} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[0.8125rem] hover:bg-accent">
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                {copied === p.path ? <Check className="size-3.5 shrink-0" style={{ color: TONE_VAR.good }} /> : <Copy className="size-3.5 shrink-0 text-muted-foreground" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {mentions.length > 0 && (
        <>
          <span className="mt-1.5 text-[0.8125rem] font-medium text-muted-foreground">{pt('Entries mentioned in the text')}</span>
          <ul className="grid gap-1">
            {mentions.map((p) => (
              <li key={p.path}>
                <button type="button" onClick={() => copy(p)} title={pt('Copy the Markdown link')} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[0.8125rem] hover:bg-accent">
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  {copied === p.path ? <Check className="size-3.5 shrink-0" style={{ color: TONE_VAR.good }} /> : <Copy className="size-3.5 shrink-0 text-muted-foreground" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <span className="text-xs text-muted-foreground">{pt('Click to copy the link, then paste it where it fits in the text. Links between posts and entries keep readers on the site and help search engines understand it; linked entries are also added to the post’s schema as "mentions".')}</span>
    </div>
  );
}

/** Search Console'dan bir sorgu: tıklama, gösterim, tıklanma oranı (0–1) ve ortalama sıra. */
export interface SearchQuery { query: string; clicks: number; impressions: number; ctr: number; position: number }

/** Yazıyı getiren gerçek aramalar (Search Console, son 90 gün). Odak kelime seçmeye yardım eder. */
export function SearchQueries({ rows, keyword, onKeyword, locale }: { rows: SearchQuery[]; keyword: string; onKeyword: (v: string) => void; locale: string }) {
  if (!rows.length) return null;
  const current = keyword.split(',').map((k) => k.trim().toLocaleLowerCase(locale)).filter(Boolean);
  return (
    <div className="mt-3.5 grid gap-1.5 border-t pt-3.5">
      <span className="flex items-baseline justify-between gap-2"><span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Searches that bring readers to this post')}</span><span className="text-[0.7rem] text-muted-foreground">{pt('Search Console · 90 days')}</span></span>
      <table className="w-full text-[0.8125rem]">
        <thead className="text-start text-[0.7rem] text-muted-foreground"><tr><th className="py-1 font-medium">{pt('Query')}</th><th className="py-1 text-end font-medium" title={pt('Clicks / impressions')}>{pt('Clicks ##short')}</th><th className="py-1 text-end font-medium" title={pt('Average position')}>{pt('Pos.')}</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const used = current.includes(r.query.toLocaleLowerCase(locale));
            return (
              <tr key={r.query} className="border-t">
                <td className="max-w-0 py-1 pe-2">
                  <button type="button" disabled={used} onClick={() => onKeyword(current.length ? `${keyword.replace(/,\s*$/, '')}, ${r.query}` : r.query)} title={used ? pt('In the focus keywords') : pt('Add to the focus keywords')} className="block w-full truncate text-start hover:underline disabled:no-underline disabled:opacity-60">{r.query}</button>
                </td>
                <td className="tnum py-1 text-end whitespace-nowrap">{r.clicks}<span className="text-muted-foreground"> / {r.impressions}</span></td>
                <td className="tnum py-1 text-end">{r.position.toLocaleString(panelTag(), { maximumFractionDigits: 1 })}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Odak kelimenin günlük sırası (Search Console). */
export interface KeywordRank { keyword: string; points: { day: string; position: number }[] }

/** Odak kelimedeki sıranın seyri: küçük çizgi (üst = daha iyi sıra), son sıra ve dönem başına göre değişim. */
export function KeywordRankChart({ rank, marks = [] }: { rank: KeywordRank | null; marks?: string[] }) {
  if (!rank) return null;
  const pts = rank.points;
  const head = (
    <span className="flex items-baseline justify-between gap-2">
      <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Position for “{keyword}”', { keyword: rank.keyword })}</span>
      <span className="text-[0.7rem] text-muted-foreground">{pt('Search Console · 90 days')}</span>
    </span>
  );
  if (pts.length < 2) {
    return (
      <div className="mt-3.5 grid gap-1 border-t pt-3.5">
        {head}
        <span className="text-xs text-muted-foreground">{pts.length ? pt('Seen only on {day}, at position {position}.', { day: pts[0]!.day, position: pts[0]!.position }) : pt('Not seen in search for this keyword yet.')}</span>
      </div>
    );
  }
  const vals = pts.map((p) => p.position);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const line = pts.map((p, i) => `${((i / (pts.length - 1)) * 100).toFixed(2)},${(((p.position - min) / span) * 24).toFixed(2)}`).join(' ');
  const last = pts.at(-1)!.position, first = pts[0]!.position;
  const diff = Math.round((first - last) * 10) / 10;
  return (
    <div className="mt-3.5 grid gap-1.5 border-t pt-3.5">
      {head}
      <div className="flex items-center gap-3">
        <svg viewBox="0 -2 100 28" preserveAspectRatio="none" className="h-10 min-w-0 flex-1" role="img" aria-label={pt('Position {first} → {last}', { first, last })}>
          {/* Arama başlığı ya da açıklaması değişikliği günleri */}
          {marks.filter((m) => m >= pts[0]!.day && m <= pts.at(-1)!.day).map((m) => {
            const i = pts.findIndex((p) => p.day >= m);
            const x = ((i < 0 ? pts.length - 1 : i) / (pts.length - 1)) * 100;
            return <line key={m} x1={x} x2={x} y1={-2} y2={26} stroke="var(--caution)" strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />;
          })}
          <polyline points={line} fill="none" stroke="var(--write)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="grid text-end">
          <span className="tnum text-lg font-bold leading-none">{last.toLocaleString(panelTag(), { maximumFractionDigits: 1 })}</span>
          <span className="tnum text-[0.7rem]" style={{ color: diff > 0 ? TONE_VAR.good : diff < 0 ? TONE_VAR.bad : undefined }}>{diff > 0 ? `↑ ${diff}` : diff < 0 ? `↓ ${-diff}` : pt('no change')}</span>
        </span>
      </div>
    </div>
  );
}

/** Google'ın URL denetimi sonucu (SEO → Search Console → Dizin durumu). */
export interface IndexState { label: string; verdict: string; coverage: string; lastCrawl: string | null; checked: string }

const shortDate = (iso: string) => new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeZone: timeZone() }).format(new Date(iso));

export function IndexLine({ state }: { state: IndexState | null }) {
  if (!state) return null;
  const tone = state.verdict === 'PASS' ? TONE_VAR.good : state.verdict === 'FAIL' ? TONE_VAR.bad : TONE_VAR.ok;
  return (
    <div className="mt-3.5 grid gap-0.5 border-t pt-3.5 text-[0.8125rem]">
      <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: tone }} /><span className="font-medium">Google: {state.label}</span></span>
      <span className="text-xs text-muted-foreground">{[state.coverage, state.lastCrawl ? pt('last crawled {lastCrawl}', { lastCrawl: shortDate(state.lastCrawl) }) : null, pt('checked {date}', { date: shortDate(state.checked) })].filter(Boolean).join(' · ')}</span>
    </div>
  );
}

/** Arama başlığı ya da açıklaması değişikliği ve Search Console'a göre etkisi (önce/sonra, günlük tıklama). */
export interface SeoChange {
  label: string;
  at: string;
  day: string;
  waitDays: number | null;
  before: { perDay: number; ctr: number; position: number | null } | null;
  after: { perDay: number; ctr: number; position: number | null } | null;
}

export function ChangeImpact({ changes }: { changes: SeoChange[] }) {
  if (!changes.length) return null;
  const n = (v: number) => v.toLocaleString(panelTag(), { maximumFractionDigits: 1 });
  return (
    <div className="mt-3.5 grid gap-1.5 border-t pt-3.5">
      <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Effect of changes')}</span>
      <ul className="grid gap-1.5">
        {changes.map((c) => {
          const diff = c.before && c.after && c.before.perDay ? (c.after.perDay - c.before.perDay) / c.before.perDay : null;
          return (
            <li key={c.at + c.label} className="grid text-xs">
              <span>{c.label} · {shortDate(c.at)}</span>
              <span className="tnum text-muted-foreground">
                {c.waitDays === null ? pt('No Search Console data.')
                  : !c.after ? pt('Can be measured in {waitDays} {waitDays|day|days}.', { waitDays: c.waitDays })
                  : <>{pt('clicks/day {perDay} → {perDay2}', { perDay: n(c.before!.perDay), perDay2: n(c.after.perDay) })}{diff !== null && <b className="ms-1 font-semibold" style={{ color: diff >= 0 ? TONE_VAR.good : TONE_VAR.bad }}>{diff > 0 ? '+' : ''}{Math.round(diff * 100)}%</b>}{c.after.position !== null && c.before?.position !== null ? pt(' · position {position} → {position2}', { position: n(c.before!.position!), position2: n(c.after.position) }) : ''}</>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
