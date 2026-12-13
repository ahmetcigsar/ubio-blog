// Yazı düzenleyicisinin saf yardımcıları ve sitedeki Markdown eklentileri (altyazı, not kutusu, gömme), ayrıca
// sunucudaki yazı işlemleri: içerik tarihi, sürüm ayrıntıları, çöp kutusu, toplu işlemler, etiketler, şablonlar.
import { describe, expect, it } from 'vitest';
import { importMarkdown, indentList, linkOnPaste, nextFootnote, outline, parseFrontmatter, smartEnter, stats } from '../src/components/admin/post/editing';
import { diffLines, foldSame } from '../src/components/admin/post/diff';
import { findAll } from '../src/components/admin/post/FindBar';
import { highlight } from '../src/components/admin/post/highlight';

describe('akıllı listeler', () => {
  it('madde listesini sürdürür', () => {
    const v = '- elma';
    expect(smartEnter(v, v.length, v.length)).toEqual({ start: 6, end: 6, text: '\n- ', cursor: 9 });
  });
  it('numaralı listede sayıyı artırır, girintiyi korur', () => {
    const v = '  3. üç';
    expect(smartEnter(v, v.length, v.length)?.text).toBe('\n  4. ');
  });
  it('boş maddede listeyi bitirir', () => {
    const v = 'a\n- ';
    expect(smartEnter(v, v.length, v.length)).toEqual({ start: 2, end: 4, text: '', cursor: 2 });
  });
  it('alıntıyı sürdürür', () => {
    const v = '> söz';
    expect(smartEnter(v, v.length, v.length)?.text).toBe('\n> ');
  });
  it('liste dışında ve seçimde karışmaz', () => {
    expect(smartEnter('düz metin', 9, 9)).toBeNull();
    expect(smartEnter('- a', 2, 3)).toBeNull();
  });
  it('Tab maddeyi içeri, ⇧Tab dışarı alır; liste dışında null', () => {
    expect(indentList('- a', 3, 3, false)?.text).toBe('  - a');
    expect(indentList('1. a', 4, 4, false)?.text).toBe('   1. a');
    expect(indentList('  - a', 5, 5, true)?.text).toBe('- a');
    expect(indentList('düz', 1, 1, false)).toBeNull();
  });
});

describe('yapıştırma', () => {
  it('seçili metnin üstüne adres bağlantı olur', () => {
    expect(linkOnPaste('bir site', 4, 8, 'https://ornek.com')).toEqual({ start: 4, end: 8, text: '[site](https://ornek.com)', cursor: 29 });
  });
  it('seçim yoksa ya da yapıştırılan adres değilse dokunmaz', () => {
    expect(linkOnPaste('x', 1, 1, 'https://a.b')).toBeNull();
    expect(linkOnPaste('abc', 0, 3, 'düz metin')).toBeNull();
  });
});

describe('anahat, istatistik, dipnot', () => {
  const body = '## Giriş\n\nMetin [bağ](/x) ![g](/g.png)\n\n```\n## kod içi\n```\n\n### Alt\n\n[^1] ve [^3]';
  it('kod bloğundaki başlığı saymaz', () => {
    expect(outline(body).map((h) => [h.level, h.text])).toEqual([[2, 'Giriş'], [3, 'Alt']]);
  });
  it('başlığa giden konum doğru', () => {
    const h = outline(body)[1]!;
    expect(body.slice(h.offset, h.offset + 7)).toBe('### Alt');
  });
  it('görsel ve bağlantı sayısı', () => {
    expect(stats(body)).toMatchObject({ images: 1, links: 1, headings: 2 });
  });
  it('sıradaki dipnot numarası', () => expect(nextFootnote(body)).toBe(4));
});

describe('Markdown içe aktarma', () => {
  it('önbilgiyi okur', () => {
    const src = '---\ntitle: "Merhaba"\ntags: [a, b]\ndescription: Kısa\ndate: 2024-05-01\n---\n\nGövde';
    expect(parseFrontmatter(src).data).toMatchObject({ title: 'Merhaba', tags: ['a', 'b'], description: 'Kısa', date: '2024-05-01' });
    expect(importMarkdown(src)).toMatchObject({ title: 'Merhaba', body: 'Gövde', excerpt: 'Kısa', tags: 'a, b' });
  });
  it('önbilgi yoksa ilk # başlığı başlık olur; liste biçimli etiketler', () => {
    expect(importMarkdown('# Başlık\n\nMetin')).toMatchObject({ title: 'Başlık', body: 'Metin' });
    expect(importMarkdown('---\ntags:\n  - x\n  - y\n---\nB').tags).toBe('x, y');
  });
});

describe('sürüm farkı', () => {
  it('eklenen ve silinen satırları, değişen kelimeleri bulur', () => {
    const d = diffLines('a\nb eski\nc', 'a\nb yeni\nc\nd');
    expect(d.map((l) => l.kind)).toEqual(['same', 'del', 'add', 'same', 'add']);
    expect(d[1]!.parts?.find((p) => p.changed)?.text).toBe('eski');
    expect(d[2]!.parts?.find((p) => p.changed)?.text).toBe('yeni');
  });
  it('uzun aynı bölümleri katlar', () => {
    const a = Array.from({ length: 20 }, (_, i) => `s${i}`).join('\n');
    const folded = foldSame(diffLines(a, `${a}\nyeni`));
    expect(folded[0]).toEqual({ kind: 'fold', count: 18 });
  });
  it('bul: Türkçe büyük-küçük harf', () => expect(findAll('İstanbul ve istanbul', 'istanbul')).toEqual([0, 12]));
});

describe('sitedeki Markdown eklentileri', async () => {
  const { renderMarkdown, embedOf } = await import('../src/lib/server/markdown');
  it('başlıklı tek görsel altyazılı figure olur', () => {
    const html = renderMarkdown('![Kedi](https://ornek.com/k.jpg "Bahçede")');
    expect(html).toContain('<figure>');
    expect(html).toContain('<figcaption>Bahçede</figcaption>');
  });
  it('not kutuları (Türkçe ve İngilizce işaret)', () => {
    const tr = renderMarkdown('> [!İPUCU]\n> Su için.', { locale: 'tr' });
    expect(tr).toContain('class="callout callout-tip"');
    expect(tr).toContain('<p class="callout-title">İpucu</p>');
    expect(tr).toContain('Su için.');
    expect(tr).not.toContain('[!');
    expect(renderMarkdown('> [!WARNING]\n> x', { locale: 'en' })).toContain('callout-warning');
    // Tanınmayan işaret sıradan alıntı kalır.
    expect(renderMarkdown('> [!FOO]\n> x')).toContain('<blockquote>');
  });
  it('kendi satırındaki YouTube adresi tıklanınca yüklenen oynatıcı olur; metin içindeki bağlantı olduğu gibi kalır', () => {
    const html = renderMarkdown('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(html).toContain('data-embed="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"');
    expect(html).not.toContain('<iframe');
    expect(renderMarkdown('Bak: https://www.youtube.com/watch?v=dQw4w9WgXcQ')).not.toContain('data-embed');
  });
  it('gömme adresleri', () => {
    expect(embedOf('https://youtu.be/dQw4w9WgXcQ?t=42')?.src).toContain('start=42');
    expect(embedOf('https://vimeo.com/76979871')?.src).toBe('https://player.vimeo.com/video/76979871?autoplay=1');
    expect(embedOf('https://open.spotify.com/intl-tr/track/4uLU6hMCjMI75M1A2tKUQC')).toMatchObject({ service: 'Spotify', height: 152 });
    expect(embedOf('https://ornek.com/video')).toBeNull();
  });
});

describe('yazı işlemleri (veritabanı)', async () => {
  const { db, schema } = await import('../src/db');
  const { eq } = await import('drizzle-orm');
  const { savePost, postSnapshot, listRevisions, getRevision } = await import('../src/lib/server/admin');
  const posts = await import('../src/lib/server/posts');
  const form = (f: Record<string, string>) => {
    const d = new FormData();
    for (const [k, v] of Object.entries(f)) d.append(k, v);
    return d;
  };
  const row = (id: number) => db.select().from(schema.posts).where(eq(schema.posts.id, id)).get()!;

  it('içerik tarihi yalnızca metin değişince ilerler; seri kaydedilir', async () => {
    const id = await savePost(form({ status: 'draft', title_tr: 'Seri yazısı', body_tr: 'bir', series_tr: 'Yolculuk' }), null);
    const first = row(id).contentUpdatedAt!;
    expect(postSnapshot(id)!.drafts.tr!.series).toBe('Yolculuk');
    await new Promise((r) => setTimeout(r, 1100));
    await savePost(form({ status: 'draft', title_tr: 'Seri yazısı', body_tr: 'bir', series_tr: 'Yolculuk', featured: 'on' }), id);
    expect(row(id).contentUpdatedAt!.getTime()).toBe(first.getTime());
    await savePost(form({ status: 'draft', title_tr: 'Seri yazısı', body_tr: 'iki', series_tr: 'Yolculuk' }), id);
    expect(row(id).contentUpdatedAt!.getTime()).toBeGreaterThan(first.getTime());
  });

  it('sürüm, metnin yanındaki alanları saklar; yayın anı işaretlenir', async () => {
    const id = await savePost(form({ status: 'draft', title_tr: 'Sürümlü', body_tr: 'ilk metin', excerpt_tr: 'özet 1', tags_tr: 'a' }), null);
    await savePost(form({ status: 'published', title_tr: 'Sürümlü', body_tr: 'ikinci metin', excerpt_tr: 'özet 2', tags_tr: 'a, b' }), id);
    const list = listRevisions(id);
    expect(list.some((r) => r.published)).toBe(true);
    const old = list.find((r) => !r.published)!;
    expect(getRevision(old.id)!.meta).toMatchObject({ excerpt: 'özet 1', tags: ['a'] });
  });

  it('çöp kutusu: taslağa döner, düzenlenemez, geri alınır', async () => {
    const id = await savePost(form({ status: 'published', title_tr: 'Çöpe gidecek', body_tr: 'x' }), null);
    posts.trashPost(id);
    expect(row(id)).toMatchObject({ status: 'draft' });
    expect(row(id).deletedAt).toBeInstanceOf(Date);
    await expect(savePost(form({ title_tr: 'değişti' }), id)).rejects.toThrow(/çöp/);
    posts.restorePost(id);
    expect(row(id).deletedAt).toBeNull();
  });

  it('süresi dolan çöp kalıcı silinir', async () => {
    const id = await savePost(form({ status: 'draft', title_tr: 'Eski çöp', body_tr: 'x' }), null);
    db.update(schema.posts).set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(schema.posts.id, id)).run();
    expect(await posts.purgeTrash()).toBeGreaterThanOrEqual(1);
    expect(postSnapshot(id)).toBeNull();
  });

  it('toplu işlemler: etiket ekle/kaldır, öne çıkar; kalıcı silme yalnızca çöptekine', async () => {
    const a = await savePost(form({ status: 'draft', title_tr: 'Toplu A', body_tr: 'x' }), null);
    const b = await savePost(form({ status: 'draft', title_tr: 'Toplu B', body_tr: 'x', tags_tr: 'eski' }), null);
    expect(await posts.bulkPosts([a, b], 'addTag', 'Yeni')).toBe(2);
    expect(postSnapshot(a)!.drafts.tr!.tags).toBe('yeni');
    expect(await posts.bulkPosts([a, b], 'feature')).toBe(2);
    expect(row(b).featured).toBe(true);
    expect(await posts.bulkPosts([a], 'delete')).toBe(0);
    expect(await posts.bulkPosts([a], 'trash')).toBe(1);
    expect(await posts.bulkPosts([a], 'delete')).toBe(1);
    expect(postSnapshot(a)).toBeNull();
  });

  it('çöpe taşımayı geri alma: yayındaki yazı yeniden yayına, taslak taslağa döner', async () => {
    const live = await savePost(form({ status: 'published', title_tr: 'Geri alınacak yayın', body_tr: 'x' }), null);
    const draft = await savePost(form({ status: 'draft', title_tr: 'Geri alınacak taslak', body_tr: 'x' }), null);
    expect(await posts.bulkPosts([live, draft], 'trash')).toBe(2);
    expect(await posts.bulkPosts([live, draft], 'undoTrash', undefined, { restore: [live] })).toBe(2);
    expect(row(live)).toMatchObject({ status: 'published', deletedAt: null });
    expect(row(draft)).toMatchObject({ status: 'draft', deletedAt: null });
  });

  it('takvimden tarih taşıma: taslak ve zamanlanmış yazı taşınır, yayındaki ve geçmişe çekilen zamanlanmış taşınmaz', async () => {
    const later = new Date(Date.now() + 5 * 86_400_000);
    const draft = await savePost(form({ status: 'draft', title_tr: 'Planlı taslak', body_tr: 'x' }), null);
    expect(await posts.bulkPosts([draft], 'reschedule', undefined, { date: later.toISOString() })).toBe(1);
    expect(row(draft).publishedAt!.getTime()).toBe(Math.floor(later.getTime() / 1000) * 1000);
    const live = await savePost(form({ status: 'published', title_tr: 'Yayında olan', body_tr: 'x' }), null);
    await expect(posts.bulkPosts([live], 'reschedule', undefined, { date: later.toISOString() })).rejects.toThrow(/Yayındaki/);
    db.update(schema.posts).set({ status: 'published', publishedAt: later }).where(eq(schema.posts.id, draft)).run();
    await expect(posts.bulkPosts([draft], 'reschedule', undefined, { date: new Date(Date.now() - 86_400_000).toISOString() })).rejects.toThrow(/geçmiş/);
    await expect(posts.bulkPosts([draft], 'reschedule', undefined, { date: 'olmaz' })).rejects.toThrow(/tarih/);
  });

  it('yeni yazıda "Abonelere duyur" E-bülten modülünün ayarına uyar (varsayılan kapalı)', async () => {
    const { saveModule } = await import('../src/lib/server/modules');
    expect(postSnapshot(null)!.announce).toBe(false);
    saveModule('newsletter', { settings: { announceDefault: true } });
    expect(postSnapshot(null)!.announce).toBe(true);
    saveModule('newsletter', { settings: { announceDefault: false } });
  });

  it('E-bülten modülü eski abonelik ayarlarından başlar, kaydedilince kendi ayarını kullanır', async () => {
    const { setSetting } = await import('../src/lib/server/content');
    const { forgetModules, moduleState, saveModule } = await import('../src/lib/server/modules');
    const { newsletterOn } = await import('../src/lib/server/newsletter');
    db.delete(schema.settings).where(eq(schema.settings.key, 'module:newsletter')).run();
    setSetting('newsletter', 'off');
    setSetting('announceDefault', 'on');
    forgetModules();
    expect(moduleState('newsletter')).toEqual({ enabled: false, settings: { frequency: 'each', digestDay: '1', announceDefault: true } });
    expect(newsletterOn()).toBe(false);
    // Modül bir kez kaydedilince eski satır artık okunmaz.
    saveModule('newsletter', {});
    setSetting('newsletter', 'on');
    forgetModules();
    expect(moduleState('newsletter').enabled).toBe(false);
    saveModule('newsletter', { enabled: true, settings: { announceDefault: false } });
    expect(moduleState('newsletter')).toMatchObject({ enabled: true, settings: { announceDefault: false } });
  });

  it('metin araması eşleşmenin geçtiği yerden alıntı döndürür', async () => {
    const { searchPostBodies } = await import('../src/lib/server/post-list');
    const id = await savePost(form({ status: 'draft', title_tr: 'Aranan', body_tr: 'Giriş cümlesi.\n\n## Bölüm\n\nBurada **gizli kelime** geçiyor ve devam ediyor.' }), null);
    const hit = searchPostBodies('GİZLİ kelime').find((h) => h.id === id);
    expect(hit?.snippet).toMatch(/gizli kelime/);
    expect(hit?.snippet).not.toMatch(/\*\*/);
  });

  it('etiketi yeniden adlandırma birleştirir', async () => {
    const id = await savePost(form({ status: 'draft', title_tr: 'Etiketli', body_tr: 'x', tags_tr: 'kitap, okuma' }), null);
    posts.renameTag('tr', 'kitap', 'okuma');
    expect(postSnapshot(id)!.drafts.tr!.tags).toBe('okuma');
    posts.deleteTag('tr', 'okuma');
    expect(postSnapshot(id)!.drafts.tr!.tags).toBe('');
  });

  it('şablonlar ve otomatik kayıt', async () => {
    posts.saveTemplate('İnceleme', '## Özet');
    posts.saveTemplate('inceleme', '## Güncel');
    expect(posts.listTemplates()).toEqual([expect.objectContaining({ name: 'İnceleme', body: '## Güncel' })]);
    const id = await savePost(form({ status: 'published', title_tr: 'Yayında', body_tr: 'x' }), null);
    // Kayıt zamanı saniye çözünürlüğünde: otomatik kayıt bir sonraki saniyede olmalı.
    await new Promise((r) => setTimeout(r, 1100));
    posts.saveAutosave(id, { state: { a: 1 } });
    expect(postSnapshot(id)!.autosave?.data).toBe('{"state":{"a":1}}');
    await savePost(form({ status: 'published', title_tr: 'Yayında', body_tr: 'y' }), id);
    expect(postSnapshot(id)!.autosave).toBeNull();
  });
});

describe('yapay zekâ yardımı', async () => {
  const ai = await import('../src/lib/server/ai');
  it('girdiyi alan alan sınırlar, eksik alanı boş verir', () => {
    const d = ai.cleanDraft({ title: 'x'.repeat(500), body: 'b', tags: 3 });
    expect(d.title).toHaveLength(200);
    expect(d).toMatchObject({ body: 'b', tags: '', excerpt: '' });
  });
  it('anahtar yokken kapalıdır ve istek göndermez', async () => {
    if (ai.aiReady()) return;
    await expect(ai.suggestFields(ai.cleanDraft({ body: 'x' }), 'tr', [], 'site')).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });
});

describe('Markdown görünümü', () => {
  const kinds = (src: string) => highlight(src).map((t) => `${t.kinds.join('+') || '-'}:${t.text}`);
  const samples = [
    '## Neden kendi sitem\n\nMetin **kalın** ve ~~eski~~ ve `kod`.',
    '> [!NOT] dikkat\n> alıntı [bağlantı](/yazilar/x)\n\n- madde\n  1. iç\n- [x] bitti',
    '```js\nconst a = 1;\n```\nsonra\n---\n| a | b |\n|---|:-:|\n| 1 | 2 |',
    '![alt](https://ahmet.bio/a.jpg "x")\nhttps://youtu.be/abc dipnot[^1]\n\n[^1]: kaynak',
    '',
    '\n\n',
    '**yarım',
  ];
  it('parçaların metni girdinin aynısıdır (satırlar kaymasın)', () => {
    for (const s of samples) expect(highlight(s).map((t) => t.text).join('')).toBe(s);
  });
  it('başlık, kalın, kod ve bağlantıyı ayırır', () => {
    expect(kinds('## Başlık')).toEqual(['heading+mark:## ', 'heading:Başlık']);
    expect(kinds('a **b** c')).toEqual(['-:a ', 'mark:**', 'strong:b', 'mark:**', '-: c']);
    expect(kinds('[x](/y)')).toEqual(['mark:[', 'link:x', 'url:](/y)']);
    expect(kinds('`k`')).toEqual(['mark:`', 'code:k', 'mark:`']);
  });
  it('kod bloğunun içini satır içi kurallarla işlemez', () => {
    expect(kinds('```\n**a**\n```')).toEqual(['mark:```', '-:\n', 'codeblock:**a**', '-:\n', 'mark:```']);
  });
  it('liste ve alıntı işaretlerini ayırır', () => {
    expect(kinds('- a')).toEqual(['list:-', '-: a']);
    expect(kinds('> [!UYARI] b')).toEqual(['mark:> [!UYARI]', 'quote: b']);
  });
});
