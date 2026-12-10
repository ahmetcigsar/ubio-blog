// ahmet.bio — küçük etkileşimler. Hepsi süsleme: betik çalışmazsa sayfa eksiksiz kullanılır.

/* ---------- Menü sayfası (dar ekran) ---------- */
// Düğmeler betik olmadan da çalışır (commandfor/command); betik kapanışı canlandırır ve durumu eşitler.
const sheet = document.getElementById('menu-sheet') as HTMLDialogElement | null;
const toggle = document.querySelector<HTMLButtonElement>('.menu-toggle');

// Kapanış geçişi için tarayıcı display/overlay geçişini desteklemeli (Chrome); yoksa data-closing ile canlandırılır.
let exitSupport: boolean | undefined;
const canAnimateExit = () => {
  if (exitSupport !== undefined) return exitSupport;
  if (!CSS.supports('overlay', 'auto') || !CSS.supports('transition-behavior', 'allow-discrete')) return (exitSupport = false);
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.append(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  exitSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return exitSupport;
};

const closeSheet = async () => {
  if (!sheet?.open) return;
  if (!canAnimateExit()) {
    sheet.setAttribute('data-closing', '');
    const running = sheet.getAnimations({ subtree: true });
    if (running.length) await Promise.race([Promise.allSettled(running.map((a) => a.finished)), new Promise((r) => setTimeout(r, 500))]);
    if (!sheet.hasAttribute('data-closing')) return;
    sheet.removeAttribute('data-closing');
  }
  sheet.close();
};

if (sheet && toggle) {
  toggle.addEventListener('click', (e) => {
    e.preventDefault();
    sheet.removeAttribute('data-closing');
    if (!sheet.open) sheet.showModal();
    toggle.setAttribute('aria-expanded', 'true');
  });
  sheet.querySelector('.sheet-close')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeSheet();
  });
  // Esc ve dışarı dokunma (closedby="any") da aynı kapanıştan geçer.
  sheet.addEventListener('cancel', (e) => {
    if (e.cancelable) {
      e.preventDefault();
      closeSheet();
    }
  });
  // closedby desteklemeyen tarayıcılar (Safari) için dışarı dokunma.
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    sheet.addEventListener('click', (e) => {
      if (e.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSheet();
    });
  }
  sheet.addEventListener('close', () => toggle.setAttribute('aria-expanded', 'false'));
  // Aynı sayfaya giden bağlantıda yalnızca kapan.
  sheet.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a');
    if (a && a.getAttribute('aria-current') === 'page') {
      e.preventDefault();
      closeSheet();
    }
  });
  // Ekran genişlerse menü sayfası anlamsızlaşır.
  matchMedia('(width >= 64rem)').addEventListener('change', (m) => m.matches && sheet.close());
}

/* ---------- Tema: sistem → açık → koyu ---------- */
// Seçim localStorage'da durur; ilk boyamadan önce Base.astro'daki küçük betik uygular.
type Theme = 'auto' | 'light' | 'dark';
const root = document.documentElement;
const themeNow = (): Theme => (root.dataset.theme === 'light' || root.dataset.theme === 'dark' ? root.dataset.theme : 'auto');
const themeButtons = [...document.querySelectorAll<HTMLButtonElement>('.theme-toggle')];
const paintTheme = () => {
  const now = themeNow();
  // Tarayıcı çubuğunun rengi de seçime uysun.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.dataset.media ??= m.media;
    if (now === 'auto') m.media = m.dataset.media;
    else m.media = m.dataset.media.includes(now) ? 'all' : 'not all';
  });
  for (const b of themeButtons) {
    const text = `${b.dataset.label}: ${b.dataset[now]}`;
    b.title = text;
    // Mobil menüde yer dar: yalnızca seçimin adı yazılır ("Sistem"); tam metin ipucunda ve ekran okuyucuda kalır.
    const span = b.querySelector('.theme-text');
    if (span) span.textContent = b.classList.contains('sheet-lang') ? (b.dataset[now] ?? text) : text;
    b.setAttribute('aria-label', text);
  }
};
for (const b of themeButtons) {
  b.hidden = false;
  b.addEventListener('click', () => {
    const next: Theme = ({ auto: 'light', light: 'dark', dark: 'auto' } as const)[themeNow()];
    if (next === 'auto') delete root.dataset.theme;
    else root.dataset.theme = next;
    try {
      if (next === 'auto') localStorage.removeItem('tema');
      else localStorage.setItem('tema', next);
    } catch {
      // Depolama kapalıysa seçim yalnızca bu sayfada geçerli olur.
    }
    paintTheme();
  });
}
paintTheme();

/* ---------- Paylaş ve bağlantıyı kopyala ---------- */
// Ağ bağlantıları betik olmadan da çalışır; "Paylaş" yalnızca sistem paylaşım menüsü olan cihazlarda,
// "Bağlantıyı kopyala" betik çalışınca görünür.
for (const box of document.querySelectorAll<HTMLElement>('[data-share-box]')) {
  box.hidden = false;
  const share = box.querySelector<HTMLButtonElement>('[data-share]');
  if (share && typeof navigator.share === 'function') {
    share.hidden = false;
    share.addEventListener('click', () => {
      navigator.share({ title: share.dataset.title, url: share.dataset.url }).catch(() => {});
    });
  }
  const copy = box.querySelector<HTMLButtonElement>('[data-copy]');
  const label = copy?.querySelector('span');
  if (copy && label) {
    copy.hidden = false;
    const idle = label.textContent;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(copy.dataset.copy ?? location.href);
        label.textContent = copy.dataset.done ?? idle;
        setTimeout(() => (label.textContent = idle), 1800);
      } catch {
        // Pano izni yoksa düğme sessizce bir şey yapmaz.
      }
    });
  }
}

/* ---------- Üst bar: bölümlerin üzerinde kayan kızak ---------- */
const list = document.querySelector<HTMLElement>('.nav-list');
if (list) {
  const items = [...list.querySelectorAll<HTMLLIElement>('li[data-key]')];
  const active = items.find((li) => li.querySelector('[aria-current="page"]'));
  const place = (li?: HTMLLIElement) => {
    if (!li || !li.offsetWidth) {
      list.style.setProperty('--go', '0');
      return;
    }
    const a = li.firstElementChild as HTMLElement;
    list.style.setProperty('--gx', `${a.offsetLeft}px`);
    list.style.setProperty('--gw', `${a.offsetWidth}px`);
    list.style.setProperty('--go', '1');
  };
  list.classList.add('glide');
  place(active);
  // İlk konum canlandırılmadan yerleşsin; sonrakiler kaysın.
  requestAnimationFrame(() => requestAnimationFrame(() => list.classList.add('ready')));
  for (const li of items) {
    li.addEventListener('pointerenter', () => place(li));
    li.addEventListener('focusin', () => place(li));
  }
  list.addEventListener('pointerleave', () => place(active));
  list.addEventListener('focusout', (e) => {
    if (!list.contains(e.relatedTarget as Node)) place(active);
  });
  // Yazı tipi yüklenince ya da genişlik değişince genişlikler değişir.
  new ResizeObserver(() => place(active)).observe(list);
}

/* ---------- Karolarda imleci izleyen ışık ---------- */
// Yalnızca hassas işaretçilerde; konum her karede bir kez yazılır.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  let target: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  let queued = false;
  const paint = () => {
    queued = false;
    if (!target) return;
    const r = target.getBoundingClientRect();
    target.style.setProperty('--mx', `${x - r.left}px`);
    target.style.setProperty('--my', `${y - r.top}px`);
  };
  document.addEventListener(
    'pointermove',
    (e) => {
      target = (e.target as Element).closest<HTMLElement>('.tile');
      x = e.clientX;
      y = e.clientY;
      if (target && !queued) {
        queued = true;
        requestAnimationFrame(paint);
      }
    },
    { passive: true },
  );
}

/* ---------- Sayaçlar: sayfa görüntüleme ve bağlantı tıklaması ---------- */
// Çerez ve kimlik yok: yalnızca adres (ya da bağlantı numarası) gönderilir. "İzleme" tercihi kapalıysa hiç gönderilmez.
const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
if (typeof nav.sendBeacon === 'function' && !nav.webdriver && nav.doNotTrack !== '1' && !nav.globalPrivacyControl) {
  const send = (data: Record<string, unknown>) => nav.sendBeacon('/api/olay', JSON.stringify(data));
  send({ t: 'v', p: location.pathname });
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-link]');
      if (a) send({ t: 'c', id: Number(a.dataset.link) });
    },
    { capture: true },
  );
}
