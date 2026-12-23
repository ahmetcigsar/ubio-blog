import { pt } from '../lib/pt';
// Panelin ayar ve sayfa formları için ortak davranış:
// - Kaydedilmemiş değişiklik varken sayfadan çıkmak yazılanları sessizce silmez; kaydet çubuğu durumu gösterir.
// - "Vazgeç" formu sayfanın kayıtlı haline döndürür (sayfa yeniden yüklenir).
// - [data-preview] düğmeleri Markdown alanının önizlemesini açar (sitedeki işleyicinin aynısı).

const dirtyForms = new Set<HTMLFormElement>();

function setDirty(form: HTMLFormElement, on: boolean) {
  if (on) dirtyForms.add(form);
  else dirtyForms.delete(form);
  const bar = form.querySelector<HTMLElement>('[data-save-bar]');
  if (!bar) return;
  for (const el of bar.querySelectorAll<HTMLElement>('[data-dirty-note], [data-discard]')) el.hidden = !on;
  if (bar.dataset.saveBar === 'floating') bar.hidden = !on;
}

for (const form of document.querySelectorAll<HTMLFormElement>('form[method=post]')) {
  // Arama kutusu gibi ayar olmayan alanlar (`data-gecici`) sayılmaz.
  const edited = (e: Event) => (e.target as Element).closest?.('[data-gecici]') || setDirty(form, true);
  form.addEventListener('input', edited);
  form.addEventListener('change', edited);
  form.addEventListener('submit', () => dirtyForms.clear());
  // Kapalı satırdaki geçersiz alan: satır açılır, yoksa tarayıcı uyarıyı gösteremez ve form sessizce gönderilmez.
  form.addEventListener('invalid', (e) => {
    for (let d = (e.target as Element).closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
  }, true);
  form.addEventListener('admin:dirty', () => setDirty(form, true));
  form.querySelector('[data-discard]')?.addEventListener('click', () => {
    dirtyForms.clear();
    location.reload();
  });
}

window.addEventListener('beforeunload', (e) => {
  if (dirtyForms.size) e.preventDefault();
});

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-preview]')) {
  // Metin, Markdown alanının gizli girdisindedir; önizleme açıkken alanın kendisi gizlenir.
  const key = btn.dataset.preview!;
  const box = document.querySelector<HTMLElement>(`[data-preview-of="${key}"]`);
  if (!box) continue;
  btn.addEventListener('click', async () => {
    const input = document.querySelector<HTMLInputElement>(`[name="${key}"]`);
    const area = document.getElementById(`${key}-alan`);
    if (!input || !area) return;
    const show = box.hidden;
    box.hidden = !show;
    area.hidden = show;
    btn.setAttribute('aria-pressed', String(show));
    btn.textContent = show ? pt('Edit') : pt('Preview');
    if (!show) return area.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    box.textContent = pt('Uploading…');
    try {
      const res = await fetch('/api/admin/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: input.value }) });
      if (!res.ok) throw new Error();
      // html, sunucuda renderMarkdown içinde sanitize-html'den geçmiştir (sitedeki sayfalarla aynı izin listesi).
      box.innerHTML = `<div>${(await res.json()).html}</div>`;
    } catch {
      box.textContent = pt('The preview could not be loaded.');
    }
  });
}
