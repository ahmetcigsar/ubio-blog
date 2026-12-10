// İstenmeyen yorumlar: yasaklı kelimeler, engellenen kaynaklar ve çok bağlantılı yorumlar onaya düşmeden
// doğrudan "spam" olarak kaydedilir. Yorum silinmez; gelen kutusundaki Spam süzgecinden geri alınabilir.
import { getSettings, setSetting } from './content';

// Türkçe küçük harfe çevirmede "I" noktasız "ı" olur; "CASINO" ile "casino" eşleşsin diye ikisi de "i" sayılır.
const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i');
const MAX_LINKS = 2;
const MAX_BLOCKED = 500;

/** Site → Tercihler'de girilen kelimeler (virgül ya da satırla ayrılır; en az 3 harf). */
export const spamWords = () =>
  [...new Set((getSettings().spamWords ?? '').split(/[\n,]/).map((w) => fold(w.trim())).filter((w) => w.length >= 3))].slice(0, 200);

/** Engellenen kaynaklar: IP adresinin kendisi değil, yorumla birlikte saklanan özeti. */
export function blockedSources(): string[] {
  try {
    const v = JSON.parse(getSettings().blockedSources || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setBlocked(ipHash: string, blocked: boolean) {
  const rest = blockedSources().filter((h) => h !== ipHash);
  // Sınır dolduysa en eski engel düşer.
  setSetting('blockedSources', JSON.stringify(blocked ? [...rest, ipHash].slice(-MAX_BLOCKED) : rest));
}

/** Yorum neden spam sayılıyor; sayılmıyorsa null. */
export function spamReason(text: string, ipHash: string): 'blocked' | 'word' | 'links' | null {
  if (blockedSources().includes(ipHash)) return 'blocked';
  const flat = fold(text);
  if (spamWords().some((w) => flat.includes(w))) return 'word';
  if ((flat.match(/https?:\/\/|www\./g) ?? []).length > MAX_LINKS) return 'links';
  return null;
}
