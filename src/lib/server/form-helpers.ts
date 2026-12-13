// Panel formlarının ortak okuma yardımcıları ve kullanıcıya gösterilen form hatası.
import { UserError } from './http';

// Form gönderiminde satır sonları CRLF olur (gizli alan ya da metin kutusu): Markdown'da tek biçim kalsın.
export const s = (form: FormData, key: string, max = 100_000) => {
  const v = form.get(key);
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '';
};
export const file = (form: FormData, key: string) => {
  const v = form.get(key);
  return v instanceof File && v.size > 0 ? v : null;
};

export class FormError extends UserError {}
