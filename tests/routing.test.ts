// Dil adresleri ve Markdown güvenliği.
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';
import { eq } from 'drizzle-orm';

describe('dil adresleri', () => {
  it('İngilizce adresler sayfanın Türkçe dosya yoluna yeniden yazılır', async () => {
    db.update(schema.languages).set({ enabled: true }).where(eq(schema.languages.code, 'en')).run();
    const i18n = await import('../src/lib/i18n');
    i18n.refreshLanguages();
    const r = i18n.resolveLocalePath;
    expect(r('/yazilar/x')).toEqual({ locale: 'tr' });
    expect(r('/en')).toEqual({ locale: 'en', internal: '/' });
    expect(r('/en/posts/hello')).toEqual({ locale: 'en', internal: '/yazilar/hello' });
    expect(r('/en/posts/tags')).toEqual({ locale: 'en', internal: '/yazilar/etiketler' });
    expect(r('/en/posts/series')).toEqual({ locale: 'en', internal: '/yazilar/seriler' });
    expect(r('/en/newsletter/3')).toEqual({ locale: 'en', internal: '/bulten/3' });
    // Türkçe sözcük İngilizcede geçerli değil; kategori ya da serbest sayfa adresi olduğu gibi kalır.
    expect(r('/en/yazilar')).toEqual({ locale: 'en', internal: null });
    expect(r('/en/uses')).toEqual({ locale: 'en', internal: '/uses' });
    expect(i18n.seriesIndexPath('en')).toBe('/en/posts/series');
  });
});

describe('Markdown güvenliği', () => {
  it('betik, olay öznitelikleri ve javascript: bağlantıları temizlenir', async () => {
    const { renderMarkdown } = await import('../src/lib/server/markdown');
    const html = renderMarkdown('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n[tıkla](javascript:alert(1)) <a href="https://ornek.com" onclick="x()">dış</a>\n\n<iframe src="https://kotu.example"></iframe>');
    expect(html).not.toMatch(/<script|onerror|onclick|javascript:|<iframe/i);
    expect(html).toContain('https://ornek.com');
  });
});
