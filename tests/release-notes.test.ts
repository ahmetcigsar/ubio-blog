// Sürüm yayımlama: CHANGELOG'dan sürüm notunun ayıklanması (bkz. scripts/release-notes.mjs, CI'daki release işi).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { packageVersion, releaseNotes } from '../scripts/release-notes.mjs';

const SAMPLE = `# Changelog

Giriş.

## Unreleased

- Henüz yayımlanmadı.

## 1.2.0 - 2026-01-02

Özet.

### Added

- Yeni şey.

## [1.1.0] - 2026-01-01

- Köşeli ayraçlı başlık.

## 1.0.0

- Tarihsiz başlık.

## 0.9.0 - 2025-12-01

[1.1.0]: https://example.com/1.1.0
`;

describe('sürüm notu', () => {
  it('sürümün bölümünü sonraki başlığa kadar alır', () => {
    expect(releaseNotes(SAMPLE, '1.2.0')).toBe('Özet.\n\n### Added\n\n- Yeni şey.');
  });

  it('köşeli ayraçlı başlığı da tanır', () => {
    expect(releaseNotes(SAMPLE, '1.1.0')).toBe('- Köşeli ayraçlı başlık.');
  });

  it('bölümü olmayan, tarihsiz ya da boş sürüm için null döner', () => {
    expect(releaseNotes(SAMPLE, '2.0.0')).toBeNull();
    expect(releaseNotes(SAMPLE, '1.0.0')).toBeNull();
    // Yalnızca bağlantı tanımı içeren bölüm boş sayılır.
    expect(releaseNotes(SAMPLE, '0.9.0')).toBeNull();
  });

  it('sürüm numarası olmayan değeri kabul etmez', () => {
    expect(releaseNotes(SAMPLE, 'Unreleased')).toBeNull();
    expect(releaseNotes(SAMPLE, '1.2')).toBeNull();
    // Nokta herhangi bir karakterle eşleşmez: 1x2x0 başlığı 1.2.0 sayılmaz.
    expect(releaseNotes('## 1x2x0 - 2026-01-02\n\n- x', '1.2.0')).toBeNull();
  });

  it("package.json'daki sürümün CHANGELOG'da notu vardır", () => {
    // Sürüm numarası artırılıp CHANGELOG bölümü unutulursa yayın işinden önce burada görülür.
    const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
    expect(releaseNotes(changelog, packageVersion())).toBeTruthy();
  });
});
