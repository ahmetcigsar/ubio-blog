// Sunucu hata günlüğü: console.error'a yazılan son 50 hata bellekte tutulur; Sistem sayfasında listelenir, Özet'te
// "son 24 saatte N sunucu hatası" olarak görünür. Dış bir hata izleme hizmeti gerektirmez; sunucu yeniden başlayınca
// liste boşalır (kalıcı günlük Dokploy'un kapsayıcı günlüğündedir).
import { format } from 'node:util';

export interface LoggedError { at: number; text: string }
const g = globalThis as { __errorLog?: { items: LoggedError[]; installed: boolean } };
const state = (g.__errorLog ??= { items: [], installed: false });
const MAX = 50;

export function installErrorLog() {
  if (state.installed || process.env.VITEST) return;
  state.installed = true;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      state.items.push({ at: Date.now(), text: format(...args).slice(0, 1200) });
      if (state.items.length > MAX) state.items.splice(0, state.items.length - MAX);
    } catch {
      // günlüğe yazılamasa da asıl çıktı kaybolmasın
    }
    original(...args);
  };
}

export const recentErrors = () => [...state.items].reverse();
export const errorsSince = (ms: number) => state.items.filter((e) => e.at >= Date.now() - ms).length;
