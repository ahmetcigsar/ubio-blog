import { pt } from '@/lib/pt';
// Panel adacıklarının sunucuyla konuşması: JSON gövde, ortak hata iletileri. Ağ kesintisi, oturum düşmesi ve
// sunucunun HTML hata sayfası ("Unexpected token '<'" yerine) Türkçe ve anlaşılır bir iletiye çevrilir.
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type Init = RequestInit & { /** Verilirse JSON olarak gönderilir. */ json?: unknown };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(url: string, init: Init = {}, fallback = pt('The action could not be completed.')): Promise<T> {
  const { json, ...rest } = init;
  const opts: RequestInit = json === undefined ? rest : { ...rest, headers: { 'Content-Type': 'application/json', ...rest.headers }, body: JSON.stringify(json) };
  let res: Response;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(pt('The server could not be reached. Check your connection and try again.'), 0);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // HTML hata sayfası
  }
  if (!res.ok) {
    const own = typeof data.error === 'string' && data.error ? data.error : '';
    const message = own || (res.status === 401 ? pt('Your session has ended. Sign in again in a new tab and retry.') : res.status >= 500 ? pt('{fallback} (server error {status})', { fallback, status: res.status }) : fallback);
    throw new ApiError(message, res.status);
  }
  return data as T;
}
