// Düzgün kapanma: Dokploy yeni sürümü açarken eski kapsayıcıya SIGTERM gönderir (ardından ~10 sn içinde SIGKILL).
// Bu sürede yarım kalan işler (bülten teslimi, yedek yüklemesi) bitirilir, yenisi başlatılmaz; sonra WAL dosyası
// veritabanına işlenip bağlantı kapatılır. Geliştirmede Vite'ın kendi kapanışı kullanılır.
import { closeDatabase } from '@platform/database';
import { sqlite } from '../../db';
import { env } from './env';

type Waiter = () => Promise<unknown> | unknown;
const g = globalThis as { __lifecycle?: { draining: boolean; waiters: Set<Waiter>; installed: boolean } };
const state = (g.__lifecycle ??= { draining: false, waiters: new Set(), installed: false });

/** Kapanma başladı mı: uzun işler yeni adıma geçmeden buna bakar. */
export const shuttingDown = () => state.draining;

/** Kapanırken beklenecek iş (örn. süren gönderim). Kayıt kaldırma işlevi döner. */
export function onShutdown(fn: Waiter) {
  state.waiters.add(fn);
  return () => state.waiters.delete(fn);
}

const GRACE_MS = 8_000;

async function shutdown(signal: string) {
  if (state.draining) return;
  state.draining = true;
  console.log(`[shutdown] ${signal} received; waiting for running work.`);
  const all = Promise.allSettled([...state.waiters].map((fn) => Promise.resolve().then(fn)));
  await Promise.race([all, new Promise((r) => setTimeout(r, GRACE_MS))]);
  try {
    closeDatabase(sqlite);
  } catch (err) {
    console.error('[shutdown] database could not be closed:', err);
  }
  process.exit(0);
}

/** Sinyal dinleyicilerini bir kez kurar; yakalanmamış hataları günlüğe yazar. */
export function installShutdown() {
  if (state.installed || env.dev || process.env.VITEST) return;
  state.installed = true;
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => console.error('[error] unhandled promise rejection:', reason));
}
