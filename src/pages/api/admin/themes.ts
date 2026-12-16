// Site → Görünüm → Temalar: paket yükleme (POST, dosya), etkinleştirme (PATCH) ve silme (DELETE). Her yanıt güncel listeyi taşır.
import { pt } from '../../../lib/pt';
import { audit, type AuditAction } from '../../../lib/server/audit';
import { handler, readJson, UserError } from '../../../lib/server/http';
import { activateTheme, deleteTheme, installTheme, listThemes, THEME_LIMITS, themeName } from '../../../lib/server/themes';
import type { APIContext } from 'astro';

const note = ({ request, locals }: APIContext, action: AuditAction, detail: string) => audit(action, detail, { ip: locals.ip, userAgent: request.headers.get('user-agent') });

export const POST = handler('theme-install', async (ctx) => {
  const file = (await ctx.request.formData().catch(() => null))?.get('file');
  if (!(file instanceof File) || !file.size) throw new UserError(pt('Choose a theme file (.zip).'));
  // Büyük dosya belleğe ikinci kez kopyalanmadan reddedilir; iletisi motorunkiyle aynıdır.
  if (file.size > THEME_LIMITS.zip) throw new UserError(pt('The theme is over the {max} MB limit.', { max: THEME_LIMITS.zip / 1024 / 1024 }));
  const { manifest, replaced, warnings } = installTheme(new Uint8Array(await file.arrayBuffer()));
  note(ctx, 'tema-yukle', `${manifest.name} ${manifest.version}`);
  return Response.json({ themes: listThemes(), name: manifest.name, replaced, warnings });
});

/** { id } temayı etkinleştirir; { id: null } sitenin kendi görünümüne döner. */
export const PATCH = handler('theme-activate', async (ctx) => {
  const body = await readJson<{ id?: unknown }>(ctx.request);
  if (!body || (body.id !== null && typeof body.id !== 'string')) throw new UserError(pt('Invalid request.'));
  activateTheme(body.id);
  note(ctx, 'tema-sec', body.id ? themeName(body.id) : pt('Built-in look'));
  return Response.json({ themes: listThemes() });
});

export const DELETE = handler('theme-delete', (ctx) => {
  const id = ctx.url.searchParams.get('id') ?? '';
  const name = themeName(id);
  deleteTheme(id);
  note(ctx, 'tema-sil', name);
  return Response.json({ themes: listThemes() });
});
