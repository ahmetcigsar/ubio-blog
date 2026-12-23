import { useEffect, useState, type RefObject } from 'react';

/** Ekran klavyesi sayılacak en küçük yükseklik: tarayıcının kendi çubukları bundan kısadır. */
const KEYBOARD = 140;

/**
 * Dokunmatik ekranda metin yazılırken klavyenin üst kenarının, sayfanın altından uzaklığı (piksel); klavye kapalıyken null.
 * Biçim çubuğu buna göre klavyenin hemen üstüne yapışır. Klavye yalnızca görünen alanı (visualViewport) küçültür;
 * sabit konumlu öğeler onu bilmez.
 */
export function useKeyboardDock(area: RefObject<HTMLTextAreaElement | null>): number | null {
  const [bottom, setBottom] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    const el = area.current;
    if (!vv || !el || !matchMedia('(pointer: coarse)').matches) return;
    const read = () => {
      const page = document.documentElement.clientHeight;
      // Sayfa iki parmakla yakınlaştırılmışsa ölçü klavyeyi göstermez.
      const open = document.activeElement === el && vv.scale < 1.05 && page - vv.height > KEYBOARD;
      setBottom(open ? Math.max(0, Math.round(page - vv.height - vv.offsetTop)) : null);
    };
    // Odak bir düğmeye ya da menüye geçerken kısa süre boşta kalır: çubuk o arada yer değiştirmesin.
    const later = () => setTimeout(read, 80);
    el.addEventListener('focus', read);
    el.addEventListener('blur', later);
    vv.addEventListener('resize', read);
    vv.addEventListener('scroll', read);
    return () => {
      el.removeEventListener('focus', read);
      el.removeEventListener('blur', later);
      vv.removeEventListener('resize', read);
      vv.removeEventListener('scroll', read);
    };
  }, [area]);
  // Tarayıcı imleci görünür tutarken çubuğun kapladığı yeri de hesaba katar.
  const docked = bottom !== null;
  useEffect(() => {
    if (!docked) return;
    document.documentElement.style.scrollPaddingBottom = '4rem';
    return () => void (document.documentElement.style.scrollPaddingBottom = '');
  }, [docked]);
  return bottom;
}
