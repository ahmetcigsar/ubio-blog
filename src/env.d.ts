declare namespace App {
  interface Locals {
    admin: boolean;
    locale: string;
    /** Adresin karşılığı olan sayfa dosyasının yolu (/posts/x); dilden bağımsız adreslerde yoktur (bkz. i18n → resolveLocalePath). */
    internal?: string;
    ip: string;
    /** Ziyaretçinin ülkesi (iki harf); yalnızca istek Cloudflare'den geldiyse bilinir. */
    country: string | null;
  }
}

/** Lucide ikonları: ad, çizim, öteki adları (bkz. scripts/vite-lucide.mjs). */
declare module 'virtual:lucide' {
  const icons: [name: string, nodes: import('./lib/menu').IconNode[], aliases: string][];
  export default icons;
}
