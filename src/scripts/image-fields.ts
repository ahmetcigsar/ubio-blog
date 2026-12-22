// Görsel satırları (ImageField): seçilen dosya ya da kütüphaneden seçilen görsel kaydetmeden önce görünür. Dosya,
// kütüphane ve Kaldır birbirini geri alır: hangisi son seçildiyse o gönderilir.
import { pt } from '../lib/pt';

for (const field of document.querySelectorAll<HTMLElement>('[data-image-field]')) {
  const file = field.querySelector<HTMLInputElement>('input[type=file]')!;
  const remove = field.querySelector<HTMLInputElement>('input[type=checkbox]');
  const img = field.querySelector('img')!;
  const letter = field.querySelector<HTMLElement>('[data-image-letter]');
  const note = field.querySelector<HTMLElement>('[data-image-hint]')!;
  const before = { src: img.getAttribute('src'), note: note.textContent };
  let blob = '';
  let chosen: { url: string; name: string } | null = null;
  const forget = () => {
    chosen = null;
    field.dispatchEvent(new CustomEvent('library-clear'));
  };
  const draw = () => {
    if (blob) URL.revokeObjectURL(blob);
    const picked = file.files?.[0];
    blob = picked ? URL.createObjectURL(picked) : '';
    const src = blob || chosen?.url || before.src;
    if (src) img.src = src;
    img.hidden = !src;
    if (letter) letter.hidden = Boolean(src);
    img.style.opacity = remove?.checked ? '0.25' : '';
    note.textContent = picked ? picked.name : chosen ? chosen.name || pt('Chosen from the library') : remove?.checked ? pt('Removed when you save.') : before.note;
  };
  file.addEventListener('change', () => {
    if (file.files?.length) {
      if (remove) remove.checked = false;
      forget();
    }
    draw();
  });
  remove?.addEventListener('change', () => {
    if (remove.checked) {
      file.value = '';
      forget();
    }
    draw();
  });
  field.addEventListener('library-pick', (e) => {
    chosen = (e as CustomEvent<{ url: string; name: string }>).detail;
    file.value = '';
    if (remove) remove.checked = false;
    draw();
  });
}
