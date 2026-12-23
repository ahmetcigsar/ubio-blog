// Görünüm sekmelerinin ortak düzeni (components/admin/site/PreviewShell): bölüm düğmeleri, önizlemenin boyutu ve tam ekranı.

/** Formdaki düzeni çalıştırır; önizlemeyi çizmek ve parçalarına tıklamayı izlemek çağıranın işidir. */
export function previewShell(form: HTMLFormElement) {
  const one = <T extends HTMLElement = HTMLElement>(sel: string) => form.querySelector<T>(sel)!;
  const all = <T extends HTMLElement = HTMLElement>(sel: string) => [...form.querySelectorAll<T>(sel)];
  const box = one('[data-preview-box]');
  const frame = box.querySelector('iframe')!;
  const card = one<HTMLDialogElement>('[data-preview-card]');
  const [width, height] = box.dataset.screen!.split(',').map(Number) as [number, number];

  // --- Önizlemenin boyutu ---
  /** Telefondaki küçük kutu, yakın önizlemede sayfayı telefon genişliğinde gösterir. */
  const close = () => box.dataset.crop !== undefined && innerWidth < 768 && !card.matches(':modal');
  /** Çerçeve gerçek ekran boyutunda çizilir ve kutuya sığdırılır. */
  const fit = () => {
    let [w, h] = box.dataset.device === 'phone' ? [390, 800] : [width, height];
    let scale = Math.min(1, box.clientWidth / w, box.clientHeight / h);
    if (close()) {
      w = 390;
      scale = Math.min(1, box.clientWidth / w);
      h = box.clientHeight / scale;
    }
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
    frame.style.transform = `translate(-50%, -50%) scale(${scale})`;
    aim();
  };
  /** Yakın önizlemede sayfa üst çubuğunu gizler, içeriği en üstten başlar (bkz. typeface-preview). */
  const aim = () => frame.contentDocument?.documentElement.toggleAttribute('data-yakin', close());
  frame.addEventListener('load', aim);
  new ResizeObserver(fit).observe(box);
  const setDevice = (device: string) => {
    box.dataset.device = device;
    for (const b of all('button[data-device]')) b.setAttribute('aria-pressed', String(b.dataset.device === device));
    fit();
  };
  for (const b of all('button[data-device]')) b.addEventListener('click', () => setDevice(b.dataset.device!));
  /** Büyütmeden önceki görünüm. */
  let before = '';
  one('[data-enlarge]').addEventListener('click', () => {
    before = box.dataset.device!;
    // `open` özniteliği kalkmadan showModal çalışmaz; çerçeve bu sırada yeniden yüklenmez.
    card.open = false;
    card.showModal();
    // Telefonda telefon görünümü gerçek boyutuna yakın açılır, kapanınca önceki görünüme dönülür.
    if (innerWidth < 640) setDevice('phone');
  });
  one('[data-shrink]').addEventListener('click', shrink);
  // Esc ile kapatma.
  card.addEventListener('close', settle);

  /** Kapanan dialog sayfadaki yerinde açık durur, odak büyütme düğmesine döner. */
  function settle() {
    if (card.open) return;
    card.open = true;
    if (innerWidth < 640) setDevice(before);
    one('[data-enlarge]').focus({ preventScroll: true });
  }
  // `close` olayı gecikmeli gelir; düğmeyle kapatırken beklenmez.
  function shrink() {
    if (!card.matches(':modal')) return;
    card.close();
    settle();
  }

  // --- Bölümler ---
  const tabs = all<HTMLButtonElement>('[data-tabs] [role="tab"]');
  const top = one('[data-ust]');
  /** Ekranın üstünde yapışık duranların alt kenarı (geniş ekranda yalnızca üst çubuk). */
  const stuck = () => (getComputedStyle(top).position === 'sticky' ? parseFloat(getComputedStyle(top).top) + top.offsetHeight : 56);
  const openTab = (panel: string) => {
    for (const x of tabs) {
      const on = x.getAttribute('aria-controls') === panel;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      document.getElementById(x.getAttribute('aria-controls')!)!.hidden = !on;
    }
    // Panelleri React çizen sekme (Yazı tipleri) açık bölümü buradan öğrenir.
    form.dispatchEvent(new CustomEvent('bolum', { detail: panel }));
  };
  for (const [i, x] of tabs.entries()) {
    x.addEventListener('click', () => {
      openTab(x.getAttribute('aria-controls')!);
      // Önceki bölümde aşağı kayılmışsa yenisi başından görünür.
      const gap = one('[data-panels]').getBoundingClientRect().top - stuck() - 12;
      if (gap < 0) scrollBy({ top: gap });
    });
    x.addEventListener('keydown', (e) => {
      const step = (document.dir === 'rtl' ? -1 : 1) * ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? 0);
      const next = step ? tabs[(i + step + tabs.length) % tabs.length] : { Home: tabs[0], End: tabs.at(-1) }[e.key];
      if (!next) return;
      e.preventDefault();
      next.click();
      next.focus();
    });
  }
  // Kaydedince sayfa yenilenir: kalınan bölümle devam edilir.
  const KEPT = 'gorunum-bolumu';
  form.addEventListener('submit', () => sessionStorage.setItem(KEPT, tabs.find((x) => x.ariaSelected === 'true')!.getAttribute('aria-controls')!));
  const kept = sessionStorage.getItem(KEPT);
  sessionStorage.removeItem(KEPT);
  if (kept && new URLSearchParams(location.search).has('saved') && tabs.some((x) => x.getAttribute('aria-controls') === kept)) openTab(kept);

  /** Önizlemede seçilen parçanın ayarına götürür: bölümünü açar, kaydırır, odaklar ve kısaca vurgular. */
  const reveal = (area: HTMLElement, target: HTMLElement | null) => {
    shrink();
    openTab(area.closest('[role="tabpanel"]')!.id);
    // Ayar zaten görünüyorsa sayfa kaymaz; telefonda yapışık önizlemenin ve alttaki çubukların arkasında kalmaz.
    area.style.scrollMarginBlock = `${stuck() + 12}px 11rem`;
    area.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    target?.focus({ preventScroll: true });
    area.animate([{ borderRadius: '2px', boxShadow: '0 0 0 8px color-mix(in srgb, var(--primary) 22%, transparent)' }, { borderRadius: '2px', boxShadow: '0 0 0 8px transparent' }], { duration: 1200, easing: 'ease-out' });
  };

  return { box, frame, reveal };
}
