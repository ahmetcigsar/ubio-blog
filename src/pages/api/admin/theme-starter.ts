// Başlangıç paketi (themes/starter): tema yazmak isteyen, depoyu indirmeden buradan başlar. Dosyalar derlemeye gömülür,
// böylece iki hedefte de aynı yoldan gelir.
import css from '../../../../themes/starter/theme.css?raw';
import manifest from '../../../../themes/starter/theme.json?raw';
import readme from '../../../../themes/starter/README.md?raw';
import { handler } from '../../../lib/server/http';
import { zip } from '../../../lib/server/zip';

export const GET = handler('theme-starter', () =>
  new Response(new Uint8Array(zip([
    { name: 'starter/theme.json', data: manifest },
    { name: 'starter/theme.css', data: css },
    { name: 'starter/README.md', data: readme },
  ])), { headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="starter-theme.zip"' } }),
);
