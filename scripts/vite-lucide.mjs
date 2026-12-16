// `virtual:lucide`: Lucide'ın (lucide.dev, ISC ve MIT lisanslı) bütün ikonlarının çizimleri tek bir modülde. Yalnızca
// paneldeki ikon seçici açılınca yüklenir; ziyaretçi sayfasına seçilen ikonun çizimi yazılır (bkz. src/lib/menu.ts).
import { readFile } from 'node:fs/promises';

const ID = 'virtual:lucide';

/** @returns {import('vite').Plugin} */
export function lucide() {
  return {
    name: 'ubio-lucide',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    async load(id) {
      if (id !== `\0${ID}`) return null;
      const { default: icons } = await import('lucide-react/dynamicIconImports');
      const out = new Map();
      for (const load of Object.values(icons)) {
        const { name, node, aliases = [] } = (await load()).__iconData;
        if (!out.has(name)) out.set(name, [name, node.map(([tag, { key: _, ...attrs }]) => [tag, attrs]), aliases.filter((a) => typeof a === 'string').join(' ')]);
      }
      const list = [...out.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
      // Lisans, ikonların kopyasıyla birlikte dağıtılmasını ister; küçültme yorumları sildiği için ayrı dosyadır.
      if (!this.meta.watchMode) this.emitFile({ type: 'asset', fileName: '_astro/lucide-LICENSE.txt', source: await readFile(new URL('../node_modules/lucide-react/LICENSE', import.meta.url), 'utf8') });
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(list))});`;
    },
  };
}
