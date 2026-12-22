import { pt } from '@/lib/pt';
import { useEffect, useRef, useState } from 'react';
import { LibraryDialog, type LibraryPurpose } from './post/LibraryDialog';

/** Sunucu formlarındaki görsel satırında (ImageField) "Kütüphaneden seç": seçilen görselin kimliği gizli alanla
 *  gönderilir; küçük resmi satırın betiği gösterir (bkz. scripts/image-fields). */
export default function LibraryPick({ name, purpose, title }: { name: string; purpose: LibraryPurpose; title: string }) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState('');
  const hidden = useRef<HTMLInputElement>(null);
  const field = () => hidden.current?.closest('[data-image-field]');
  useEffect(() => {
    const el = field();
    const clear = () => setId('');
    el?.addEventListener('library-clear', clear);
    return () => el?.removeEventListener('library-clear', clear);
  }, []);
  // Formun "kaydedilmemiş değişiklik" uyarısı `input` olayını dinler.
  useEffect(() => {
    if (id) hidden.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [id]);
  return (
    <>
      <input ref={hidden} type="hidden" name={name} value={id} />
      <button type="button" className="btn ghost small" onClick={() => setOpen(true)}>{pt('Library')}<span className="sr-only">: {title}</span></button>
      <LibraryDialog
        open={open}
        purpose={purpose}
        onCancel={() => setOpen(false)}
        onPick={(img) => {
          setId(img.id);
          field()?.dispatchEvent(new CustomEvent('library-pick', { detail: { url: img.preview, name: img.name ?? img.alt } }));
          setOpen(false);
        }}
      />
    </>
  );
}
