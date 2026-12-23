// Görünüm → Giriş sayfası (components/admin/site/LoginLookForm): seçimler kaydedilmeden önce çerçevede görünür (bkz.
// pages/admin/sign-in-preview), varyantlar alanları doldurur, önizlemenin bir parçasına tıklamak ayarına götürür.
import { loginLookOf } from '../lib/login-look';
import { pt } from '../lib/pt';
import { previewShell } from './preview-shell';

const form = document.querySelector<HTMLFormElement>('form[data-login-look]');
if (form) {
  const { frame, reveal } = previewShell(form);
  /** Değişince açılış hareketi de oynayan alanlar. */
  const PLAYS = /^(design|motion|signature|tiles)$/;
  let timer = 0;
  let play = false;
  const one = <T extends HTMLElement = HTMLElement>(sel: string) => form.querySelector<T>(sel);
  const all = <T extends HTMLElement = HTMLElement>(sel: string) => [...form.querySelectorAll<T>(sel)];
  const field = (name: string) => one<HTMLInputElement>(`[name="${name}"]`)!;

  const show = () => {
    const data = new FormData(form);
    const draft = { ...loginLookOf(data), show: Number(data.get('photoShow') ?? 0), play };
    play = false;
    // Geçmişe adım eklenmez: geri tuşu önizlemeler arasında dolaşmasın.
    frame.contentWindow?.location.replace(`${frame.dataset.src}?s=${encodeURIComponent(JSON.stringify(draft))}`);
  };

  // --- Dört yaprak: seçili yaprak ve çizimi ---
  let leaf = 0;
  const leafButtons = all<HTMLButtonElement>('[data-leaf]');
  const drawingButtons = all<HTMLButtonElement>('[data-drawing]');
  const paintLeaves = () => {
    leafButtons.forEach((b, i) => {
      const drawing = drawingButtons.find((d) => d.dataset.drawing === field(`leaf${i}`).value)!;
      b.replaceChildren(...[...drawing.childNodes].map((n) => n.cloneNode(true)));
      b.setAttribute('aria-label', pt('Leaf {n}: {drawing}', { n: i + 1, drawing: drawing.getAttribute('aria-label')! }));
      b.setAttribute('aria-pressed', String(i === leaf));
    });
    for (const d of drawingButtons) d.setAttribute('aria-pressed', String(d.dataset.drawing === field(`leaf${leaf}`).value));
  };
  /** Ayarların üstündeyken önizlemede hangi yaprağın seçili olduğu görünür. */
  const markLeaf = (on: boolean) => frame.contentDocument?.querySelectorAll('.yaprak').forEach((y, i) => y.toggleAttribute('data-secili', on && i === leaf));
  const pickLeaf = (n: number) => {
    leaf = n;
    paintLeaves();
  };
  const leafArea = one('[data-leaves]')!;
  leafArea.addEventListener('pointerenter', () => markLeaf(true));
  leafArea.addEventListener('pointerleave', () => markLeaf(false));
  for (const b of leafButtons) b.addEventListener('click', () => {
    pickLeaf(Number(b.dataset.leaf));
    markLeaf(leafArea.matches(':hover'));
  });
  for (const d of drawingButtons) d.addEventListener('click', () => {
    field(`leaf${leaf}`).value = d.dataset.drawing!;
    form.dispatchEvent(new Event('input'));
  });

  // --- Varyantlar ve varsayılana dönüş ---
  type Values = Record<string, string | boolean | string[]>;
  const presets = all<HTMLButtonElement>('[data-preset]').map((button) => ({ button, look: JSON.parse(button.dataset.preset!) as Values }));
  const current = () => loginLookOf(new FormData(form));
  const apply = (look: Values) => {
    for (const [name, value] of Object.entries(look)) {
      if (Array.isArray(value)) value.forEach((v, i) => { field(`leaf${i}`).value = v; });
      else if (typeof value === 'boolean') field(name).checked = value;
      else if (field(name).type === 'radio') one<HTMLInputElement>(`[name="${name}"][value="${value}"]`)!.checked = true;
      else field(name).value = value;
    }
    play = true;
    form.dispatchEvent(new Event('input'));
  };
  for (const { button, look } of presets) button.addEventListener('click', () => apply(look));

  /** Seçimlere bağlı alanlar: tasarımın seçenekleri, özel renk, kendi başlığı, el yazısı ve seçili varyant. */
  const sync = () => {
    const look = current();
    for (const part of all('[data-for]')) part.hidden = part.dataset.for !== look.design;
    one('[data-custom-color]')!.hidden = look.tone !== 'custom';
    one('[data-custom-dot]')!.style.background = String(look.color);
    one('[data-own-title]')!.hidden = look.heading !== 'own';
    one('[data-signature]')!.hidden = !(look.leaves as string[]).includes('writing');
    for (const { button, look: p } of presets) if (!button.hasAttribute('data-reset')) button.setAttribute('aria-pressed', String(Object.entries(p).every(([k, v]) => String(look[k]) === String(v))));
    paintLeaves();
  };
  sync();

  form.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    sync();
    play ||= PLAYS.test(el.name ?? '');
    clearTimeout(timer);
    // Yazarken ve renk seçerken her adımda yeniden çizilmez.
    timer = window.setTimeout(show, ['text', 'color', 'hidden'].includes(el.type) ? 300 : 0);
  });

  // --- Önizlemede seçim ---
  const goTo = (setting: string) => {
    if (setting.startsWith('leaf')) pickLeaf(Number(setting.slice(4)));
    const target = setting.startsWith('leaf') ? one('[data-drawing][aria-pressed="true"]')! : (one(`[name="${setting}"]:checked`) ?? field(setting));
    const area = target.closest<HTMLElement>('[data-alan]')!;
    // Görsel listesinde alan gizlidir: ilk düğmesi odaklanır.
    reveal(area, (target as HTMLInputElement).type === 'hidden' ? area.querySelector<HTMLElement>('button') : target);
  };
  const listen = () => frame.contentDocument?.addEventListener('click', (e) => {
    const part = (e.target as Element).closest<HTMLElement>('[data-ayar], .kart');
    if (part?.dataset.ayar) goTo(part.dataset.ayar);
  });
  frame.addEventListener('load', listen);
  if (frame.contentDocument?.readyState === 'complete') listen();
}
