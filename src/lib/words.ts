// Kelime sayma. Çince, Japonca ve Tayca kelimeleri boşlukla ayırmaz: bu yazılarda sınırlar Intl.Segmenter ile bulunur.
// Sunucuda ve panelin düzenleyicisinde ortak kullanılır.

const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
let segmenter: Intl.Segmenter | null = null;

/** Metnin kelimeleri. Boşlukla ayrılan yazılarda boşluklardan bölünür (noktalama kelimeye yapışık kalır). */
export function splitWords(text: string): string[] {
  const s = text.trim();
  if (!s) return [];
  if (!SPACELESS.test(s)) return s.split(/\s+/);
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
  return [...segmenter.segment(s)].filter((x) => x.isWordLike).map((x) => x.segment);
}
export const countWords = (text: string) => splitWords(text).length;

/** Elle yazılan listelerdeki Arapça, Çince ve Japonca virgüller (، ， 、) düz virgüle döner; liste hep virgülle saklanır ve bölünür. */
export const plainCommas = (text: string) => text.replace(/[،，、]/g, ',');
/** Virgülle ayrılmış metnin parçaları (boşlar atılır). */
export const splitList = (text: string) => plainCommas(text).split(',').map((x) => x.trim()).filter(Boolean);
/** Bir hecesi ya da harfi tek başına sözcük olabilen yazılar: "en az üç harf" gibi sınırlar bunlarda ikiye iner. */
export const DENSE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
