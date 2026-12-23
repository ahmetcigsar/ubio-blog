// Görünüm → Giriş sayfası: seçimler kaydedilmeden önce çerçevede görünür (bkz. pages/admin/sign-in-preview).
import { loginLookOf } from '../lib/login-look';

const form = document.querySelector<HTMLFormElement>('form[data-login-look]');
if (form) {
  const box = form.querySelector<HTMLElement>('[data-preview-box]')!;
  const frame = box.querySelector('iframe')!;
  const SIZES: Record<string, [number, number]> = { computer: [1280, 800], phone: [390, 800] };
  /** Değişince açılış hareketi de oynayan alanlar. */
  const PLAYS = /^(design|motion|leaf\d|signature|tiles)$/;
  let timer = 0;
  let play = false;

  /** Çerçeve gerçek ekran boyutunda çizilir ve kutuya sığdırılır. */
  const fit = () => {
    const [w, h] = SIZES[box.dataset.device!]!;
    const scale = Math.min(box.clientWidth / w, box.clientHeight / h);
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
    frame.style.transform = `translate(-50%, -50%) scale(${scale})`;
  };
  new ResizeObserver(fit).observe(box);

  const show = () => {
    const data = new FormData(form);
    const draft = { ...loginLookOf(data), show: Number(data.get('photoShow') ?? 0), play };
    play = false;
    // Geçmişe adım eklenmez: geri tuşu önizlemeler arasında dolaşmasın.
    frame.contentWindow?.location.replace(`${frame.dataset.src}?s=${encodeURIComponent(JSON.stringify(draft))}`);
  };

  form.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    const data = new FormData(form);
    for (const part of form.querySelectorAll<HTMLElement>('[data-for]')) part.hidden = part.dataset.for !== data.get('design');
    form.querySelector<HTMLElement>('[data-custom-color]')!.hidden = data.get('tone') !== 'custom';
    form.querySelector<HTMLElement>('[data-custom-dot]')!.style.background = String(data.get('color'));
    const value = el.type === 'range' && el.parentElement?.querySelector('output');
    if (value) value.textContent = `${el.value}${value.dataset.unit}`;
    play ||= PLAYS.test(el.name);
    clearTimeout(timer);
    // Yazarken ve çubuk kayarken her adımda yeniden çizilmez.
    timer = window.setTimeout(show, ['text', 'range', 'color', 'hidden'].includes(el.type) ? 300 : 0);
  });

  for (const b of form.querySelectorAll<HTMLButtonElement>('button[data-device]')) {
    b.addEventListener('click', () => {
      box.dataset.device = b.dataset.device;
      for (const x of form.querySelectorAll('button[data-device]')) x.setAttribute('aria-selected', String(x === b));
      fit();
    });
  }
}
