// Sık sorulan sorular sayfasındaki sorular ve yanıtları (schema.org FAQPage). Sorular metnin başlıklarıdır.

export interface FaqItem { question: string; answer: string }

/** Markdown'daki başlıklar ve altlarındaki metin. Soru işaretiyle biten başlık varsa yalnızca onlar sorudur (aradaki bölüm
 *  başlıkları karışmasın); yoksa altında metin olan her başlık. Yanıt Markdown olarak döner. */
export function faqItems(body: string, max = 50): FaqItem[] {
  const items: FaqItem[] = [];
  let open: { question: string; lines: string[] } | null = null;
  let fence = false;
  const close = () => {
    const answer = open?.lines.join('\n').trim();
    if (open && answer) items.push({ question: open.question, answer });
    open = null;
  };
  for (const line of body.split('\n')) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      close();
      open = { question: heading[1]!.replace(/[*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim(), lines: [] };
    } else open?.lines.push(line);
  }
  close();
  const asked = items.filter((x) => /[?？؟]$/.test(x.question));
  return (asked.length ? asked : items).slice(0, max);
}
