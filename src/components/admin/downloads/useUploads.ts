// Yükleme kuyruğu: dosyalar sırayla gönderilir; bekleyen ya da giden dosya iptal edilir, başarısız olan yeniden denenir.
import { pt } from '@/lib/pt';
import { useEffect, useRef, useState } from 'react';
import { sendFile, size, type DownloadState } from './shared';

export interface Upload { key: number; file: File; params: Record<string, string>; progress: number; status: 'waiting' | 'sending' | 'failed'; error?: string }

/** `onDone`: kuyruk bitince, bu turda yüklenen dosyaların kimlikleriyle çağrılır. */
export function useUploads({ limit, setState, onDone }: { limit: number; setState: (s: DownloadState) => void; onDone: (ids: number[]) => void }) {
  const [list, setList] = useState<Upload[]>([]);
  // Kuyruğun kendisi: çalışan döngü ekranın eski bir kopyasına bakmasın.
  const queue = useRef<Upload[]>([]);
  const cancel = useRef<{ key: number; stop: () => void } | null>(null);
  const running = useRef(false);
  const seq = useRef(0);
  const done = useRef(onDone);
  done.current = onDone;

  const update = (fn: (q: Upload[]) => Upload[]) => {
    queue.current = fn(queue.current);
    setList(queue.current);
  };
  const patch = (key: number, p: Partial<Upload>) => update((q) => q.map((u) => (u.key === key ? { ...u, ...p } : u)));

  const run = async () => {
    if (running.current) return;
    running.current = true;
    const ids: number[] = [];
    for (let u = queue.current.find((x) => x.status === 'waiting'); u; u = queue.current.find((x) => x.status === 'waiting')) {
      const { key, file, params } = u;
      patch(key, { status: 'sending', progress: 0, error: undefined });
      const sending = sendFile(file, params, (progress) => patch(key, { progress }));
      cancel.current = { key, stop: sending.cancel };
      try {
        const next = await sending.done;
        if (next) {
          setState(next);
          ids.push(next.id);
        }
        update((q) => q.filter((x) => x.key !== key));
      } catch (e) {
        patch(key, { status: 'failed', error: (e as Error).message });
      }
      cancel.current = null;
    }
    running.current = false;
    if (ids.length) done.current(ids);
  };

  const add = (files: File[], params: Record<string, string>) => {
    update((q) => [...q, ...files.map((file): Upload => ({
      key: ++seq.current, file, params, progress: 0,
      ...(file.size > limit ? { status: 'failed', error: pt('Larger than the upload limit ({limit}).', { limit: size(limit) }) } : { status: 'waiting' }),
    }))]);
    void run();
  };
  const remove = (key: number) => {
    if (cancel.current?.key === key) cancel.current.stop();
    else update((q) => q.filter((u) => u.key !== key));
  };
  const retry = (key: number) => {
    patch(key, { status: 'waiting', error: undefined });
    void run();
  };

  // Yükleme sürerken sekme kapatılırsa tarayıcı sorar.
  const busy = list.some((u) => u.status !== 'failed');
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  return { list, add, remove, retry, tooLarge: (u: Upload) => u.file.size > limit };
}
