// Sitenin varsayılan dilini değiştirmenin veri tarafı.
//
// Varsayılan dilin metni tabloların kendi sütunlarında, diğer dillerinki `i18n` alanında durur; varsayılan dilin
// adresleri de ön eksizdir. Dil değişince ikisi yer değiştirir: eski dilin metinleri `i18n`'e, yeni dilinkiler sütunlara
// geçer; saklanan adreslere ön ek eklenir ya da kaldırılır. Hiçbir metin silinmez, işlem geri alınabilir.
// Yazılar ve sabit sayfalar dil başına ayrı satır olduğundan değişmez.
//
// Yalnızca ham bağlantıyı kullanır: veritabanı açılırken (bkz. db/index) uygulama modülleri yüklenmeden çalışabilmelidir.
import type { Database } from 'better-sqlite3';
import { isSystemSegment } from '../lib/site-paths';

/** Göçlerle gelen başlangıç verisinin (kategoriler) ve 1.0'a kadarki kurulumların dili. */
const SEED_LOCALE = 'tr';
/** Yeni kurulumun dili. Kurulumda ve sonra panelden (Diller) değiştirilir. */
export const INITIAL_LOCALE = 'en';
/** Kurulum sihirbazının durumu. Yalnızca yeni kurulumda yazılır: kaydı olmayan (var olan) kurulum sihirbazı görmez. */
export const SETUP_KEY = 'setup';

/** Dile göre saklanan ayarlar: varsayılan dilde `footer`, diğerlerinde `footer.de` (bkz. i18n → settingKey). */
export const LOCAL_SETTINGS = [
  'tagline', 'job', 'homeTitle', 'meta', 'footer', 'announce', 'privateNote', 'contactIntro', 'maintenanceHead', 'maintenance', 'maintenanceCta', 'privacyDraft', 'welcomeSubject', 'welcomeText', 'homeTopics',
] as const;

type Row = Record<string, unknown>;
type I18n = Record<string, Record<string, string>>;
/** Alan adı (i18n'de) → sütun adı. `required`: boş kalamayan alanlar; yeni dilde yoksa İngilizce, o da yoksa eski dilin metni kalır. */
interface Shape { fields: Record<string, string>; required: string[] }

const TABLES: Record<string, Shape> = {
  categories: { fields: { title: 'title', slug: 'slug', intro: 'intro', creatorLabel: 'creator_label' }, required: ['title', 'slug'] },
  post_categories: { fields: { title: 'title', slug: 'slug', intro: 'intro' }, required: ['title', 'slug'] },
  media_items: { fields: { title: 'title', overview: 'overview', note: 'note' }, required: ['title'] },
  // Adres de çevrilebilir (dile özel adres): ad gibi boş kalamaz. Hazır blokların adı ve adresi zaten boştur.
  links: { fields: { label: 'label', note: 'note', url: 'url' }, required: ['label', 'url'] },
  lists: { fields: { title: 'title', intro: 'intro', prompt: 'prompt' }, required: ['title'] },
  list_items: { fields: { note: 'note', heading: 'heading' }, required: [] },
  downloads: { fields: { title: 'title', description: 'description' }, required: ['title'] },
  download_collections: { fields: { title: 'title', description: 'description' }, required: ['title'] },
};

const parse = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string') return (v as T) ?? fallback;
  try {
    return (JSON.parse(v) as T) ?? fallback;
  } catch {
    return fallback;
  }
};
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Bir satırın sütunlarıyla çeviri alanını iki dil arasında değiştirir. */
function swapRow(row: Row, i18n: I18n, { fields, required }: Shape, from: string, to: string) {
  const incoming = i18n[to] ?? {};
  // Sitede çevirisi olmayan alan İngilizceye düşer (bkz. locale → fallbacks): zorunlu alan da oradan dolar, adres değişmez.
  const english = i18n.en ?? {};
  const outgoing: Record<string, string> = {};
  const next: Row = {};
  for (const [field, column] of Object.entries(fields)) {
    if (filled(row[column])) outgoing[field] = row[column];
    next[column] = filled(incoming[field]) ? incoming[field] : !required.includes(field) ? null : filled(english[field]) ? english[field] : row[column];
  }
  const rest = { ...i18n };
  delete rest[to];
  if (Object.keys(outgoing).length) rest[from] = outgoing;
  return { next, i18n: rest };
}

/** Kaydın ek bilgi satırları: { label: 'Platform', labels: { en: 'Platform' }, value } */
function swapExtras(extras: { label: string; labels?: Record<string, string>; value: string }[] | null, from: string, to: string) {
  return extras?.map(({ label, labels = {}, value }) => {
    const { [to]: incoming, ...rest } = labels;
    const next = filled(incoming) ? incoming : label;
    const all = filled(label) ? { ...rest, [from]: label } : rest;
    return { label: next, ...(Object.keys(all).length ? { labels: all } : {}), value };
  }) ?? null;
}

/** Saklanan site içi adresin dil değiştikten sonraki karşılığı: /yazilar/x → /tr/yazilar/x · /en/posts/x → /posts/x.
 *  Dilin sözcükleri değişmediğinden yalnızca ön ek eklenir ya da kaldırılır. */
export function movePath(path: string, from: string, to: string, codes: Iterable<string>) {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  const head = path.slice(1).split(/[/?#]/)[0]!;
  if (head === to) {
    const rest = path.slice(to.length + 1);
    return rest.startsWith('/') ? rest : `/${rest}`;
  }
  if ([...codes].includes(head) || isSystemSegment(head)) return path;
  // Kökteki dosyalar dilden bağımsızdır (robots.txt, llms.txt); RSS akışları dilindir.
  if (head.includes('.') && (!head.endsWith('.xml') || head === 'sitemap.xml')) return path;
  return head ? `/${from}${path}` : `/${from}${path.slice(1)}`;
}

const getSetting = (db: Database, key: string) => (db.prepare('select value from settings where key = ?').get(key) as { value: string } | undefined)?.value;
const putSetting = (db: Database, key: string, value: string) =>
  db.prepare('insert into settings (key, value) values (?, ?) on conflict (key) do update set value = excluded.value').run(key, value);

/** Varsayılan dil ve bir zamanlar varsayılan olmuş diller (yeniden eskiye). */
export function readSiteLocales(db: Database) {
  return { current: getSetting(db, 'siteLocale') || SEED_LOCALE, former: (getSetting(db, 'formerLocales') ?? '').split(',').filter(Boolean) };
}

function swapTables(db: Database, from: string, to: string) {
  for (const [table, shape] of Object.entries(TABLES)) {
    const columns = Object.values(shape.fields);
    const key = table === 'list_items' ? 'rowid' : 'id';
    const rows = db.prepare(`select ${key} as _key, i18n, ${columns.join(', ')} from ${table}`).all() as Row[];
    // Adresler tabloda benzersizdir: satırlar tek tek değişirken çakışmasın diye önce geçici değer yazılır.
    if (table === 'categories' || table === 'post_categories') db.prepare(`update ${table} set slug = '~' || id`).run();
    const save = db.prepare(`update ${table} set ${columns.map((c) => `${c} = @${c}`).join(', ')}, i18n = @i18n where ${key} = @_key`);
    for (const row of rows) {
      const r = swapRow(row, parse<I18n>(row.i18n, {}), shape, from, to);
      save.run({ ...r.next, i18n: JSON.stringify(r.i18n), _key: row._key });
    }
  }
  const media = db.prepare("select id, extras from media_items where extras is not null and extras <> '[]'").all() as { id: number; extras: string }[];
  for (const m of media) db.prepare('update media_items set extras = ? where id = ?').run(JSON.stringify(swapExtras(parse(m.extras, null), from, to)), m.id);

  // Çöpteki kayıtlar satır hâlinde saklanır; geri alınınca doğru dilde dönmeleri için onlar da değişir.
  for (const t of db.prepare('select id, data from media_trash').all() as { id: number; data: string }[]) {
    const saved = parse<{ row?: Row; lists?: Row[] }>(t.data, {});
    if (!saved.row) continue;
    const item = swapRow(saved.row, (saved.row.i18n as I18n) ?? {}, TABLES.media_items!, from, to);
    const row = { ...saved.row, ...item.next, i18n: item.i18n, extras: swapExtras((saved.row.extras as never) ?? null, from, to) };
    const lists = (saved.lists ?? []).map((l) => {
      const s = swapRow(l, (l.i18n as I18n) ?? {}, TABLES.list_items!, from, to);
      return { ...l, ...s.next, i18n: s.i18n };
    });
    db.prepare('update media_trash set title = ?, data = ? where id = ?').run(String(item.next.title ?? ''), JSON.stringify({ ...saved, row, lists }), t.id);
  }
  // Çöpteki listeler de satır hâlinde saklanır (bkz. lib/server/lists → deleteList). Eski kurulumlarda tablo yoksa atlanır.
  const hasListTrash = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'list_trash'").get();
  for (const t of hasListTrash ? (db.prepare('select id, data from list_trash').all() as { id: number; data: string }[]) : []) {
    const saved = parse<{ row?: Row; items?: Row[] }>(t.data, {});
    if (!saved.row) continue;
    const list = swapRow(saved.row, (saved.row.i18n as I18n) ?? {}, TABLES.lists!, from, to);
    const row = { ...saved.row, ...list.next, i18n: list.i18n };
    const items = (saved.items ?? []).map((l) => {
      const s = swapRow(l, (l.i18n as I18n) ?? {}, TABLES.list_items!, from, to);
      return { ...l, ...s.next, i18n: s.i18n };
    });
    db.prepare('update list_trash set title = ?, data = ? where id = ?').run(String(list.next.title ?? ''), JSON.stringify({ ...saved, row, items }), t.id);
  }
}

function swapSettings(db: Database, from: string, to: string) {
  const drop = db.prepare('delete from settings where key = ?');
  for (const key of LOCAL_SETTINGS) {
    const old = getSetting(db, key);
    const incoming = getSetting(db, `${key}.${to}`);
    if (filled(old)) putSetting(db, `${key}.${from}`, old);
    if (filled(incoming)) putSetting(db, key, incoming);
    else drop.run(key);
    drop.run(`${key}.${to}`);
  }
}

function movePaths(db: Database, from: string, to: string, codes: string[]) {
  const move = (p: string) => movePath(p, from, to, codes);
  // Günlük sayaçlar: yeni adresin o güne ait satırı varsa sayılar toplanır.
  for (const [table, keys] of [['page_views', ['path', 'day']], ['ai_traffic', ['kind', 'name', 'path', 'day']]] as const) {
    const rows = (db.prepare(`select * from ${table}`).all() as (Row & { path: string })[]).filter((r) => move(r.path) !== r.path);
    const where = keys.map((k) => `${k} = @${k}`).join(' and ');
    for (const r of rows) db.prepare(`delete from ${table} where ${where}`).run(r);
    const cols = [...keys, 'n'];
    const add = db.prepare(`insert into ${table} (${cols.join(', ')}) values (${cols.map((c) => `@${c}`).join(', ')}) on conflict (${keys.join(', ')}) do update set n = n + excluded.n`);
    for (const r of rows) add.run({ ...r, path: move(r.path) });
  }
  for (const r of db.prepare('select id, path from seo_changes').all() as { id: number; path: string }[]) if (move(r.path) !== r.path) db.prepare('update seo_changes set path = ? where id = ?').run(move(r.path), r.id);
  // Yönlendirmelerin kaynağı dışarıdaki bağlantılardır, olduğu gibi kalır; hedefi sayfanın yeni adresidir.
  for (const r of db.prepare('select from_path as f, to_path as t from redirects').all() as { f: string; t: string }[]) {
    const target = move(r.t);
    if (target === r.f) db.prepare('delete from redirects where from_path = ?').run(r.f);
    else if (target !== r.t) db.prepare('update redirects set to_path = ? where from_path = ?').run(target, r.f);
  }
  // Google'ın dizin denetimi eski adreslere aittir; yeni adresler sıradaki denetimde sorulur.
  db.prepare('delete from index_status').run();
  const announce = getSetting(db, 'announceUrl');
  if (filled(announce)) putSetting(db, 'announceUrl', move(announce));
  const menu = parse<{ label: string; url: string }[]>(getSetting(db, 'menuLinks'), []);
  if (Array.isArray(menu) && menu.length) putSetting(db, 'menuLinks', JSON.stringify(menu.map((m) => ({ ...m, url: move(String(m.url ?? '')) }))));
}

/** Varsayılan dili değiştirir. Yeni dilin kaydı `languages` tablosunda olmalıdır; kapalıysa açılır. */
export function changeSiteLocale(db: Database, to: string) {
  const { current: from, former } = readSiteLocales(db);
  if (from === to) return;
  db.transaction(() => {
    const codes = (db.prepare('select code from languages order by position, code').all() as { code: string }[]).map((l) => l.code);
    if (!codes.includes(to)) throw new Error(`Dil kayıtlı değil: ${to}`);
    swapTables(db, from, to);
    swapSettings(db, from, to);
    movePaths(db, from, to, codes);
    // Varsayılan dil ilk sıradadır ve hep açıktır; eskisi hemen ardından gelir.
    [to, from, ...codes.filter((c) => c !== to && c !== from)].forEach((code, i) => db.prepare('update languages set position = ? where code = ?').run(i, code));
    db.prepare('update languages set enabled = 1 where code = ?').run(to);
    putSetting(db, 'siteLocale', to);
    putSetting(db, 'formerLocales', [from, ...former.filter((c) => c !== from && c !== to)].join(','));
  })();
}

/** Veritabanı açılınca: dili hiç kaydedilmemiş site yeni kurulumdur (var olan kurulumların dilini 0029 göçü yazar).
 *  Başlangıç verisi İngilizceye çevrilir ve site yalnızca İngilizce açılır. */
export function ensureSiteLocale(db: Database) {
  if (getSetting(db, 'siteLocale')) return;
  db.transaction(() => {
    changeSiteLocale(db, INITIAL_LOCALE);
    putSetting(db, 'formerLocales', '');
    db.prepare('update languages set enabled = 0 where code <> ?').run(INITIAL_LOCALE);
    // Yeni kurulumda panel, sihirbaz bitene kadar kurulum sayfasını açar (bkz. lib/server/setup).
    putSetting(db, SETUP_KEY, JSON.stringify({ done: 0 }));
  })();
}
