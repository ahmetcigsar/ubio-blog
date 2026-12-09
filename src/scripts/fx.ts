// ahmet.bio — küçük etkileşimler. Hepsi süsleme: betik çalışmazsa sayfa eksiksiz kullanılır.

/* ---------- Menü (dar ekran) ---------- */
const toggle = document.querySelector<HTMLButtonElement>('.menu-toggle');
const menu = document.getElementById('ana-menu');
const setMenu = (open: boolean) => {
  menu?.classList.toggle('open', open);
  toggle?.setAttribute('aria-expanded', String(open));
};
toggle?.addEventListener('click', () => setMenu(!menu?.classList.contains('open')));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu?.classList.contains('open')) {
    setMenu(false);
    toggle?.focus();
  }
});
document.addEventListener('click', (e) => {
  if (menu?.classList.contains('open') && !(e.target as Element).closest('.head-bar')) setMenu(false);
});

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
