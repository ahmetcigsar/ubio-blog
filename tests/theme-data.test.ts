// Kod temalarının ana sayfasına verilen veriler (docs/code-themes.md): en çok okunanlar ve kategori kartları.
import './setup';
import { expect, it } from 'vitest';
import { db, schema } from '../src/db';
import { savePostCategory } from '../src/lib/server/post-categories';
import { homeData } from '../src/lib/server/theme-data';
import { recordView } from '../src/lib/server/traffic';

const { images, posts, postTranslations } = schema;
const image = (id: string) => void db.insert(images).values({ id, originalKey: `originals/${id}.png`, width: 800, height: 600, variants: [], alt: null }).run();
const post = (slug: string, minutesAgo: number, categoryId: number | null, coverImageId: string | null, status: 'published' | 'draft' = 'published') => {
  const { id } = db.insert(posts).values({ status, publishedAt: new Date(Date.now() - minutesAgo * 60_000), categoryId, coverImageId }).returning({ id: posts.id }).get();
  db.insert(postTranslations).values({ postId: id, locale: 'tr', title: slug, slug, body: 'Metin' }).run();
};

it('en çok okunanlar sırayla, kategoriler görseli ve sayısıyla gelir', () => {
  const travel = savePostCategory({ title: 'Seyahat', intro: 'Yol notları' }, null);
  savePostCategory({ title: 'Boş' }, null);
  image('eskiKapak001');
  image('yeniKapak001');
  image('taslakKapak1');
  post('eski', 30, travel, 'eskiKapak001');
  post('yeni', 20, travel, 'yeniKapak001');
  post('kapaksiz', 10, travel, null);
  post('taslak', 5, travel, 'taslakKapak1', 'draft');

  expect(homeData('tr').popular).toEqual([]);
  for (const [slug, n] of [['kapaksiz', 1], ['eski', 3], ['taslak', 5]] as const) for (let i = 0; i < n; i++) recordView(`/yazilar/${slug}`);

  const home = homeData('tr');
  expect(home.popular.map((p) => p.title)).toEqual(['eski', 'kapaksiz']);
  expect(home.categories.map((c) => ({ ...c, cover: c.cover?.id }))).toEqual([{ href: '/yazilar/kategori/seyahat', label: 'Seyahat', count: 3, intro: 'Yol notları', cover: 'yeniKapak001' }]);
});
