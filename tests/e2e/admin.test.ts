// Yönetim akışları (oturumla): SEO sayfasının bölümleri, toplu düzenleme ve değişiklik kaydı, yönlendirme formu
// hataları, arka planda çalışan site taraması (hreflang dahil) ve bağlantı çevirme.
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
// Köken denetimi sitenin adresine (SITE_URL) göre yapılır (bkz. src/lib/server/origin.ts).
const origin = url;
const db = () => new Database(inject('dbPath'), { readonly: true });
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin, 'user-agent': 'Mozilla/5.0 (e2e)', ...init.headers } });
const post = (p: string, fields: Record<string, string>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return admin(p, { method: 'POST', body });
};
const query = <T>(sql: string, ...args: unknown[]) => {
  const d = db();
  try {
    return d.prepare(sql).all(...args) as T[];
  } finally {
    d.close();
  }
};
const waitJobs = async () => {
  for (let i = 0; i < 100; i++) {
    const s = (await (await admin('/api/admin/seo-job')).json()) as { running: unknown[] };
    if (!s.running.length) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('İş bitmedi');
};

describe('oturum', () => {
  it('oturumsuz yönetim sayfası girişe, API 401 döner', async () => {
    const page = await fetch(`${url}/admin/seo`, { redirect: 'manual' });
    expect([302, 303]).toContain(page.status);
    expect((await fetch(`${url}/api/admin/seo-job`)).status).toBe(401);
  });
});

describe('SEO sayfası', () => {
  it.each(['overview', 'bulk', 'search-console', 'titles', 'indexing', 'schema', 'verification', 'redirects', '404'])('%s bölümü açılır', async (b) => {
    const res = await admin(`/admin/seo?section=${b}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('aria-current="page"');
  });

  it('toplu düzenleme kaydeder ve yayındaki yazının başlık değişikliğini kaydeder', async () => {
    // Testler sırayla çalışır: site testlerinin baktığı 'gorunen' yazısına dokunulmaz.
    const [{ id }] = query<{ id: number }>("select post_id as id from post_translations where slug = 'baglantili'");
    const res = await post('/admin/seo?section=bulk', { intent: 'toplu', _tur: 'posts', _dil: 'tr', row: `${id}:tr`, [`t:${id}:tr`]: 'Toplu başlık', [`d:${id}:tr`]: '', [`k:${id}:tr`]: 'bağlantılı' });
    expect(res.status).toBe(303);
    expect(query<{ seo_title: string }>('select seo_title from post_translations where post_id = ?', id)[0]!.seo_title).toBe('Toplu başlık');
    expect(query<{ field: string; after: string }>('select field, after from seo_changes where post_id = ?', id)).toEqual([{ field: 'seoTitle', after: 'Toplu başlık' }]);
    // Sitede arama başlığı olarak görünür.
    expect(await (await fetch(`${url}/yazilar/baglantili`)).text()).toMatch(/<title>Toplu başlık — /);
  });

  it('yönlendirme formu hatada girilen değerleri korur', async () => {
    const html = await (await post('/admin/seo?section=redirects', { intent: 'yonlendirme-kaydet', from: '/*', to: '/korunsun', code: '302' })).text();
    expect(html).toContain('Bütün site yönlendirilemez.');
    expect(html).toContain('value="/korunsun"');
  });
});

describe('site taraması', () => {
  it('arka planda çalışır; yönlendirilen bağlantıyı bulur, hreflang ve JSON-LD temizdir', async () => {
    expect((await post('/admin/seo?section=overview', { intent: 'tara' })).status).toBe(303);
    await waitJobs();
    const [{ value }] = query<{ value: string }>("select value from settings where key = 'seoScan'");
    const scan = JSON.parse(value) as { issues: { kind: string; label: string; detail: string; fix?: { from: string; to: string } }[]; schemaPages: number; hreflang: number };
    expect(scan.schemaPages).toBeGreaterThan(3);
    // Test veritabanında iki dil açık: dil karşılıkları gerçekten denetlenmiş olmalı.
    expect(scan.hreflang).toBeGreaterThan(0);
    const kinds = (k: string) => scan.issues.filter((i) => i.kind === k);
    expect(kinds('hreflang')).toEqual([]);
    expect(kinds('schema').filter((i) => i.detail.includes('okunamıyor') || i.detail.includes('yok.'))).toEqual([]);
    const redirected = kinds('redirected').find((i) => i.label === '/eski');
    expect(redirected?.fix).toEqual({ from: '/eski', to: '/yazilar/gorunen' });
  });

  it('sorun yok sayılır, CSV dosyasında işaretlenir ve geri alınır; tür süzgeci yalnızca o türü gösterir', async () => {
    const read = () => JSON.parse(query<{ value: string }>("select value from settings where key = 'seoScan'")[0]!.value) as { issues: { kind: string; label: string }[] };
    const issue = read().issues.find((i) => i.kind === 'redirected' && i.label === '/eski')!;
    const key = `${issue.kind}:${issue.label}`;
    const filtered = await (await admin('/admin/seo?section=overview&kind=redirected')).text();
    expect([...filtered.matchAll(/data-issue="([\w-]+)"/g)].every((m) => m[1] === 'redirected')).toBe(true);
    expect(filtered).toContain('value="tara-yoksay"');
    const res = await post('/admin/seo?section=overview', { intent: 'tara-yoksay', key, kind: 'redirected' });
    expect(res.headers.get('location')).toBe('/admin/seo?section=overview&kind=redirected#tarama');
    const html = await (await admin('/admin/seo?section=overview')).text();
    expect(html).toContain('id="yoksayilan"');
    expect(html).toContain('value="tara-geri"');
    const csv = await admin('/api/admin/seo-scan.csv');
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const lines = (await csv.text()).trim().split('\n');
    expect(lines[0]).toContain('kind,problem,severity');
    expect(lines.find((l) => l.startsWith('redirected,') && l.includes(',/eski,'))).toMatch(/,yes$/);
    // Kayıtlı sonuç değişmez: yok sayma ayrı tutulur ve geri alınınca sorun listeye döner.
    expect(read().issues.some((i) => i.label === '/eski')).toBe(true);
    await post('/admin/seo?section=overview', { intent: 'tara-geri', key, kind: '' });
    expect(await (await admin('/admin/seo?section=overview')).text()).not.toContain('id="yoksayilan"');
  });

  it('bağlantıları çevir yazıdaki adresi yeni adrese çevirir', async () => {
    expect((await post('/admin/seo?section=overview', { intent: 'tara-duzelt', from: '/eski', to: '/yazilar/gorunen' })).status).toBe(303);
    expect(query<{ body: string }>("select body from post_translations where slug = 'baglantili'")[0]!.body).toBe('Bkz. [eski adres](/yazilar/gorunen).');
  });
});

describe('Panel adresleri', () => {
  it('paneldeki bütün iç bağlantılar açılır; eski Türkçe adres ve sorgu sözcüğü kalmamıştır', async () => {
    const seen = new Set<string>();
    const queue = ['/admin'];
    const broken: string[] = [];
    const stale = new Set<string>();
    const OLD_PATH = /^\/admin\/(yazilar|medya|gorseller|kategoriler|listeler|sayfalar|gelen|yorumlar|mesajlar|aboneler|bulten|baglantilar|istatistikler|moduller|diller|sistem|guvenlik|giris|cikis)(\/|\?|$)/;
    const OLD_QUERY = /[?&](bolum|durum|kategori|gun|adim|kurulum|dogrula|kaydedildi|silindi|tarih|kayit|sec|ara|dil|sira|sirala|etiket|gorunum|ay|kime|tur|eksik|duzenle)=/;
    while (queue.length && seen.size < 300) {
      const p = queue.shift()!;
      if (seen.has(p)) continue;
      seen.add(p);
      const res = await admin(p);
      if (res.status >= 300 && res.status < 400) {
        const to = res.headers.get('location') ?? '';
        if (to.startsWith('/admin')) queue.push(to);
        else broken.push(`${p} → ${to}`);
        continue;
      }
      if (res.status !== 200) {
        broken.push(`${p}: ${res.status}`);
        continue;
      }
      if (!res.headers.get('content-type')?.includes('text/html')) continue;
      const html = await res.text();
      for (const m of html.matchAll(/(?:href|action)="(\/admin[^"#]*)/g)) {
        const href = m[1]!.replaceAll('&amp;', '&');
        if (OLD_PATH.test(href) || OLD_QUERY.test(href)) stale.add(`${p}: ${href}`);
        // Çıkış bir formdur; önizleme adresi gövdesini sorgudan okur.
        if (!/^\/admin\/(logout|maintenance-preview)/.test(href)) queue.push(href);
      }
    }
    expect(broken).toEqual([]);
    expect([...stale]).toEqual([]);
    // Menüdeki her sayfa ve alt sayfaları gezilmiş olmalı.
    expect(seen.size).toBeGreaterThan(40);
    for (const p of ['/admin/posts', '/admin/entries', '/admin/media', '/admin/security', '/admin/system', '/admin/modules/maintenance', '/admin/pages/about']) expect(seen.has(p), p).toBe(true);
  }, 120_000);
});

describe('Sistem sekmeleri', () => {
  it.each([['status', 'isler'], ['integrations', 'e-email'], ['backup', 'saklama'], ['connections', 'anahtarlar'], ['server', 'ortam'], ['olmayan', 'isler']])('%s yalnızca kendi bloklarını gösterir', async (section, own) => {
    const html = await (await admin(`/admin/system?section=${section}`)).text();
    const ids = ['isler', 'e-email', 'saklama', 'anahtarlar', 'ortam'].filter((id) => html.includes(`id="${id}"`));
    expect(ids).toEqual([own]);
  });

  it('Durum ilgi bekleyen konuyu düzeltileceği yere bağlar', async () => {
    const html = await (await admin('/admin/system')).text();
    expect(html).toContain('href="/admin/system?section=integrations#e-email"');
  });
});

describe('ekleme kutusu', () => {
  it('her panel sayfasında açılır; bağlantı bağlantısıyla birlikte taslak olur', async () => {
    const html = await (await admin('/admin')).text();
    expect(html.match(/data-ekle/g)?.length).toBe(2);
    const found = (await (await admin(`/api/admin/add?q=${encodeURIComponent('Okunacak https://ornek.com/makale')}`)).json()) as { title: string; link: string; groups: unknown[] };
    expect(found).toEqual({ title: 'Okunacak', link: 'https://ornek.com/makale', groups: [] });
    const res = await admin('/api/admin/posts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'idea', title: found.title, body: `[${found.title}](${found.link})` }) });
    const { id } = (await res.json()) as { id: number };
    expect(query('select title, body from post_translations where post_id = ?', id)).toEqual([{ title: 'Okunacak', body: '[Okunacak](https://ornek.com/makale)' }]);
    expect((await fetch(`${url}/api/admin/add?q=x`)).status).toBe(401);
  });
});

describe('listelerde tepki', () => {
  it('seçilen kayıtlar yeni listeye sırayla gelir; yayındaki listede düğme çıkar ve sayılır', async () => {
    const [{ id: old, category_id: cat }] = query<{ id: number; category_id: number }>('select id, category_id from media_items order by id limit 1');
    const added = (await (await post('/api/admin/entry', { categoryId: String(cat), title: 'Tepki kaydı', source: 'manual' })).json()) as { id: number };
    const ids = [added.id, old];
    const draft = (await (await admin(`/admin/lists/new?items=${ids.join(',')},999999`)).text()).replaceAll('&quot;', '"');
    expect([...draft.matchAll(/"id":\[0,(\d+)\],"note"/g)].map((m) => Number(m[1]))).toEqual(ids);
    const res = await admin('/api/admin/list', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Tepki listesi', items: ids, published: true }) });
    const { id, slug } = (await res.json()) as { id: number; slug: string };
    const like = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${url}/api/like`, { method: 'POST', headers: { 'content-type': 'application/json', origin, 'user-agent': 'Mozilla/5.0 (e2e)', ...headers }, body: JSON.stringify(body) });
    const first = (await (await like({ list: id, media: ids[0], on: true })).json()) as { n: number; token: string };
    expect(first.n).toBe(1);
    const html = await (await fetch(`${url}/listeler/${slug}`)).text();
    expect(html).toContain(`data-like="${id}:${ids[0]}"`);
    expect(html).toMatch(/data-like-n="1"/);
    // Site sahibinin ve botların dokunuşu sayılmaz; form gövdesi kabul edilmez.
    expect(await (await like({ list: id, media: ids[0], on: true }, { cookie })).json()).toEqual({ n: 1, token: null });
    expect((await like({ list: id, media: ids[0], on: true }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect(((await (await like({ list: id, media: ids[0], on: false, token: first.token })).json()) as { n: number }).n).toBe(0);
    expect((await like({ list: id, media: 999999, on: true })).status).toBe(404);
    await admin(`/api/admin/list?id=${id}`, { method: 'DELETE' });
    await admin(`/api/admin/entry?id=${added.id}`, { method: 'DELETE' });
  });
});
