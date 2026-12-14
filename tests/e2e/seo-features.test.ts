// SEO'nun yeni parçaları (oturumla): site haritası bölümünün taşınması, llms.txt ve yapay zekâ (GEO), yönlendirme CSV'si,
// 404 önerisi, gerçek ziyaretçi hız ölçümü ve kayıtlardaki bağlantısız adlar.
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `ab_oturum=${inject('token')}`;
const origin = url.replace('127.0.0.1', 'localhost');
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
    expect((await admin('/yonetim/seo?bolum=harita')).headers.get('location')).toBe('/yonetim/seo?bolum=dizin#harita');
    const html = await (await admin('/yonetim/seo?bolum=dizin')).text();
    expect(html).toContain('id="harita"');
    expect(html).not.toContain('name="blockAi"');
    const yz = await (await admin('/yonetim/seo?bolum=yz')).text();
    expect(yz).toContain('name="llmsTxt"');
    expect(yz).toContain('name="allow_search"');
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
    await post('/yonetim/seo?bolum=yz', { intent: 'yz', ...on });
    expect((await fetch(`${url}/llms.txt`)).status).toBe(404);
    await post('/yonetim/seo?bolum=yz', { intent: 'yz', ...on, llmsTxt: 'on' });
    expect((await fetch(`${url}/llms.txt`)).status).toBe(200);
  });
});

describe('yapay zekâ (GEO)', () => {
  const on = { llmsTxt: 'on', llmsFull: 'on', markdown: 'on', allow_search: 'on', allow_user: 'on', allow_training: 'on' };

  it('eğitim kapatılınca robots.txt yalnızca eğitim botlarını engeller', async () => {
    const { allow_training: _, ...rest } = on;
    await post('/yonetim/seo?bolum=yz', { intent: 'yz', ...rest });
    const robots = await (await fetch(`${url}/robots.txt`)).text();
    expect(robots).toContain('User-agent: GPTBot');
    expect(robots).not.toContain('OAI-SearchBot');
    await post('/yonetim/seo?bolum=yz', { intent: 'yz', ...on });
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
    await post('/yonetim/seo?bolum=yz', { intent: 'yz', ...rest });
    expect((await fetch(`${url}/yazilar/gorunen.md`)).status).toBe(404);
    expect((await fetch(`${url}/llms-full.txt`)).status).toBe(404);
    await post('/yonetim/seo?bolum=yz', { intent: 'yz', ...on });
  });

  it('yapay zekâ botunu ve asistandan gelen ziyareti sayar', async () => {
    await fetch(`${url}/yazilar/gorunen`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; OAI-SearchBot/1.3)' } });
    await fetch(`${url}/api/olay`, { method: 'POST', headers: { 'content-type': 'text/plain', ...ua }, body: JSON.stringify({ t: 'v', p: '/yazilar/gorunen', r: 'chatgpt.com' }) });
    const rows = query<{ kind: string; name: string }>('select kind, name from ai_traffic where path = ?', '/yazilar/gorunen');
    expect(rows).toEqual(expect.arrayContaining([{ kind: 'bot', name: 'oai-searchbot' }, { kind: 'ref', name: 'chatgpt' }]));
    expect(await (await admin('/yonetim/seo?bolum=yz')).text()).toContain('OAI-SearchBot');
  });
});

describe('yönlendirme CSV', () => {
  it('içe aktarır, hatalı satırı atlar ve dışa aktarır', async () => {
    const csv = 'kaynak,hedef,tur\n/csv-eski,/yazilar/gorunen,301\n/csv-dongu,/csv-dongu,301\n/csv-gitti,,410\n';
    const html = await (await post('/yonetim/seo?bolum=yonlendirmeler', { intent: 'yonlendirme-ice-aktar', csv: new File([csv], 'y.csv', { type: 'text/csv' }) })).text();
    expect(html).toContain('2 yönlendirme eklendi; 1 satır atlandı');
    const r = await fetch(`${url}/csv-eski`, { redirect: 'manual' });
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe('/yazilar/gorunen');
    const out = await (await admin('/api/yonetim/yonlendirmeler.csv')).text();
    expect(out).toContain('/csv-gitti,,410');
  });
});

describe('404 önerisi', () => {
  it('bulunamayan adrese en yakın sayfayı önerir ve tek tıkla yönlendirir', async () => {
    await fetch(`${url}/yazilar/gorunn`, { headers: { 'user-agent': 'Mozilla/5.0 (e2e)' } });
    const html = await (await admin('/yonetim/seo?bolum=404')).text();
    expect(html).toMatch(/Öneri:<\/span><code[^>]*>\/yazilar\/gorunen</);
    const res = await post('/yonetim/seo?bolum=404', { intent: 'yonlendirme-kaydet', from: '/yazilar/gorunn', to: '/yazilar/gorunen', code: '301', _geri: '404' });
    expect(res.headers.get('location')).toBe('/yonetim/seo?bolum=404&kaydedildi=1');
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
      const res = await admin('/api/yonetim/bahsedilenler', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale: 'tr', body }) });
      return ((await res.json()) as { items: { title: string; path: string }[] }).items;
    };
    expect(await ask('Dün Stalker üzerine düşündüm ve uzun bir yazı yazdım.')).toEqual([{ title: 'Stalker', path: '/izlediklerim/stalker-1979' }]);
    // Bağlantısı verilmişse ya da ad başka bir kelimenin parçasıysa önerilmez.
    expect(await ask('Dün [Stalker](/izlediklerim/stalker-1979) üzerine düşündüm ve yazdım.')).toEqual([]);
    expect(await ask('Stalkerlık üzerine uzun uzun düşündüm ve sonunda yazdım.')).toEqual([]);
  });
});
