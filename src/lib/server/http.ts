// Yönetim API'lerinin ortak parçaları: kullanıcıya gösterilecek hata (UserError), istek gövdesi okuma, adresteki
// kimlik ve hataları tek biçimde yanıtlayan sarmalayıcı. Modüllerin kendi hata sınıfları (FormError, ListError…)
// UserError'dan türer; rota bir UserError yakalarsa iletisi 400 (ya da verilen kodla), başka bir hata 500 olur.
import { pt } from '../pt';
import type { APIContext, APIRoute } from 'astro';

export class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** JSON gövde; bozuk ya da boşsa null. */
export const readJson = async <T = Record<string, unknown>>(request: Request) => (await request.json().catch(() => null)) as T | null;

/** Adresteki sayı kimliği (?id=12); geçersizse null. */
export function idParam(url: URL, key = 'id') {
  const id = Number(url.searchParams.get(key));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const jsonError = (message: string, status = 400) => Response.json({ error: message }, { status });

/** Rotayı sarar: UserError iletisi kullanıcıya gider, beklenmeyen hata günlüğe yazılıp genel bir iletiyle döner. */
export function handler(label: string, fn: (ctx: APIContext) => Response | Promise<Response>, fallback = () => pt('The action could not be completed.')): APIRoute {
  return async (ctx) => {
    try {
      return await fn(ctx);
    } catch (err) {
      if (err instanceof UserError) return jsonError(err.message, err.status);
      console.error(`[${label}]`, err);
      return jsonError(fallback(), 500);
    }
  };
}
