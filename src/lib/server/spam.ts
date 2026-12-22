// İstenmeyen yorumlar: yasaklı kelimeler, engellenen kaynaklar ve çok bağlantılı yorumlar onaya düşmeden
// doğrudan "spam" olarak kaydedilir. Yorum silinmez; gelen kutusundaki Spam süzgecinden geri alınabilir.
import { desc, inArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import { getSettings, setSetting } from './content';
import { DENSE_SCRIPT, splitList } from '../words';
import { commentRules } from './site-settings';

// Türkçe küçük harfe çevirmede "I" noktasız "ı" olur; "CASINO" ile "casino" eşleşsin diye ikisi de "i" sayılır.
const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i');
const MAX_BLOCKED = 500;

const words = (raw: string | undefined) => [...new Set((raw ?? '').split('\n').flatMap(splitList).map(fold).filter((w) => w.length >= (DENSE_SCRIPT.test(w) ? 2 : 3)))].slice(0, 200);
/** Site → Yorumlar'da girilen kelimeler (virgül ya da satırla ayrılır; en az 3 harf; Çince, Japonca ve Korecede 2). Bunlardan biri geçen yorum spam sayılır. */
export const spamWords = () => words(getSettings().spamWords);
/** Bunlardan biri geçen yorum spam sayılmaz ama güvenilen yazardan gelse de onaya düşer. */
export const holdWords = () => words(getSettings().holdWords);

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

/** Spam sayılma nedeni; `manual`: yönetici işaretledi. */
export type SpamReason = 'blocked' | 'word' | 'links' | 'manual';

/** Yorum ya da mesaj neden spam sayılıyor; sayılmıyorsa null. */
export function spamReason(text: string, ipHash: string): Exclude<SpamReason, 'manual'> | null {
  if (blockedSources().includes(ipHash)) return 'blocked';
  const flat = fold(text);
  if (spamWords().some((w) => flat.includes(w))) return 'word';
  if ((flat.match(/https?:\/\/|www\./g) ?? []).length > commentRules().maxLinks) return 'links';
  return null;
}

/** Yorum beklemeden yayımlanamaz mı: bekletilecek kelimelerden biri ya da herhangi bir bağlantı içeriyor. */
export function mustHold(text: string) {
  const flat = fold(text);
  return holdWords().some((w) => flat.includes(w)) || /https?:\/\/|www\./.test(flat);
}

/** Metin bir şey soruyor mu: adreslerin dışında soru işareti var. */
export const asksSomething = (text: string) => /[?？؟]/.test(text.replace(/https?:\/\/\S+|www\.\S+/g, ''));

/** Panel için engellenen kaynaklar: her birinden gelen son yorumun yazarı ve tarihi, yorum sayısı. */
export function blockedDetails() {
  const list = blockedSources();
  if (!list.length) return [];
  const rows = db
    .select({ ipHash: schema.comments.ipHash, name: schema.comments.name, createdAt: schema.comments.createdAt })
    .from(schema.comments)
    .where(inArray(schema.comments.ipHash, list))
    .orderBy(desc(schema.comments.createdAt))
    .all();
  return list
    .map((hash) => {
      const mine = rows.filter((r) => r.ipHash === hash);
      return { hash, name: mine[0]?.name ?? null, last: mine[0]?.createdAt ?? null, count: mine.length };
    })
    .reverse();
}
