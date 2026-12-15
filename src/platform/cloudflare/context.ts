// Durable Object'in bağlamı. Uygulama modülleri nesne açılırken yüklenir ve veritabanına, depoya buradan ulaşır.
// Nesne yeniden oluşturulduğunda modüller bellekte kalmış olabilir: bağlam bu yüzden her kullanımda buradan okunur.
export interface Bindings { SITE: DurableObjectNamespace; MEDIA: R2Bucket; BACKUPS?: R2Bucket; IMAGES: ImagesBinding; ASSETS: Fetcher; SITE_OBJECT?: string }
export interface SiteContext { ctx: DurableObjectState; env: Bindings; fetch(request: Request): Promise<Response> }

const g = globalThis as { __site?: SiteContext };
export const setContext = (c: SiteContext) => void (g.__site = c);
export const site = () => {
  if (!g.__site) throw new Error('The site is not running inside its Durable Object.');
  return g.__site;
};
