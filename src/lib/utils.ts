import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// `text-ui` renk değil boydur (bkz. styles/admin.css).
const twMerge = extendTailwindMerge({ extend: { theme: { text: ['ui'] } } });

/** Tailwind sınıflarını birleştirir; çakışanlarda sonuncusu kazanır (shadcn/ui yardımcısı). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Panel sağdan sola mı yazılıyor (yalnızca tarayıcıda). */
export const isRtl = () => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
/** Sağ ve sol ok tuşları okuma yönüne göre: sağdan sola düzende "sonraki" soldadır. */
export const arrowKey = (key: string) => (!isRtl() ? key : key === 'ArrowLeft' ? 'ArrowRight' : key === 'ArrowRight' ? 'ArrowLeft' : key);
