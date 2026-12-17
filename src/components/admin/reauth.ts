import { pt } from '@/lib/pt';
// Yeniden doğrulama penceresi (Admin.astro'daki #panel-dogrula). Önemli işlemlerden önce kimliği parola, passkey ya da
// e-posta koduyla yeniden sorar; son doğrulama tazeyse hiçbir şey göstermeden geçer (bkz. /api/admin/verify).
//  - <a data-dogrula> ve <form data-dogrula>: tıklanınca ya da gönderilince önce doğrulama istenir.
//  - Betikten: `await window.panelDogrula()` → doğrulandıysa true. Pencerenin açılıp açılmadığını bilmek gerekirse
//    ensureFresh(): 'taze' (zaten tazeydi), 'dogrulandi' (pencere açıldı ve doğrulandı) ya da false.

type Durum = { fresh: boolean; password: boolean; passkey: boolean; email: boolean; minutes: number };

const call = async <T>(body: Record<string, unknown>): Promise<T> => {
  const res = await fetch('/api/admin/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(out.error || pt('Could not be verified.'));
  return out;
};

type Sonuc = 'taze' | 'dogrulandi' | false;
let pending: Promise<Sonuc> | null = null;

export function ensureFresh(): Promise<Sonuc> {
  return (pending ??= run().finally(() => (pending = null)));
}
export const panelDogrula = async () => Boolean(await ensureFresh());

async function run(): Promise<Sonuc> {
  const durum = await call<Durum>({ action: 'durum' }).catch(() => null);
  if (!durum) return false;
  if (durum.fresh) return 'taze';

  const dialog = document.getElementById('panel-dogrula') as HTMLDialogElement;
  const $ = <T extends HTMLElement>(s: string) => dialog.querySelector<T>(s)!;
  const status = $('[data-dg-durum]');
  const pkBox = $('[data-dg-passkey]');
  const pkBtn = $<HTMLButtonElement>('[data-dg-pk]');
  const askCode = $<HTMLButtonElement>('[data-dg-kod-iste]');
  const codeForm = $<HTMLFormElement>('[data-dg-kod]');
  const codeInput = $<HTMLInputElement>('[data-dg-kod] input');
  const passForm = $<HTMLFormElement>('[data-dg-parola]');
  const passInput = $<HTMLInputElement>('[data-dg-parola] input[type=password]');
  $('[data-dg-dakika]').textContent = String(durum.minutes);

  let done = false;
  const finish = () => {
    done = true;
    dialog.close('evet');
  };
  const busy = (b: HTMLButtonElement, on: boolean) => {
    b.disabled = on;
    b.setAttribute('aria-busy', String(on));
  };
  const showCode = async () => {
    status.textContent = '';
    busy(askCode, true);
    try {
      await call({ action: 'kod-iste' });
      codeForm.hidden = false;
      askCode.hidden = true;
      $('[data-dg-kod-not]').hidden = false;
      codeInput.focus();
    } catch (e) {
      status.textContent = (e as Error).message;
    } finally {
      busy(askCode, false);
    }
  };

  // Başlangıç durumu: passkey varsa önce o, sonra parola; ikisi de yoksa doğrudan e-posta kodu.
  status.textContent = '';
  codeInput.value = '';
  passInput.value = '';
  passForm.hidden = !durum.password;
  codeForm.hidden = true;
  $('[data-dg-kod-not]').hidden = true;
  pkBox.hidden = !durum.passkey;
  askCode.hidden = !durum.email;
  askCode.textContent = durum.passkey || durum.password ? pt('Email me a code instead') : pt('Email me a code');

  const onPasskey = async () => {
    status.textContent = '';
    busy(pkBtn, true);
    try {
      const { startAuthentication } = await import('@simplewebauthn/browser');
      const optionsJSON = await call<Parameters<typeof startAuthentication>[0]['optionsJSON']>({ action: 'passkey-secenek' });
      const response = await startAuthentication({ optionsJSON });
      await call({ action: 'passkey', response });
      finish();
    } catch (e) {
      const err = e as Error;
      if (err.name !== 'NotAllowedError' && err.name !== 'AbortError') status.textContent = err.message || pt('The passkey could not be verified.');
    } finally {
      busy(pkBtn, false);
    }
  };
  const onCode = async (e: SubmitEvent) => {
    e.preventDefault();
    const btn = codeForm.querySelector('button')!;
    status.textContent = '';
    busy(btn, true);
    try {
      await call({ action: 'kod', code: codeInput.value });
      finish();
    } catch (err) {
      status.textContent = (err as Error).message;
      codeInput.select();
    } finally {
      busy(btn, false);
    }
  };
  const onPassword = async (e: SubmitEvent) => {
    e.preventDefault();
    const btn = passForm.querySelector<HTMLButtonElement>('button')!;
    status.textContent = '';
    busy(btn, true);
    try {
      await call({ action: 'parola', password: passInput.value });
      finish();
    } catch (err) {
      status.textContent = (err as Error).message;
      passInput.select();
    } finally {
      busy(btn, false);
    }
  };
  pkBtn.addEventListener('click', onPasskey);
  askCode.addEventListener('click', showCode);
  codeForm.addEventListener('submit', onCode);
  passForm.addEventListener('submit', onPassword);

  dialog.returnValue = '';
  dialog.showModal();
  if (durum.passkey) pkBtn.focus();
  else if (durum.password) passInput.focus();
  else if (durum.email) void showCode();

  await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
  pkBtn.removeEventListener('click', onPasskey);
  askCode.removeEventListener('click', showCode);
  codeForm.removeEventListener('submit', onCode);
  passForm.removeEventListener('submit', onPassword);
  return done ? 'dogrulandi' : false;
}

export function installReauth() {
  (window as unknown as { panelDogrula: typeof panelDogrula }).panelDogrula = panelDogrula;

  // Bağlantılar (indirmeler): önce doğrulama, sonra aynı bağlantı yeniden tıklanır.
  document.addEventListener(
    'click',
    async (e) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-dogrula]');
      if (!a || e.defaultPrevented || e.button !== 0) return;
      if (a.dataset.dogrulandi === '1') {
        delete a.dataset.dogrulandi;
        return;
      }
      e.preventDefault();
      if (await panelDogrula()) {
        a.dataset.dogrulandi = '1';
        a.click();
      }
    },
    true,
  );
}
