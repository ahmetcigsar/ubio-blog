// Küçük etkileşimler. Hepsi süsleme: betik çalışmazsa sayfa eksiksiz kullanılır.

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

  // Tutamaktan ya da başlıktan aşağı çekince kapanır; az çekilirse yerine döner.
  let startY: number | null = null;
  const handles = sheet.querySelectorAll<HTMLElement>('.sheet-grip, .sheet-head');
  const endDrag = (e: PointerEvent) => {
    if (startY === null) return;
    const dy = Math.max(0, e.clientY - startY);
    startY = null;
    sheet.classList.remove('dragging');
    sheet.style.removeProperty('--drag');
    if (dy > 80) closeSheet();
  };
  for (const h of handles) {
    h.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || (e.target as Element).closest('button, a')) return;
      startY = e.clientY;
      h.setPointerCapture(e.pointerId);
      sheet.classList.add('dragging');
    });
    h.addEventListener('pointermove', (e) => {
      if (startY !== null) sheet.style.setProperty('--drag', `${Math.max(0, e.clientY - startY)}px`);
    });
    h.addEventListener('pointerup', endDrag);
    h.addEventListener('pointercancel', endDrag);
  }
}

/* ---------- Üst bar: kaydırınca incelip cama döner ---------- */
const head = document.querySelector<HTMLElement>('.site-head');
if (head) {
  let queued = false;
  const update = () => {
    queued = false;
    head.classList.toggle('stuck', window.scrollY > 8);
  };
  update();
  window.addEventListener(
    'scroll',
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );

  // Menü sığmıyorsa (uzun adlar, geniş yazı tipi) önce arama simgeye iner, yetmezse menü düğmesine geçilir.
  const bar = head.querySelector<HTMLElement>('.head-bar')!;
  const fit = () => {
    delete head.dataset.fit;
    for (const step of ['icon', 'menu']) {
      if (bar.scrollWidth <= bar.clientWidth + 1) return;
      head.dataset.fit = step;
    }
  };
  // Çubuğun eni de menünün eni de değişebilir (pencere; geç inen yazı tipi). Boyu kaydırınca değişir, o ölçtürmez.
  const nav = head.querySelector<HTMLElement>('.nav-list')!;
  let seen = '';
  const size = () => `${bar.clientWidth} ${nav.offsetWidth}`;
  const watch = new ResizeObserver(() => {
    if (size() === seen) return;
    fit();
    seen = size();
  });
  watch.observe(bar);
  watch.observe(nav);
  document.fonts.ready.then(fit);
}

/* ---------- Arama: ⌘K (Mac) / Ctrl K ve hızlı arama penceresi ----------
   Kısayol ya da (geniş ekranda) üst çubuktaki arama, sayfa değiştirmeden küçük bir pencere açar; yazdıkça arama
   sayfasının sonuç bölümü getirilip pencereye konur. Betik yoksa bağlantı arama sayfasına gider; Enter de oraya götürür. */
const searchLink = document.querySelector<HTMLAnchorElement>('.head-search');
if (searchLink) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const kbd = searchLink.querySelector('.head-kbd');
  if (kbd && !mac) kbd.textContent = 'Ctrl K';
  const quick = document.querySelector<HTMLDialogElement>('#quick-search');
  // Arama sayfasının kendi alanı: imleçli cihazda sayfa açılınca odaklanır (dokunmatikte klavye kendiliğinden açılmasın).
  const field = document.querySelector<HTMLInputElement>('#q');
  if (field && !field.value && matchMedia('(hover: hover) and (pointer: fine)').matches) field.focus({ preventScroll: true });
  const open = () => {
    if (field) field.focus();
    else if (quick) quick.showModal();
    else location.href = searchLink.href;
  };
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'k' || !(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    open();
  });
  if (quick) {
    searchLink.setAttribute('aria-haspopup', 'dialog');
    searchLink.addEventListener('click', (e) => {
      // Dar ekranda ve yeni sekme tıklamalarında bağlantı olduğu gibi çalışır.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button || !matchMedia('(width >= 64rem)').matches) return;
      e.preventDefault();
      quick.showModal();
    });
    const form = quick.querySelector('form')!;
    const input = quick.querySelector('input')!;
    const out = quick.querySelector('.qs-out')!;
    let timer = 0;
    let turn = 0;
    // Yarım sözcükler sayılmasın: arama, yazmayı bırakınca bildirilir. Enter arama sayfasına gider, orada sayılır.
    let idle = 0;
    form.addEventListener('submit', () => clearTimeout(idle));
    input.addEventListener('input', () => {
      clearTimeout(timer);
      clearTimeout(idle);
      if (input.value.trim().length > 1) idle = window.setTimeout(() => document.dispatchEvent(new CustomEvent('site:arama', { detail: input.value })), 2500);
      const q = input.value.trim();
      const mine = ++turn;
      if (q.length < 2) return out.replaceChildren();
      timer = window.setTimeout(async () => {
        try {
          const res = await fetch(`${form.action}?q=${encodeURIComponent(q)}`);
          const found = new DOMParser().parseFromString(await res.text(), 'text/html').querySelector('#s-out');
          // Yavaş gelen eski yanıt yenisinin üstüne yazmasın.
          if (found && mine === turn) out.replaceChildren(...found.children);
        } catch {
          /* ağ hatası: pencere açık kalır, Enter arama sayfasına götürür */
        }
      }, 250);
    });
  }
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
      // "auto" da saklanır: sitenin varsayılan teması açık ya da koyuysa ziyaretçinin "sistem" seçimi ona ezilmesin.
      localStorage.setItem('tema', next);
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
    // Değişen etiket ekran okuyucuya da duyurulur ("Kopyalandı").
    label.setAttribute('aria-live', 'polite');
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

/* ---------- Yazı metni: kod kopyalama, içindekilerde okunan bölüm, görsel büyütme ---------- */
// Düğme ve etiket metinleri sayfanın dilinde, metin kutusunun data-ui-* özniteliklerinden gelir (bkz. views/Post).
const ui = document.querySelector<HTMLElement>('.prose')?.dataset ?? {};

// Her kod bloğunun köşesine "Kopyala" düğmesi.
if (navigator.clipboard) {
  for (const pre of document.querySelectorAll<HTMLElement>('.prose pre')) {
    const wrap = document.createElement('div');
    wrap.className = 'code-wrap';
    pre.before(wrap);
    wrap.append(pre);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy';
    btn.setAttribute('aria-live', 'polite');
    const idle = ui.uiCopy ?? 'Copy';
    btn.textContent = idle;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pre.innerText.replace(/\n$/, ''));
        btn.textContent = ui.uiCopied ?? idle;
        setTimeout(() => (btn.textContent = idle), 1800);
      } catch {
        // Pano izni yoksa düğme sessizce bir şey yapmaz.
      }
    });
    wrap.append(btn);
  }
}

// Gömülü oynatıcılar (YouTube, Vimeo, Spotify) tıklanana dek yüklenmez: kapak ve düğme gösterilir, tıklayınca
// yerine oynatıcı gelir. ⌘/Ctrl ile tıklama bağlantıyı yeni sekmede açar.
for (const fig of document.querySelectorAll<HTMLElement>('.embed[data-embed]')) {
  const play = fig.querySelector<HTMLAnchorElement>('a.embed-play');
  play?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const frame = document.createElement('iframe');
    frame.src = fig.dataset.embed!;
    frame.title = fig.dataset.title ?? '';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write';
    frame.allowFullscreen = true;
    play.replaceWith(frame);
    fig.classList.add('is-playing');
    frame.focus();
  });
}

// İçindekiler: okunmakta olan bölümün bağlantısı işaretlenir (en son, ekranın üst üçte birini geçen başlık).
const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>('.toc a[href^="#"]')];
const tocHeads = [...document.querySelectorAll<HTMLElement>('.prose :is(h2, h3)[id]')];
if (tocLinks.length && tocHeads.length) {
  let queued = false;
  const mark = () => {
    queued = false;
    const line = innerHeight * 0.33;
    let active = '';
    for (const h of tocHeads) if (h.getBoundingClientRect().top <= line) active = h.id;
    for (const a of tocLinks) {
      if (a.hash === `#${active}`) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
  };
  addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(mark);
    },
    { passive: true },
  );
  mark();
}

// Yazı içindeki görsele tıklayınca (ya da Enter'la) en büyük boyutu tam ekranda açılır; bağlantı içindeki görsele dokunulmaz.
const zoomable = [...document.querySelectorAll<HTMLImageElement>('.prose img')].filter((img) => !img.closest('a'));
if (zoomable.length && typeof HTMLDialogElement === 'function') {
  const dlg = document.createElement('dialog');
  dlg.className = 'zoom';
  dlg.setAttribute('aria-label', ui.uiImage ?? 'Image');
  const big = document.createElement('img');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', ui.uiClose ?? 'Close');
  dlg.append(big, close);
  document.body.append(dlg);
  dlg.addEventListener('click', () => dlg.close());
  /** Görselin en geniş sürümü: <picture> içindeki WebP kaynaklarının (yoksa görselin kendi) en büyüğü. */
  const largest = (img: HTMLImageElement) => {
    const set = img.closest('picture')?.querySelector<HTMLSourceElement>('source[type="image/webp"]')?.srcset || img.srcset;
    const best = set
      .split(',')
      .map((c) => c.trim().split(/\s+/))
      .filter((c) => c[0])
      .sort((a, b) => parseInt(b[1] ?? '0', 10) - parseInt(a[1] ?? '0', 10))[0];
    return best?.[0] ?? img.currentSrc ?? img.src;
  };
  for (const img of zoomable) {
    img.dataset.zoom = '';
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', `${img.alt ? `${img.alt} — ` : ''}${ui.uiEnlarge ?? 'enlarge'}`);
    const open = () => {
      big.src = largest(img);
      big.alt = img.alt;
      dlg.showModal();
    };
    img.addEventListener('click', open);
    img.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      open();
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
    // Kızak üzerinde durduğu bölümün rengini alır (sayfa bağlantılarında nötr); renk kayarken değişir.
    list.style.setProperty('--gc', getComputedStyle(li).getPropertyValue('--c').trim() || 'transparent');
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

/* ---------- "Ben de sevdim" (listeler) ---------- */
// İşaretlenenler tarayıcıda durur: geri alma belirteci ve son bilinen sayı. Sayfa aradaki önbellekten birkaç dakika eski
// gelebilir; o zaman kendi tepkisini de içeren bilinen sayı gösterilir.
const LIKES = 'sevdiklerim';
type Liked = Record<string, { t: string | null; n: number }>;
const readLikes = (): Liked => {
  try {
    return (JSON.parse(localStorage.getItem(LIKES) ?? '{}') as Liked | null) ?? {};
  } catch {
    return {};
  }
};
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-like]')) {
  const key = button.dataset.like!;
  const [list, media] = key.split(':').map(Number);
  const out = button.querySelector<HTMLElement>('[data-like-n]')!;
  const show = (on: boolean, n: number) => {
    button.setAttribute('aria-pressed', String(on));
    out.textContent = String(n);
    out.hidden = n === 0;
  };
  let count = Number(out.dataset.likeN);
  const mine = readLikes()[key];
  if (mine) show(true, (count = Math.max(count, mine.n)));
  button.hidden = false;
  let busy = false;
  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    const on = button.getAttribute('aria-pressed') !== 'true';
    const saved = readLikes()[key];
    const before = count;
    // Önce ekranda değişir; sunucu yanıtlamazsa geri döner.
    show(on, Math.max(0, count + (on ? 1 : saved?.t ? -1 : 0)));
    button.toggleAttribute('data-pop', on);
    try {
      const res = await fetch('/api/like', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ list, media, on, token: saved?.t }) });
      if (!res.ok) throw new Error(String(res.status));
      const r = (await res.json()) as { n: number; token: string | null };
      show(on, (count = r.n));
      const all = readLikes();
      if (on) all[key] = { t: r.token, n: r.n };
      else delete all[key];
      try {
        localStorage.setItem(LIKES, JSON.stringify(all));
      } catch {
        /* özel pencere: yalnızca bu sayfada hatırlanır */
      }
    } catch {
      show(!on, (count = before));
    }
    busy = false;
  });
}

/* ---------- Sayaçlar: sayfa görüntüleme ve bağlantı tıklaması ---------- */
// Çerez ve kimlik yok: yalnızca adres (ya da bağlantı numarası) gönderilir. "İzleme" tercihi kapalıysa hiç gönderilmez.
const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
if (typeof nav.sendBeacon === 'function' && !nav.webdriver && nav.doNotTrack !== '1' && !nav.globalPrivacyControl) {
  const send = (data: Record<string, unknown>) => nav.sendBeacon('/api/olay', JSON.stringify(data));
  // Başka bir siteden gelindiyse o sitenin alan adı (ya da bağlantıdaki utm_source): sunucu alan adını gün başına
  // sayar; hangi sayfadan gelindiği gönderilmez.
  const from = () => {
    try {
      const host = document.referrer ? new URL(document.referrer).hostname : '';
      if (host && host !== location.hostname) return host;
    } catch {
      /* geçersiz referrer */
    }
    return new URLSearchParams(location.search).get('utm_source')?.slice(0, 100) ?? '';
  };
  const view = () => {
    const r = from();
    send(r ? { t: 'v', p: location.pathname, r } : { t: 'v', p: location.pathname });
    searched(document.querySelector<HTMLInputElement>('#q')?.value ?? '');
    presence(r);
  };
  // Şu anda sitede olanlar: sayfa öndeyken dakikada bir "açık", arkaya geçince ya da kapanınca "ayrıldı" denir.
  // r: gelinen site (yukarıdaki gibi yalnızca alan adı); panelde "nereden geldiler" için.
  const presence = (r: string) => {
    const here = () => document.visibilityState === 'visible' && send(r ? { t: 'l', p: location.pathname, r } : { t: 'l', p: location.pathname });
    const left = () => send({ t: 'x', p: location.pathname });
    here();
    setInterval(here, 60_000);
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? here() : left()));
  };
  // Aranan sözcük: arama sayfasında sayfayla birlikte, hızlı aramada yazmayı bırakınca (bkz. site:arama).
  const searched = (q: string) => q.trim().length > 1 && send({ t: 's', p: location.pathname, q: q.trim().slice(0, 60) });
  document.addEventListener('site:arama', (e) => searched((e as CustomEvent<string>).detail));
  // Arka planda önceden hazırlanan sayfa (speculation rules) ancak gerçekten açılınca sayılır.
  const doc = document as Document & { prerendering?: boolean };
  if (doc.prerendering) document.addEventListener('prerenderingchange', view, { once: true });
  else view();
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-link]');
      // s: tıklamanın geldiği yer (ana sayfa, alt bilgi, Bağlantılar sayfası…); kapsayan öğenin data-src özniteliği.
      if (a) send({ t: 'c', id: Number(a.dataset.link), s: a.closest<HTMLElement>('[data-src]')?.dataset.src });
    },
    { capture: true },
  );

  // Sayfa hızı (Core Web Vitals): en büyük içeriğin çizilmesi (LCP), en yavaş etkileşim (INP'nin tek sayfadaki
  // yaklaşığı) ve en kötü kayma penceresi (CLS). Sayfadan ayrılırken bir kez, adresle birlikte değil gönderilir.
  const vitals = { lcp: 0, inp: 0, cls: 0 };
  const watch = (type: string, each: (e: PerformanceEntry & Record<string, unknown>) => void, extra: Record<string, unknown> = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((e) => each(e as PerformanceEntry & Record<string, unknown>))).observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
    } catch {
      // Tarayıcı bu ölçüyü desteklemiyor (ör. Safari'de INP ve CLS yok): o değer gönderilmez.
    }
  };
  watch('largest-contentful-paint', (e) => (vitals.lcp = e.startTime));
  watch('event', (e) => { if (e.interactionId) vitals.inp = Math.max(vitals.inp, e.duration); }, { durationThreshold: 40 });
  let shift = { sum: 0, start: 0, last: 0 };
  watch('layout-shift', (e) => {
    if (e.hadRecentInput) return;
    if (e.startTime - shift.last > 1000 || e.startTime - shift.start > 5000) shift = { sum: 0, start: e.startTime, last: 0 };
    shift.sum += Number(e.value);
    shift.last = e.startTime;
    vitals.cls = Math.max(vitals.cls, shift.sum);
  });
  let reported = false;
  addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || reported || !vitals.lcp) return;
    reported = true;
    send({ t: 'w', d: innerWidth < 768 ? 'm' : 'd', lcp: Math.round(vitals.lcp), inp: Math.round(vitals.inp), cls: Math.round(vitals.cls * 1000) / 1000 });
  });
}

/* ---------- Alt bilgi: sayfa listesi dar ekranda katlanır ---------- */
// Betik yoksa liste açık kalır. Geniş ekranda her zaman açıktır ve başlığı kapatmaz.
const fold = document.querySelector<HTMLDetailsElement>('.foot-fold');
if (fold) {
  const narrow = matchMedia('(width < 40rem)');
  const summary = fold.querySelector('summary');
  const sync = () => {
    fold.open = !narrow.matches;
    // Geniş ekranda başlık yalnızca etikettir: sekmeyle üzerine gelinmez.
    if (summary) summary.tabIndex = narrow.matches ? 0 : -1;
  };
  sync();
  narrow.addEventListener('change', sync);
  summary?.addEventListener('click', (e) => {
    if (!narrow.matches) e.preventDefault();
  });
}
