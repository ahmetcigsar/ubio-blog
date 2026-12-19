// Bağlantılar: panelden eklenen satırlar sayfada, kısa adres sunucuda sayarak yönlendirir, tıklamanın geldiği yer
// ayrı tutulur, kartvizit dosyası ve panel önizlemesi.
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const origin = new URL(url).origin;
const VISITOR = 'Mozilla/5.0 (e2e visitor)';
const get = (p: string, ua = VISITOR) => fetch(url + p, { redirect: 'manual', headers: { 'user-agent': ua } });
const api = async (body: object) => {
  const res = await fetch(`${url}/api/admin/link`, { method: 'POST', redirect: 'manual', headers: { cookie, origin, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (e2e)' }, body: JSON.stringify(body) });
  return { status: res.status, data: (await res.json()) as { links: Row[]; id?: number; error?: string; items?: { label: string; url: string; known: boolean }[]; added?: number } };
};
interface Row { id: number; kind: string; label: string; clicks: number; sources: Record<string, number>; slug: string | null }
const event = (body: object, ua = VISITOR) => fetch(`${url}/api/olay`, { method: 'POST', headers: { origin, 'content-type': 'text/plain', 'user-agent': ua }, body: JSON.stringify(body) });
const query = <T>(sql: string, ...args: unknown[]) => {
  const d = new Database(inject('dbPath'), { readonly: true });
  try {
    return d.prepare(sql).all(...args) as T[];
  } finally {
    d.close();
  }
};
const shopId = () => query<{ id: number }>("select id from links where slug = 'magaza'")[0]!.id;

// Diğer test dosyaları (site taraması, ayarlar) bu dosyanın eklediği satırları görmesin: sonunda silinir.
let before: number[] = [];
beforeAll(() => {
  before = query<{ id: number }>('select id from links').map((r) => r.id);
});
afterAll(async () => {
  for (const { id } of query<{ id: number }>('select id from links')) if (!before.includes(id)) await api({ action: 'delete', id });
  await api({ action: 'options', share: true, vcard: false });
});

describe('bağlantılar sayfası', () => {
  it('hazır bloklarla açılır: en yeni yazı, bölümler ve iletişim', async () => {
    const html = await (await get('/baglantilar')).text();
    expect(html).toContain('href="/yazilar/');
    expect(html).toContain('href="/iletisim"');
    expect(html).toContain('"@type":"ProfilePage"');
    expect(html).toContain('data-src="links"');
  });

  it('düğme, ara başlık, oynatıcı ve RSS satırı sahibinin sırasıyla çizilir', async () => {
    const shop = await api({ action: 'save', link: { id: null, kind: 'auto', label: 'Mağaza', note: 'Baskılar', url: 'https://magaza.example/urunler', featured: true, badge: true, slug: 'magaza' } });
    expect(shop.status).toBe(200);
    expect((await api({ action: 'save', link: { id: null, kind: 'heading', label: 'Projeler', url: '' } })).status).toBe(200);
    expect((await api({ action: 'save', link: { id: null, kind: 'embed', label: 'Son video', url: 'https://youtu.be/dQw4w9WgXcQ' } })).status).toBe(200);
    expect((await api({ action: 'save', link: { id: null, kind: 'auto', label: 'Video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', hideOn: ['links'] } })).status).toBe(200);
    expect((await api({ action: 'block', kind: 'rss' })).status).toBe(200);
    const bad = await api({ action: 'save', link: { id: null, kind: 'auto', label: 'Kötü', url: 'javascript:alert(1)' } });
    expect([bad.status, Boolean(bad.data.error)]).toEqual([400, true]);
    const taken = await api({ action: 'save', link: { id: null, kind: 'auto', label: 'Çakışan', url: 'https://a.example', slug: 'yazilar' } });
    expect(taken.status).toBe(400);

    const html = await (await get('/baglantilar')).text();
    // Sayfanın kendi bölümü: üstteki gezinme ve alttaki alt bilgi dışında.
    const bio = html.split('data-src="links"')[1]!.split('<footer')[0]!;
    const at = (text: string) => bio.indexOf(text);
    expect(at('https://magaza.example/urunler')).toBeGreaterThan(0);
    expect(html).toMatch(/class="row-link featured[^"]*"[^>]*href="https:\/\/magaza\.example\/urunler"|href="https:\/\/magaza\.example\/urunler"[^>]*class="row-link featured/);
    expect(html).toContain('Baskılar');
    expect(html).toContain('>Yeni<');
    // Sıra: mağaza, ara başlık, oynatıcı, RSS; iletişim en altta kalır.
    expect([at('https://magaza.example/urunler') < at('>Projeler<'), at('>Projeler<') < at('data-embed="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), at('data-embed=') < at('href="/rss.xml"'), at('href="/rss.xml"') < at('<li class="c-contact')]).toEqual([true, true, true, true]);
    // Oynatıcı tıklanana dek yüklenmez: sayfada çerçeve yoktur.
    expect(html).not.toContain('<iframe');
    // Bağlantılar sayfasında gizlenen hesap burada çıkmaz ama alt bilgide durur.
    expect(bio).not.toContain('watch?v=dQw4w9WgXcQ');
    expect(html.split('<footer')[1]).toContain('watch?v=dQw4w9WgXcQ');
  });

  it('kısa adres bağlantıya yönlendirir ve aynı ziyaretçiyi bir kez sayar; bot ve yönetici sayılmaz', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await get('/magaza');
      expect([res.status, res.headers.get('location'), res.headers.get('cache-control')]).toEqual([302, 'https://magaza.example/urunler', 'no-store']);
    }
    expect((await get('/magaza', 'Googlebot/2.1')).status).toBe(302);
    expect((await fetch(`${url}/magaza`, { redirect: 'manual', headers: { cookie, 'user-agent': 'Mozilla/5.0 (owner)' } })).status).toBe(302);
    expect((await get('/olmayan-kisa-adres')).status).toBe(404);
    expect(query("select clicks from links where slug = 'magaza'")).toEqual([{ clicks: 1 }]);
    expect(query('select source, n from link_click_sources where link_id = ?', shopId())).toEqual([{ source: 'short', n: 1 }]);
  });

  it('tıklamanın geldiği yer ayrı sayılır; panel satırında görünür', async () => {
    const id = shopId();
    expect((await event({ t: 'c', id, s: 'links' }, 'Mozilla/5.0 (second browser)')).status).toBe(204);
    expect((await event({ t: 'c', id, s: 'uydurma' }, 'Mozilla/5.0 (third browser)')).status).toBe(204);
    const { data } = await api({ action: 'hide', id, hidden: false });
    const row = data.links.find((l) => l.id === id)!;
    expect([row.clicks, row.sources]).toEqual([3, { short: 1, links: 1, other: 1 }]);
  });

  it('gizlenen bağlantının kısa adresi çalışmaz', async () => {
    const id = shopId();
    await api({ action: 'hide', id, hidden: true });
    expect((await get('/magaza', 'Mozilla/5.0 (fourth browser)')).status).toBe(404);
    expect(await (await get('/baglantilar')).text()).not.toContain('magaza.example');
    await api({ action: 'hide', id, hidden: false });
  });

  it('kartvizit dosyası yalnızca açıkken verilir', async () => {
    expect((await get('/contact.vcf')).status).toBe(404);
    await api({ action: 'options', share: true, vcard: true });
    const res = await get('/contact.vcf');
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'text/vcard; charset=utf-8']);
    const card = await res.text();
    expect(card).toMatch(/^BEGIN:VCARD\r\nVERSION:3\.0\r\nFN:/);
    expect(card).toContain('END:VCARD');
    expect(await (await get('/baglantilar')).text()).toContain('href="/contact.vcf"');
    await api({ action: 'options', share: true, vcard: false });
  });

  it('toplu içe aktarma önce ne ekleneceğini gösterir; sitede bulunan adres atlanır', async () => {
    const preview = await api({ action: 'import-preview', text: 'Podcast | https://podcast.example/ada\nhttps://magaza.example/urunler' });
    expect(preview.data.items).toEqual([{ label: 'Podcast', url: 'https://podcast.example/ada', known: false }, { label: 'magaza.example', url: 'https://magaza.example/urunler', known: true }]);
    const done = await api({ action: 'import', items: preview.data.items });
    expect(done.data.added).toBe(1);
    // Yeni satır İletişim bloğunun önüne girer.
    const kinds = done.data.links.map((l) => l.label || l.kind);
    expect(kinds.indexOf('Podcast')).toBeLessThan(kinds.indexOf('contact'));
  });

  it('panel önizlemesi yalnızca yöneticiye açılır ve çerçevelenebilir', async () => {
    expect((await get('/admin/links-preview')).status).toBe(302);
    const res = await fetch(`${url}/admin/links-preview?lang=tr`, { redirect: 'manual', headers: { cookie, 'user-agent': 'Mozilla/5.0 (e2e)' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    expect(await res.text()).toContain('magaza.example');
    // Sitenin kendi sayfası çerçevelenemez.
    expect((await get('/baglantilar')).headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });
});
