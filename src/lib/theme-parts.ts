// Kod temalarının bileşenleri: import.meta.glob ile toplanan dosyalardan temanınkini seçer. Glob'lar bileşeni çizen .astro
// dosyasında durur (bkz. layouts/Base.astro).
import type { AstroComponentFactory } from 'astro/runtime/server/index.js';

export type ThemeParts = Record<string, { default: AstroComponentFactory }>;

/** `src/themes/<klasör>/<ad>.astro`; tema o dosyayı yazmamışsa null. */
export const partOf = (parts: ThemeParts | undefined, dir: string, name: string) => parts?.[`/src/themes/${dir}/${name}.astro`]?.default ?? null;
