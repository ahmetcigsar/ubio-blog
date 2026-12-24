// Yazı düzenleyicisinin blok, bölüm ve tablo işlemleri (saf işlevler).
import { describe, expect, it } from 'vitest';
import { pt } from '@/lib/pt';
import { changedParts, convertBlock, duplicateBlock, moveBlock, moveSection, removeBlock, restorePart, sections, splitBlocks } from '../src/components/admin/post/blocks';
import { addColumn, addRow, moveColumn, parseTable, removeColumn, removeRow, setAlign, setCell, tableMarkdown } from '../src/components/admin/post/table';
import { type Edit, imageWidth, smartEnter, withImageWidth } from '../src/components/admin/post/editing';
import { applyChanges, changes, diffLines, foldSame, sideBySide } from '../src/components/admin/post/diff';
import { findQuote } from '../src/components/admin/post/note-place';
import { placesOf } from '../src/components/admin/post/seo-places';
import { applyFormat, type Format, formatsAt } from '../src/components/admin/post/markdown';
import { brokenLinks, longParagraphs, repeatedWords } from '../src/components/admin/post/quality';

const run = (v: string, e: Edit | null) => (e ? v.slice(0, e.start) + e.text + v.slice(e.end) : v);
const kinds = (v: string) => splitBlocks(v).map((b) => b.kind);

describe('bloklara ayırma', () => {
  it('türleri tanır', () => {
    const v = '# A\n\nmetin\ndevamı\n\n### B\n- bir\n- iki\n  alt\n\n1. x\n\n- [ ] iş\n\n> söz\n\n> [!NOT]\n> not\n\n> [!DETAILS] Aç\n> içerik\n\n```js\n# kod\n\n- x\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n---\n\n![x](/a.png "alt (yazı)")\n![y](/b.png)\n\n[[Oku]](https://a.b)\n\n<div>x</div>';
    expect(kinds(v)).toEqual(['h2', 'p', 'h3', 'ul', 'ul', 'ol', 'task', 'quote', 'note', 'details', 'code', 'table', 'hr', 'image', 'button', 'html']);
  });
  it('kapanmamış kod bloğu metnin sonuna kadar sürer; boş metinde blok yoktur', () => {
    expect(kinds('```\na\n\n# b')).toEqual(['code']);
    expect(splitBlocks('\n\n')).toEqual([]);
  });
  it('blokların arası yalnızca boşluktur', () => {
    const v = 'a\n\n\n- b\n\n  c\n- d\nlazy\n\n> e\nf';
    let at = 0;
    for (const b of splitBlocks(v)) {
      expect(v.slice(at, b.start).trim()).toBe('');
      at = b.end;
    }
    expect(v.slice(at).trim()).toBe('');
  });
});

describe('blok işlemleri', () => {
  it('bloğu taşır, dokunulmayan aralıklar aynı kalır', () => {
    const v = 'a\n\nb\n\n\nc\n';
    expect(run(v, moveBlock(v, 2, 0))).toBe('c\n\na\n\nb\n');
    expect(run(v, moveBlock(v, 0, 2))).toBe('b\n\na\n\nc\n');
    expect(moveBlock(v, 1, 1)).toBeNull();
    expect(moveBlock(v, 1, 2)).toBeNull();
  });
  it('numaralı liste taşınınca yeniden sayılır', () => {
    const v = '1. a\n2. b\n3. c';
    expect(run(v, moveBlock(v, 2, 0))).toBe('1. c\n2. a\n3. b');
    expect(run(v, removeBlock(v, 0))).toBe('1. b\n2. c');
  });
  it('maddeyi listenin dışına ve paragrafı listenin arasına taşır', () => {
    const v = 'p\n\n- a\n- b';
    expect(run(v, moveBlock(v, 1, 0))).toBe('- a\n\np\n\n- b');
    expect(run(v, moveBlock(v, 0, 2))).toBe('- a\n\np\n\n- b');
  });
  it('taşınan bloğun yeni yeri imleç olarak döner', () => {
    const v = 'a\n\nb\n\nc';
    const e = moveBlock(v, 0, 3)!;
    expect(run(v, e).slice(e.cursor)).toBe('a');
  });
  it('çoğaltır ve siler', () => {
    expect(run('a\n\nb', duplicateBlock('a\n\nb', 0))).toBe('a\n\na\n\nb');
    expect(run('- a\n- b', duplicateBlock('- a\n- b', 0))).toBe('- a\n- a\n- b');
    expect(run('a\n\nb\n\nc', removeBlock('a\n\nb\n\nc', 1))).toBe('a\n\nc');
    expect(run('a', removeBlock('a', 0))).toBe('');
  });
  it('türünü değiştirir', () => {
    const c = (v: string, k: Parameters<typeof convertBlock>[2], i = 0) => run(v, convertBlock(v, i, k));
    expect(c('a\nb', 'h2')).toBe('## a b');
    expect(c('## a', 'p')).toBe('a');
    expect(c('a\nb', 'ul')).toBe('- a\n- b');
    expect(c('- a\n- b', 'ol')).toBe('1. a\n2. b');
    expect(c('1. a\n2. b', 'task', 1)).toBe('- [ ] a\n- [ ] b');
    expect(c('- a\n- b\n- c', 'p', 1)).toBe('- a\n\nb\n\n- c');
    expect(c('a\n\nb', 'note')).toBe('> [!NOTE]\n> a\n\nb');
    expect(c('> [!NOTE]\n> a\n>\n> b', 'quote')).toBe('> a\n>\n> b');
    expect(c('> [!TIP]\n> a', 'warning')).toBe('> [!WARNING]\n> a');
    expect(c('Başlık\nmetin', 'details')).toBe('> [!DETAILS] Başlık\n> metin');
    expect(c('> [!DETAILS] Başlık\n> metin', 'p')).toBe('Başlık\nmetin');
    expect(c('```js\nx\n```', 'p')).toBe('x');
    expect(convertBlock('| a |\n| --- |', 0, 'p')).toBeNull();
  });
});

describe('bölümler', () => {
  const v = 'giriş\n\n## A\n\na\n\n### A1\n\na1\n\n## B\n\nb\n';
  it('alt başlıklar bölümün içindedir', () => {
    expect(sections(v).map((s) => [s.level, s.text, v.slice(s.start, s.end).trim().split('\n').at(-1)])).toEqual([[2, 'A', 'a1'], [3, 'A1', 'a1'], [2, 'B', 'b']]);
  });
  it('bölümü taşır', () => {
    expect(run(v, moveSection(v, 2, 0))).toBe('giriş\n\n## B\n\nb\n\n## A\n\na\n\n### A1\n\na1\n');
    expect(run(v, moveSection(v, 0, 3))).toBe('giriş\n\n## B\n\nb\n\n## A\n\na\n\n### A1\n\na1\n');
    expect(moveSection(v, 0, 1)).toBeNull();
    expect(moveSection(v, 0, 2)).toBeNull();
  });
});

describe('tablo', () => {
  const src = '| Ad | Yaş |\n| :--- | ---: |\n| Ali \\| Veli | 3 |\n| x |';
  it('okur, yazar; eksik hücre boştur', () => {
    const t = parseTable(src)!;
    expect(t).toEqual({ rows: [['Ad', 'Yaş'], ['Ali | Veli', '3'], ['x', '']], align: ['left', 'right'] });
    expect(tableMarkdown(t)).toBe('| Ad | Yaş |\n| :--- | ---: |\n| Ali \\| Veli | 3 |\n| x |  |');
    expect(parseTable(tableMarkdown(t))).toEqual(t);
  });
  it('satır ve sütun işlemleri', () => {
    const t = parseTable('| a | b |\n| --- | --- |\n| 1 | 2 |')!;
    expect(addRow(t, 0).rows).toEqual([['a', 'b'], ['', ''], ['1', '2']]);
    expect(addColumn(t, 1).rows[1]).toEqual(['1', '', '2']);
    expect(removeRow(t, 0)).toBe(t);
    expect(removeRow(t, 1).rows).toEqual([['a', 'b']]);
    expect(removeColumn(removeColumn(t, 0), 0).rows).toEqual([['b'], ['2']]);
    expect(moveColumn(t, 0, 1).rows[0]).toEqual(['b', 'a']);
    expect(tableMarkdown(setAlign(setCell(t, 1, 0, 'x\ny'), 1, 'center'))).toBe('| a | b |\n| --- | :---: |\n| x y | 2 |');
  });
});

describe('yazım bulguları', () => {
  const at = (v: string, l = 'tr') => repeatedWords(v, l).map((f) => v.slice(f.from, f.to));
  it('art arda yinelenen kelime; ikileme hata değildir', () => {
    expect(at('Eve geldi ve ve oturdu')).toEqual(['ve ve']);
    expect(at('yavaş yavaş, tek tek yürüdü')).toEqual([]);
    expect(at('It was the the best', 'en')).toEqual(['the the']);
    expect(at('He had had enough', 'en')).toEqual([]);
  });
  it('yakın aralıkta üç kez geçen kelime; kod ve adres sayılmaz', () => {
    expect(at('Güzel bir film, güzel bir müzik, güzel bir son.')).toEqual(['Güzel', 'güzel', 'güzel']);
    expect(at('Güzel `güzel` [x](/güzel) güzel.')).toEqual([]);
  });
  it('uzun paragraf ve kırık bağlantı', () => {
    const long = Array(151).fill('söz').join(' ');
    expect(longParagraphs(`kısa\n\n${long}`)).toEqual([{ kind: 'paragraph', from: 6, to: 6 + long.length }]);
    const v = '[a](/yok) [b](/var) [c](https://s.t/yok/#x) ![g](/yok)';
    expect(brokenLinks(v, ['/yok'], 'https://s.t').map((f) => v.slice(f.from, f.to))).toEqual(['[a](/yok)', '[c](https://s.t/yok/#x)']);
  });
});

describe('tek tek onaylanan değişiklikler', () => {
  const pairs = [['Bu gün hava cok güzel.', 'Bugün hava çok güzel.'], ['a b c', 'a b c'], ['x\ny z', 'x\n\ny w z'], ['', 'yeni'], ['a', '']] as const;
  it('hepsi kabul edilince yeni, hepsi reddedilince eski metin çıkar', () => {
    for (const [x, y] of pairs) {
      const list = changes(x, y);
      expect(applyChanges(list, new Set())).toBe(y);
      expect(applyChanges(list, new Set(list.keys()))).toBe(x);
    }
  });
  it('değişiklikler ayrı ayrı seçilir', () => {
    const list = changes(...pairs[0]);
    const marked = list.flatMap((c, i) => ('same' in c ? [] : [i]));
    expect(marked).toHaveLength(2);
    expect(applyChanges(list, new Set([marked[0]!]))).toBe('Bu gün hava çok güzel.');
  });
});

describe('biçimlendirme', () => {
  /** Yazı alanının yerine geçen en küçük karşılık. */
  const area = (text: string) => {
    const s = text.indexOf('|');
    const e = text.lastIndexOf('|');
    const el = {
      value: text.replaceAll('|', ''), selectionStart: s, selectionEnd: e > s ? e - 1 : s,
      replace(from: number, to: number, insert: string, opts: { select?: [number, number] } = {}) {
        el.value = el.value.slice(0, from) + insert + el.value.slice(to);
        [el.selectionStart, el.selectionEnd] = opts.select ? [from + opts.select[0], from + opts.select[1]] : [from + insert.length, from + insert.length];
      },
    };
    return el;
  };
  const show = (el: ReturnType<typeof area>) => (el.selectionStart === el.selectionEnd ? `${el.value.slice(0, el.selectionStart)}|${el.value.slice(el.selectionStart)}` : `${el.value.slice(0, el.selectionStart)}|${el.value.slice(el.selectionStart, el.selectionEnd)}|${el.value.slice(el.selectionEnd)}`);
  const run2 = (text: string, f: Format) => {
    const el = area(text);
    applyFormat(el, f);
    return show(el);
  };
  it('kalın yapar ve geri alır; kelimeyi ve birden çok satırı sarar', () => {
    expect(run2('bir |iki| üç', 'bold')).toBe('bir **|iki|** üç');
    expect(run2('bir **|iki|** üç', 'bold')).toBe('bir |iki| üç');
    expect(run2('bir |**iki**| üç', 'bold')).toBe('bir |iki| üç');
    expect(run2('bir i|ki üç', 'bold')).toBe('bir **|iki|** üç');
    expect(run2('|- a\n- b |', 'bold')).toBe('|- **a**\n- **b**| ');
  });
  it('satır biçimlerini değiştirir ve kaldırır', () => {
    expect(run2('- a|', 'task')).toBe('- [ ] a|');
    expect(run2('- [x] a|', 'ul')).toBe('- a|');
    expect(run2('- a|', 'ul')).toBe('a|');
    expect(run2('## a|', 'h3')).toBe('### a|');
  });
  it('yeni bloklar', () => {
    expect(run2('a|', 'button')).toBe(`a\n\n[[${pt('Button text')}]](|https://|)\n\n`);
    expect(run2('|', 'details')).toBe(`> [!DETAILS] |${pt('Title of the section')}|\n> \n\n`);
    expect(run2('a| b', 'footnote')).toBe('a[^1] b\n\n[^1]: |');
  });
  it('imlecin yerindeki biçimler', () => {
    const v = '## bir **iki** `üç`';
    expect([...formatsAt(v, 11, 11)]).toEqual(['h2', 'bold']);
    expect([...formatsAt('- [ ] x', 7, 7)]).toEqual(['task']);
  });
  it('görev listesi yeni maddede de sürer', () => {
    expect(smartEnter('- [x] a', 7, 7)?.text).toBe('\n- [ ] ');
    expect(smartEnter('- [ ] ', 6, 6)).toEqual({ start: 0, end: 6, text: '', cursor: 0 });
  });
  it('görselin genişliği adresin sonunda saklanır', () => {
    expect(imageWidth('/a.jpg#w=50')).toEqual({ url: '/a.jpg', width: 50 });
    expect(imageWidth('/a.jpg#w=99')).toEqual({ url: '/a.jpg#w=99', width: null });
    expect(withImageWidth('/a.jpg#w=50', 75)).toBe('/a.jpg#w=75');
    expect(withImageWidth('/a.jpg#w=50', null)).toBe('/a.jpg');
  });
});

describe('sürümden tek bölüm', () => {
  const old = 'giriş\n\n## A\n\na eski\n\n### A1\n\na1\n\n## B\n\nb\n';
  it('yalnızca değişen ve silinen parçalar listelenir', () => {
    const now = 'giriş\n\n## A\n\na yeni\n\n### A1\n\na1\n\n## C\n\nc\n';
    expect(changedParts(now, old).map((c) => [c.index, c.old.title, c.now?.text ?? null])).toEqual([[1, 'A', '## A\n\na yeni'], [3, 'B', null]]);
  });
  it('var olan bölümün yerine, silinmişse eski komşusunun ardına konur; ötekiler değişmez', () => {
    const now = 'giriş\n\n## A\n\na yeni\n\n### A1\n\na1 yeni\n\n## C\n\nc\n';
    expect(run(now, restorePart(now, old, 1))).toBe('giriş\n\n## A\n\na eski\n\n### A1\n\na1 yeni\n\n## C\n\nc\n');
    expect(run(now, restorePart(now, old, 3))).toBe('giriş\n\n## A\n\na yeni\n\n### A1\n\na1 yeni\n\n## B\n\nb\n\n## C\n\nc\n');
    expect(run('## A\n\na\n', restorePart('## A\n\na\n', old, 0))).toBe('giriş\n\n## A\n\na\n');
    expect(restorePart(old, old, 1)).toBeNull();
  });
  it('aynı adlı bölümler sırasıyla eşlenir', () => {
    const [a, b] = ['## X\n\n1\n\n## X\n\n2', '## X\n\n1\n\n## X\n\n3'];
    expect(run(b, restorePart(b, a, 1))).toBe(a);
  });
});

describe('yan yana fark', () => {
  it('karşılıklı değişen satırlar aynı sıradadır', () => {
    const rows = sideBySide(foldSame(diffLines('a\nb\nc', 'a\nB\nB2\nc'), 0));
    expect(rows.map((r) => ('kind' in r ? 'katlı' : [r.left?.text, r.right?.text]))).toEqual(['katlı', ['b', 'B'], [undefined, 'B2'], 'katlı']);
  });
});

describe('notun yeri', () => {
  const src = '## Başlık\n\nBir **kalın** söz ve [bağlantı](https://a.b/c) var.\nAlt satır[^1].\n\n- [ ] ilk iş\n- ikinci iş\n\n> [!NOT]\n> kutu metni';
  const at = (q: string) => { const h = findQuote(src, q); return h && src.slice(...h); };
  it('işaretleri ve satır sonlarını atlayarak bulur', () => {
    expect(at('kalın söz ve bağlantı var. Alt satır')).toBe('kalın** söz ve [bağlantı](https://a.b/c) var.\nAlt satır');
    expect(at('ilk iş ikinci iş')).toBe('ilk iş\n- ikinci iş');
    expect(at('kutu metni')).toBe('kutu metni');
  });
  it('sonu değişmiş alıntı başından bulunur, hiç olmayan bulunmaz', () => {
    expect(at('Bir kalın söz ve bağlantı var. Bu cümle sonradan silindi')).toBe('Bir **kalın** söz ve [bağlantı');
    expect(at('olmayan bir cümle')).toBeNull();
  });
});

describe('SEO bulgusunun yeri', () => {
  const src = '## Kahve nedir\n\nKahve demlemek kolaydır.\n\n![](/a.png)\n\nİyi kahve taze olur.';
  const show = (id: string) => { const p = placesOf(id, src, 'Kahve', 'tr', 20); return p === 'title' ? p : p.map((x) => src.slice(...x)); };
  it('bulguya göre başlık, görsel, giriş ya da kelime gösterilir', () => {
    expect(show('kw-headings')).toEqual(['## Kahve nedir']);
    expect(show('kw-alt')).toEqual(['![](/a.png)']);
    expect(show('geo-intro')).toEqual(['Kahve demlemek kolaydır.']);
    expect(show('density')).toEqual(['Kahve', 'Kahve', 'kahve']);
    expect(show('kw-title')).toBe('title');
    expect(show('tags')).toEqual([]);
  });
});
