// SEO'nun yeni parçaları (oturumla): site haritası bölümünün taşınması, llms.txt ve yapay zekâ (GEO), yönlendirme CSV'si,
// 404 önerisi, gerçek ziyaretçi hız ölçümü ve kayıtlardaki bağlantısız adlar.
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const origin = url;
const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin, ...ua, ...init.headers } });
const post = (p: string, fields: Record<string, string | Blob>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return admin(p, { method: 'POST', body });
};
const query = <T>(sql: string, ...args: unknown[]) => {
  const d = new Database(inject('dbPath'), { readonly: true });
  try {
    return d.prepare(sql).all(...args) as T[];
  } finally {
    d.close();
  }
};

describe('SEO bölümleri', () => {
  it('eski site haritası adresi Dizin bölümüne gider; harita ayarı oradan kaydedilir', async () => {
    expect((await admin('/admin/seo?section=harita')).headers.get('location')).toBe('/admin/seo?section=indexing#harita');
    const html = await (await admin('/admin/seo?section=indexing')).text();
    expect(html).toContain('id="harita"');
    expect(html).not.toContain('name="blockAi"');
    const yz = await (await admin('/admin/seo?section=ai')).text();
    expect(yz).toContain('name="llmsTxt"');
    expect(yz).toContain('name="allow_search"');
  });
});

describe('paylaşım ve doğrulama etiketleri', () => {
  it('fediverse hesabı yalnızca yazı sayfasına yazılır; elle eklenen etiket her sayfada, sitenin kendi etiketi hiç yazılmaz', async () => {
    expect((await post('/admin/seo?section=schema', { intent: 'sema', entity: 'Person', articleType: 'BlogPosting', fediverse: 'ada@Mastodon.Social' })).status).toBe(303);
    expect((await post('/admin/seo?section=verification', { intent: 'dogrulama', indexNow: 'on', verify_custom: '<meta name="naver-site-verification" content="e2e-kod" />\n<meta name="robots" content="noindex">' })).status).toBe(303);
    const home = await (await fetch(url, { headers: ua })).text();
    const article = await (await fetch(`${url}/yazilar/gorunen`, { headers: ua })).text();
    expect(article).toContain('<meta name="fediverse:creator" content="@ada@mastodon.social"');
    expect(home).not.toContain('fediverse:creator');
    for (const html of [home, article]) {
      expect(html).toContain('<meta name="naver-site-verification" content="e2e-kod"');
      expect(html.match(/<meta name="robots"/g)).toHaveLength(1);
      expect(html).not.toContain('content="noindex"');
    }
    await post('/admin/seo?section=schema', { intent: 'sema', entity: 'Person', articleType: 'BlogPosting' });
    await post('/admin/seo?section=verification', { intent: 'dogrulama', indexNow: 'on' });
    expect(await (await fetch(`${url}/yazilar/gorunen`, { headers: ua })).text()).not.toContain('fediverse:creator');
  });
});

describe('serbest sayfanın SEO alanları', () => {
  it('toplu düzenlemeden girilen başlık, açıklama ve noindex sayfaya yansır', async () => {
    const slug = 'e2e-seo-sayfa';
    expect((await post('/admin/pages/new', { slug, title_tr: 'Deneme sayfası', body_tr: 'Sayfanın metni.' })).status).toBeLessThan(400);
    const before = await (await fetch(`${url}/${slug}`, { headers: ua })).text();
    expect(before).toContain('<title>Deneme sayfası');
    const key = `free:${slug}`;
    const save = (extra: Record<string, string>) => post('/admin/seo?section=bulk&type=pages', { intent: 'toplu', _tur: 'pages', _dil: 'tr', row: key, [`t:${key}`]: 'Özel arama başlığı', [`d:${key}`]: 'Özel arama açıklaması.', ...extra });
    expect((await save({})).status).toBe(303);
    const after = await (await fetch(`${url}/${slug}`, { headers: ua })).text();
    expect(after).toContain('<title>Özel arama başlığı');
    expect(after).toContain('<meta name="description" content="Özel arama açıklaması."');
    expect(after).toContain('index, follow');
    expect(await (await fetch(`${url}/sitemap.xml`)).text()).toContain(`/${slug}</loc>`);
    await save({ [`n:${key}`]: 'on' });
    expect(await (await fetch(`${url}/${slug}`, { headers: ua })).text()).toContain('content="noindex, follow"');
    expect(await (await fetch(`${url}/sitemap.xml`)).text()).not.toContain(`/${slug}</loc>`);
  });
});

describe('robots.txt testi', () => {
  it('API adresi kapalı, yazı açık; karar veren satır gösterilir', async () => {
    const blocked = await (await admin('/admin/seo?section=indexing&test=/api/x&bot=Googlebot')).text();
    expect(blocked).toContain('data-robots-test="blocked"');
    expect(blocked).toContain('Disallow: /api/');
    const open = await (await admin(`/admin/seo?section=indexing&test=${encodeURIComponent(`${url}/yazilar/gorunen`)}&bot=Bingbot`)).text();
    expect(open).toContain('data-robots-test="allowed"');
    expect(await (await admin('/admin/seo?section=indexing')).text()).not.toContain('data-robots-test=');
  });
});

describe('adres denetçisi', () => {
  const rows = (html: string) => Object.fromEntries([...html.matchAll(/data-row="([\w-]+)" data-status="(\w+)"/g)].map((m) => [m[1]!, m[2]!]));
  it('dizine açık yazıda yanıt, canonical, H1 ve site haritası iyidir', async () => {
    const html = await (await admin(`/admin/seo?section=inspect&url=${encodeURIComponent('/yazilar/gorunen')}`)).text();
    expect(rows(html)).toMatchObject({ response: 'good', indexing: 'good', canonical: 'good', h1: 'good', sitemap: 'good' });
    expect(html).toContain(`${url}/yazilar/gorunen`);
  });
  it('noindex yazıyı, robots.txt ile kapalı adresi ve olmayan sayfayı ayırır', async () => {
    const hidden = rows(await (await admin('/admin/seo?section=inspect&url=/yazilar/gizli')).text());
    expect(hidden).toMatchObject({ response: 'good', indexing: 'ok' });
    expect(hidden.sitemap).not.toBe('good');
    expect(rows(await (await admin('/admin/seo?section=inspect&url=/api/x')).text())).toMatchObject({ indexing: 'bad' });
    expect(rows(await (await admin('/admin/seo?section=inspect&url=/boyle-bir-sayfa-yok')).text())).toMatchObject({ response: 'bad' });
  });
  it('başka sitenin adresini istemez; denetim 404 izleyiciye yazılmaz', async () => {
    const html = await (await admin(`/admin/seo?section=inspect&url=${encodeURIComponent('https://example.com/a')}`)).text();
    expect(html).not.toContain('data-row="response"');
    expect(html).toContain('role="alert"');
    expect(query("select path from not_found_log where path = '/boyle-bir-sayfa-yok'")).toEqual([]);
  });
});

describe('llms.txt', () => {
  it('dizine açık yazıları listeler, noindex yazıyı almaz; kapatılınca 404 olur', async () => {
    const res = await fetch(`${url}/llms.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/markdown');
    const text = await res.text();
    expect(text).toMatch(/^# /);
    expect(text).toContain(`${url}/yazilar/gorunen`);
    expect(text).not.toContain('/yazilar/gizli');
    // Yapay zekâ formu bütün alanlarıyla gönderilir; llmsTxt işaretsiz.
    const on = { allow_training: 'on', allow_search: 'on', allow_user: 'on', llmsFull: 'on', markdown: 'on' };
    await post('/admin/seo?section=ai', { intent: 'yz', ...on });
    expect((await fetch(`${url}/llms.txt`)).status).toBe(404);
    await post('/admin/seo?section=ai', { intent: 'yz', ...on, llmsTxt: 'on' });
    expect((await fetch(`${url}/llms.txt`)).status).toBe(200);
  });
});

describe('yapay zekâ (GEO)', () => {
  const on = { llmsTxt: 'on', llmsFull: 'on', markdown: 'on', allow_search: 'on', allow_user: 'on', allow_training: 'on' };

  it('eğitim kapatılınca robots.txt yalnızca eğitim botlarını engeller', async () => {
    const { allow_training: _, ...rest } = on;
    await post('/admin/seo?section=ai', { intent: 'yz', ...rest });
    const robots = await (await fetch(`${url}/robots.txt`)).text();
    expect(robots).toContain('User-agent: GPTBot');
    expect(robots).not.toContain('OAI-SearchBot');
    await post('/admin/seo?section=ai', { intent: 'yz', ...on });
    expect(await (await fetch(`${url}/robots.txt`)).text()).not.toContain('GPTBot');
  });

  it('yazının Markdown sürümü açılır, sayfa ona bağlantı verir; kapatılınca 404 olur', async () => {
    const md = await fetch(`${url}/yazilar/gorunen.md`);
    expect(md.status).toBe(200);
    expect(md.headers.get('content-type')).toContain('text/markdown');
    expect(md.headers.get('x-robots-tag')).toBe('noindex');
    expect(await md.text()).toMatch(/^---\ntitle: /);
    expect(await (await fetch(`${url}/yazilar/gorunen`)).text()).toContain('type="text/markdown"');
    expect((await fetch(`${url}/llms-full.txt`)).status).toBe(200);
    const { markdown: _, llmsFull: __, ...rest } = on;
    await post('/admin/seo?section=ai', { intent: 'yz', ...rest });
    expect((await fetch(`${url}/yazilar/gorunen.md`)).status).toBe(404);
    expect((await fetch(`${url}/llms-full.txt`)).status).toBe(404);
    await post('/admin/seo?section=ai', { intent: 'yz', ...on });
  });

  it('yapay zekâ botunu ve asistandan gelen ziyareti sayar', async () => {
    await fetch(`${url}/yazilar/gorunen`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; OAI-SearchBot/1.3)' } });
    await fetch(`${url}/api/olay`, { method: 'POST', headers: { 'content-type': 'text/plain', ...ua }, body: JSON.stringify({ t: 'v', p: '/yazilar/gorunen', r: 'chatgpt.com' }) });
    const rows = query<{ kind: string; name: string }>('select kind, name from ai_traffic where path = ?', '/yazilar/gorunen');
    expect(rows).toEqual(expect.arrayContaining([{ kind: 'bot', name: 'oai-searchbot' }, { kind: 'ref', name: 'chatgpt' }]));
    expect(await (await admin('/admin/seo?section=ai')).text()).toContain('OAI-SearchBot');
  });
});

describe('yönlendirme CSV', () => {
  it('içe aktarır, hatalı satırı atlar ve dışa aktarır', async () => {
    const csv = 'kaynak,hedef,tur\n/csv-eski,/yazilar/gorunen,301\n/csv-dongu,/csv-dongu,301\n/csv-gitti,,410\n';
    const html = await (await post('/admin/seo?section=redirects', { intent: 'yonlendirme-ice-aktar', csv: new File([csv], 'y.csv', { type: 'text/csv' }) })).text();
    expect(html).toContain('2 yönlendirme eklendi; 1 satır atlandı');
    const r = await fetch(`${url}/csv-eski`, { redirect: 'manual' });
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe('/yazilar/gorunen');
    const out = await (await admin('/api/admin/redirects.csv')).text();
    expect(out).toContain('/csv-gitti,,410');
  });
});

describe('404 önerisi', () => {
  it('bulunamayan adrese en yakın sayfayı önerir ve tek tıkla yönlendirir', async () => {
    await fetch(`${url}/yazilar/gorunn`, { headers: { 'user-agent': 'Mozilla/5.0 (e2e)' } });
    const html = await (await admin('/admin/seo?section=404')).text();
    expect(html).toMatch(/Öneri:<\/span><code[^>]*>\/yazilar\/gorunen</);
    const res = await post('/admin/seo?section=404', { intent: 'yonlendirme-kaydet', from: '/yazilar/gorunn', to: '/yazilar/gorunen', code: '301', _geri: '404' });
    expect(res.headers.get('location')).toBe('/admin/seo?section=404&saved=1');
    expect(query('select path from not_found_log where path = ?', '/yazilar/gorunn')).toEqual([]);
  });
});

describe('gerçek ziyaretçi hız ölçümü', () => {
  it('bildirimi aralık sayısı olarak yazar, adres saklamaz; botu saymaz', async () => {
    const beacon = (agent: string) => fetch(`${url}/api/olay`, { method: 'POST', headers: { origin, 'user-agent': agent, 'x-forwarded-for': '203.0.113.50' }, body: JSON.stringify({ t: 'w', d: 'm', lcp: 2140, inp: 96, cls: 0.03, p: '/yazilar/gorunen' }) });
    await beacon('Mozilla/5.0 (Linux; Android 14) Chrome/130');
    await beacon('Googlebot/2.1');
    const rows = query<{ metric: string; device: string; bucket: number; n: number }>('select metric, device, bucket, n from web_vitals order by metric');
    expect(rows).toEqual([
      { metric: 'cls', device: 'm', bucket: 3, n: 1 },
      { metric: 'inp', device: 'm', bucket: 10, n: 1 },
      { metric: 'lcp', device: 'm', bucket: 21, n: 1 },
    ]);
  });
});

describe('bağlantısız kayıt adları', () => {
  it('yazıda adı geçen ama bağlantısı olmayan kaydı bulur', async () => {
    const ask = async (body: string) => {
      const res = await admin('/api/admin/mentions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale: 'tr', body }) });
      return ((await res.json()) as { items: { title: string; path: string }[] }).items;
    };
    expect(await ask('Dün Stalker üzerine düşündüm ve uzun bir yazı yazdım.')).toEqual([{ title: 'Stalker', path: '/izlediklerim/stalker-1979' }]);
    // Bağlantısı verilmişse ya da ad başka bir kelimenin parçasıysa önerilmez.
    expect(await ask('Dün [Stalker](/izlediklerim/stalker-1979) üzerine düşündüm ve yazdım.')).toEqual([]);
    expect(await ask('Stalkerlık üzerine uzun uzun düşündüm ve sonunda yazdım.')).toEqual([]);
  });
});
