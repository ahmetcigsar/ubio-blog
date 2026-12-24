// Yazıdaki bloklar: açılır bölüm, görev listesi, düğme, görsel genişliği ve tablo hizası; sitede, RSS'te ve e-postada.
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from '../src/lib/server/html-to-markdown';
import { plainExcerpt, renderMarkdown } from '../src/lib/server/markdown';
import { letterHtml } from '../src/lib/server/newsletter-mail';
import { linksOf } from '../src/lib/server/seo-scan';
import { plainText } from '../src/lib/seo-analysis';

const md = (s: string) => renderMarkdown(s, { locale: 'tr' });

describe('açılır bölüm', () => {
  it('işaretin satırı başlık olur, gerisi içerik', () => {
    expect(md('> [!DETAILS] **Uzun** başlık\n> İçerik.\n>\n> - a')).toMatch(/^<details class="fold"><summary><strong>Uzun<\/strong> başlık<\/summary><div class="fold-body"><p>İçerik\.<\/p>\s*<ul>\s*<li>a<\/li>\s*<\/ul>\s*<\/div><\/details>/);
    expect(md('> [!DETAY]\n> İçerik.')).toContain('<summary>Ayrıntı</summary><div class="fold-body"><p>İçerik.</p>');
  });
  it('içinde not kutusu ve başka bir bölüm olabilir', () => {
    const html = md('> [!DETAILS] Dış\n> > [!NOTE]\n> > Not metni\n>\n> > [!DETAILS] İç\n> > Son');
    expect(html).toContain('<aside class="callout callout-note">');
    expect(html).toContain('<summary>İç</summary>');
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html.match(/<\/details>/g)).toHaveLength(2);
  });
  it('bölünen biçim ve zararlı HTML başlığı bozmaz', () => {
    expect(md('> [!DETAILS] **bir\n> iki**')).toContain('<summary>bir</summary>');
    expect(md('> [!DETAILS] <img src=x onerror=alert(1)>')).not.toContain('onerror');
    expect(md('<details open onclick="x()"><summary>Ham</summary>Metin</details>')).toBe('<details open><summary>Ham</summary>Metin</details>');
  });
});

describe('görev listesi', () => {
  it('işaretin adı vardır; form öğesi kalmaz', () => {
    const html = md('- [x] Bitti\n- [ ] Kaldı\n- Düz');
    expect(html).toContain('<li class="task task-done"><span class="task-box" role="img" aria-label="Yapıldı">☑</span> Bitti</li>');
    expect(html).toContain('<li class="task"><span class="task-box" role="img" aria-label="Yapılacak">☐</span> Kaldı</li>');
    expect(html).toContain('<li>Düz</li>');
    expect(html).not.toContain('<input');
  });
});

describe('düğme', () => {
  it('kendi satırında düğmedir; dış bağlantı kuralları geçerlidir', () => {
    expect(md('[[Satın al]](/yazilar)')).toBe('<p class="button-row"><a class="post-button" href="/yazilar">Satın al</a></p>\n');
    expect(md('[[A]](https://ornek.net)\n[[B]](/b)').match(/post-button/g)).toHaveLength(2);
    expect(md('[[A]](javascript:alert(1))')).not.toContain('javascript');
    expect(md('Metin [[A]](/b) içinde')).not.toContain('post-button');
  });
});

describe('görsel genişliği ve tablo hizası', () => {
  it('yalnızca tek başına duran görselde uygulanır', () => {
    expect(md('![a](https://x.y/a.jpg#w=50)')).toMatch(/^<figure class="img-w img-w-50"><img src="https:\/\/x\.y\/a\.jpg" alt="a"[^>]*><\/figure>/);
    expect(md('![a](https://x.y/a.jpg#w=33 "Alt")')).toContain('<figcaption>Alt</figcaption>');
    for (const s of ['Metin ![a](https://x.y/a.jpg#w=50) içinde', '![a](https://x.y/a.jpg#w=50)\n![b](https://x.y/b.jpg#w=50)']) expect(md(s)).not.toMatch(/data-w|#w=|img-w/);
  });
  it('hiza öznitelikte kalır', () => expect(md('| a | b |\n| :-: | --: |\n| 1 | 2 |')).toMatch(/<td align="center">1<\/td>\s*<td align="right">2<\/td>/));
});

describe('düz metin, e-posta ve içe aktarma', () => {
  const src = '> [!DETAILS] Başlık\n> İçerik\n\n- [x] Bitti\n\n[[Satın al]](https://ornek.net)';
  it('özette, kelime sayımında ve denetimde işaret kalmaz', () => {
    expect(plainExcerpt(src)).toBe('Başlık İçerik Bitti Satın al');
    expect(plainText(src)).toBe('Başlık İçerik Bitti Satın al');
    expect(linksOf('[[Satın al]](https://ornek.net)').map((l) => l.url)).toEqual(['https://ornek.net']);
  });
  it('e-postada bölüm açık durur, işaretler ve tablo görünür', () => {
    const html = letterHtml(`${src}\n\n> [!NOTE] Önemli\n> Not\n\n| a |\n| --: |\n| 1 |\n\n![x](https://x.y/a.jpg#w=50)`, undefined, 'tr');
    expect(html).toMatch(/<strong[^>]*>Başlık<\/strong><\/p>\s*<p[^>]*>İçerik/);
    expect(html).toMatch(/<li style="[^"]*list-style:none;">☑ Bitti/);
    expect(html).toContain('Not: Önemli');
    expect(html).toMatch(/<td align="right" style="[^"]*text-align:right">1/);
    expect(html).not.toMatch(/\[!|#w=|\[\[/);
  });
  it('HTML’den aktarılırken korunur', () => {
    expect(htmlToMarkdown('<details><summary>Başlık</summary><p>Bir</p><p>İki</p></details>')).toBe('> [!DETAILS] Başlık\n> Bir\n>\n> İki');
    expect(htmlToMarkdown('<ul><li><input type="checkbox" checked> Bitti</li><li><input type="checkbox"> Kaldı</li></ul>')).toBe('- [x] Bitti\n- [ ] Kaldı');
  });
});
