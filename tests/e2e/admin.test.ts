// Yönetim akışları (oturumla): SEO sayfasının bölümleri, toplu düzenleme ve değişiklik kaydı, yönlendirme formu
// hataları, arka planda çalışan site taraması (hreflang dahil) ve bağlantı çevirme.
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `ab_oturum=${inject('token')}`;
// Derlenmiş Node sunucusu isteğin adresini localhost olarak kurar; Astro'nun kaynak denetimi (checkOrigin) buna bakar.
const origin = url.replace('127.0.0.1', 'localhost');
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
    const s = (await (await admin('/api/yonetim/seo-is')).json()) as { running: unknown[] };
    if (!s.running.length) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('İş bitmedi');
};

describe('oturum', () => {
  it('oturumsuz yönetim sayfası girişe, API 401 döner', async () => {
    const page = await fetch(`${url}/yonetim/seo`, { redirect: 'manual' });
    expect([302, 303]).toContain(page.status);
    expect((await fetch(`${url}/api/yonetim/seo-is`)).status).toBe(401);
  });
});

describe('SEO sayfası', () => {
  it.each(['genel', 'toplu', 'konsol', 'basliklar', 'dizin', 'harita', 'sema', 'dogrulama', 'yonlendirmeler', '404'])('%s bölümü açılır', async (b) => {
    const res = await admin(`/yonetim/seo?bolum=${b}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('aria-current="page"');
  });

  it('toplu düzenleme kaydeder ve yayındaki yazının başlık değişikliğini kaydeder', async () => {
    // Testler sırayla çalışır: site testlerinin baktığı 'gorunen' yazısına dokunulmaz.
    const [{ id }] = query<{ id: number }>("select post_id as id from post_translations where slug = 'baglantili'");
    const res = await post('/yonetim/seo?bolum=toplu', { intent: 'toplu', _tur: 'yazilar', _dil: 'tr', row: `${id}:tr`, [`t:${id}:tr`]: 'Toplu başlık', [`d:${id}:tr`]: '', [`k:${id}:tr`]: 'bağlantılı' });
    expect(res.status).toBe(303);
    expect(query<{ seo_title: string }>('select seo_title from post_translations where post_id = ?', id)[0]!.seo_title).toBe('Toplu başlık');
    expect(query<{ field: string; after: string }>('select field, after from seo_changes where post_id = ?', id)).toEqual([{ field: 'seoTitle', after: 'Toplu başlık' }]);
    // Sitede arama başlığı olarak görünür.
    expect(await (await fetch(`${url}/yazilar/baglantili`)).text()).toMatch(/<title>Toplu başlık — /);
  });

  it('yönlendirme formu hatada girilen değerleri korur', async () => {
    const html = await (await post('/yonetim/seo?bolum=yonlendirmeler', { intent: 'yonlendirme-kaydet', from: '/*', to: '/korunsun', code: '302' })).text();
    expect(html).toContain('Bütün site yönlendirilemez.');
    expect(html).toContain('value="/korunsun"');
  });
});

describe('site taraması', () => {
  it('arka planda çalışır; yönlendirilen bağlantıyı bulur, hreflang ve JSON-LD temizdir', async () => {
    expect((await post('/yonetim/seo?bolum=genel', { intent: 'tara' })).status).toBe(303);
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

  it('bağlantıları çevir yazıdaki adresi yeni adrese çevirir', async () => {
    expect((await post('/yonetim/seo?bolum=genel', { intent: 'tara-duzelt', from: '/eski', to: '/yazilar/gorunen' })).status).toBe(303);
    expect(query<{ body: string }>("select body from post_translations where slug = 'baglantili'")[0]!.body).toBe('Bkz. [eski adres](/yazilar/gorunen).');
  });
});
