// Görünüm → Giriş sayfası: seçimler kaydedilmeden önce çerçevede görünür (bkz. pages/admin/sign-in-preview).
const form = document.querySelector<HTMLFormElement>('form[data-login-look]');
if (form) {
  const box = form.querySelector<HTMLElement>('[data-preview-box]')!;
  const frame = box.querySelector('iframe')!;
  const photo = form.querySelector<HTMLElement>('[data-photo-field]')!;
  const file = photo.querySelector<HTMLInputElement>('input[type=file]')!;
  const SIZES: Record<string, [number, number]> = { computer: [1280, 800], phone: [390, 800] };
  let blob = '';
  let timer = 0;

  /** Çerçeve gerçek ekran boyutunda çizilir ve kutuya sığdırılır. */
  const fit = () => {
    const [w, h] = SIZES[box.dataset.device!]!;
    const scale = Math.min(box.clientWidth / w, box.clientHeight / h);
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
    frame.style.transform = `translate(-50%, -50%) scale(${scale})`;
  };
  new ResizeObserver(fit).observe(box);

  /** `play`: açılış hareketi de oynar (tasarım ya da hareket ayarı değişince). */
  const show = (play: boolean) => {
    const data = new FormData(form);
    const text = (key: string) => String(data.get(key) ?? '');
    const draft = {
      design: text('design'), tone: text('tone'), scheme: text('scheme'), title: text('title'), motion: data.get('motion') === 'on',
      ...(blob ? { file: blob } : text('photoId') ? { image: text('photoId') } : {}),
      play,
    };
    // Geçmişe adım eklenmez: geri tuşu önizlemeler arasında dolaşmasın.
    frame.contentWindow?.location.replace(`${frame.dataset.src}?s=${encodeURIComponent(JSON.stringify(draft))}`);
  };

  form.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    // Dosya alanı `change` ile izlenir; aygıt seçimi kaydedilen bir ayar değildir.
    if (el === file) return;
    photo.hidden = new FormData(form).get('design') !== 'photo';
    clearTimeout(timer);
    timer = window.setTimeout(() => show(el.name === 'design' || el.name === 'motion'), el.name === 'title' ? 400 : 0);
  });
  const setFile = () => {
    if (blob) URL.revokeObjectURL(blob);
    blob = file.files?.[0] ? URL.createObjectURL(file.files[0]) : '';
  };
  file.addEventListener('change', () => {
    setFile();
    show(false);
  });
  // Kütüphaneden seçim dosyayı geri alır; seçilenin kimliği ardından `input` olayıyla gelir.
  photo.addEventListener('library-pick', () => setTimeout(setFile));

  for (const b of form.querySelectorAll<HTMLButtonElement>('button[data-device]')) {
    b.addEventListener('click', () => {
      box.dataset.device = b.dataset.device;
      for (const x of form.querySelectorAll('button[data-device]')) x.setAttribute('aria-selected', String(x === b));
      fit();
    });
  }
}
