// SEO modülünün uzun işleri (site taraması, Search Console eşitlemesi, dizin denetimi, sayfa hızı) arka planda çalışır:
// panel isteği işi başlatıp hemen döner, sayfa iş bitene kadar durumu sorar. Böylece Cloudflare'in 100 saniyelik
// sınırına takılmazlar. Aynı türden iş aynı anda bir kez çalışır (zamanlanmış işler de buradan geçer).
// Son sonuç `settings` tablosunda `seoJob:<tür>` anahtarında saklanır (sunucu yeniden başlasa da görünsün).
import { pt } from '../pt';
import { getSettings, setSetting } from './content';

export type JobKind = 'tarama' | 'eslestir' | 'dizin' | 'hiz';
export const JOB_LABEL: Record<JobKind, string> = { get tarama() { return pt('Site scan'); }, get eslestir() { return pt('Search Console sync'); }, get dizin() { return pt('Index check'); }, get hiz() { return pt('Page speed measurement'); } };
export interface JobState { kind: JobKind; startedAt: number; finishedAt?: number; ok?: boolean; message?: string }

const g = globalThis as { __seoJobs?: Map<JobKind, JobState>; __seoJobRuns?: Map<JobKind, Promise<unknown>> };
const running = (g.__seoJobs ??= new Map());
const promises = (g.__seoJobRuns ??= new Map());

export const isRunning = (kind: JobKind) => running.has(kind);

/** İşi başlatır; aynı türden iş sürüyorsa yenisini başlatmaz ve sürenin sonucunu bekletir.
 *  `fn` kullanıcıya gösterilecek kısa bir sonuç cümlesi döndürür. */
export function startJob<T>(kind: JobKind, fn: () => Promise<{ message: string; value?: T }>): Promise<T | undefined> {
  const current = promises.get(kind);
  if (current) return current as Promise<T | undefined>;
  const state: JobState = { kind, startedAt: Date.now() };
  running.set(kind, state);
  const run = fn()
    .then(({ message, value }) => {
      finish({ ...state, finishedAt: Date.now(), ok: true, message });
      return value;
    })
    .catch((err: unknown) => {
      finish({ ...state, finishedAt: Date.now(), ok: false, message: (err as Error).message?.slice(0, 300) || pt('Unknown error.') });
      return undefined;
    });
  promises.set(kind, run);
  return run;
}

function finish(state: JobState) {
  running.delete(state.kind);
  promises.delete(state.kind);
  setSetting(`seoJob:${state.kind}`, JSON.stringify(state));
}

/** Süren işler ve son biten işler (en yeni önce). */
export function jobStates(): { running: JobState[]; finished: JobState[] } {
  const s = getSettings();
  const finished = (Object.keys(JOB_LABEL) as JobKind[])
    .map((k) => {
      try {
        return s[`seoJob:${k}`] ? (JSON.parse(s[`seoJob:${k}`]!) as JobState) : null;
      } catch {
        return null;
      }
    })
    .filter((x): x is JobState => Boolean(x))
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  return { running: [...running.values()], finished };
}
