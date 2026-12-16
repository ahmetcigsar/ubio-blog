// Temanın ana sayfa düzeni: blokların ızgaraya dizilmesi, yazıların bloklara dağıtılması ve etiket seçiminin kaydı.
import { describe, expect, it } from 'vitest';
import type { PostRow } from '@/lib/server/content';
import { fitRows, placeBlocks } from '@/lib/server/home';
import { homeTopics, saveHomeTopics } from '@/lib/server/site-settings';
import type { HomeBlock } from '@/lib/theme';

const post = (id: number, tags: string[] = [], featured = false) => ({ post: { id, featured }, tr: { tags } }) as unknown as PostRow;
const block = (b: HomeBlock['block'], o: Partial<HomeBlock> = {}): HomeBlock => ({ block: b, size: 'full', style: 'list', count: 2, ...o });
const tags = [{ slug: 'spor', label: 'Spor' }, { slug: 'bilim-kurgu', label: 'Bilim Kurgu' }, { slug: 'kultur', label: 'Kültür' }];
const ids = (blocks: ReturnType<typeof placeBlocks>) => blocks.map((b) => [b.topic?.slug ?? b.block, ...b.rows.map((r) => r.post.id)]);

describe('satırlar', () => {
  it('eksik kalan satırı son blok doldurur', () => {
    expect(fitRows([8, 4, 12], 12)).toEqual([8, 4, 12]);
    expect(fitRows([8, 8, 4, 6], 12)).toEqual([12, 8, 4, 12]);
    expect(fitRows([4, 4], 12)).toEqual([4, 8]);
    expect(fitRows([3, 3, 3], 6)).toEqual([3, 3, 6]);
    expect(fitRows([], 12)).toEqual([]);
  });
});

describe('yazıların dağıtılması', () => {
  const posts = [post(1, ['Spor']), post(2, ['Bilim Kurgu']), post(3, ['Spor'], true), post(4, ['Kültür']), post(5, ['Bilim Kurgu', 'Spor']), post(6)];

  it('yazı bir kez görünür; öne çıkan yazı aşağıdaki bloğuna ayrılır', () => {
    expect(ids(placeBlocks([block('posts'), block('lead'), block('posts', { count: 9 })], { posts, tags, topics: [] }))).toEqual([['posts', 1, 2], ['lead', 3], ['posts', 4, 5, 6]]);
  });

  it('seçilen etiket yerinde durur; boş, silinmiş ve yinelenen seçim kendiliğinden dolar', () => {
    const topics = (picked: string[]) => ids(placeBlocks([block('topic'), block('topic'), block('topic')], { posts, tags, topics: picked }));
    expect(topics([])).toEqual([['spor', 1, 3], ['bilim-kurgu', 2, 5], ['kultur', 4]]);
    expect(topics(['', 'spor'])).toEqual([['bilim-kurgu', 2, 5], ['spor', 1, 3], ['kultur', 4]]);
    expect(topics(['silinmis', 'kultur', 'kultur'])).toEqual([['spor', 1, 3], ['kultur', 4], ['bilim-kurgu', 2, 5]]);
  });

  it('kendiliğinden seçim, yazıları zaten gösterilmiş etiketi atlar', () => {
    expect(ids(placeBlocks([block('posts', { count: 3 }), block('topic')], { posts: posts.slice(0, 4), tags, topics: [] }))).toEqual([['posts', 1, 2, 3], ['kultur', 4]]);
  });

  it('gösterecek bir şeyi olmayan blok çizilmez, yeri dolar; yazı yokken öne çıkan blok kalır', () => {
    const layout = [block('lead', { size: 'two-thirds' }), block('posts', { size: 'third' }), block('topic'), block('social'), block('year', { size: 'half' })];
    expect(placeBlocks(layout, { posts: [], tags: [], topics: [], empty: ['social'] }).map((b) => [b.block, b.wide, b.mid])).toEqual([['lead', 12, 6], ['year', 12, 6]]);
  });
});

it('etiket seçimi kaydedilir; temanın kullanmadığı yerler korunur', () => {
  saveHomeTopics('tr', ['spor', '', 'kultur']);
  expect(homeTopics('tr')).toEqual(['spor', '', 'kultur']);
  saveHomeTopics('tr', ['Bilim Kurgu']);
  expect(homeTopics('tr')).toEqual(['bilim-kurgu', '', 'kultur']);
  saveHomeTopics('tr', ['', '', '']);
  expect(homeTopics('tr')).toEqual(['']);
});
