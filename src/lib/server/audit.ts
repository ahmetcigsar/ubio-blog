// Hareket kaydı: kim (hangi cihazdan), ne zaman, ne yaptı. Tek kullanıcılı panelde güvenlik için.
import { pt } from '../pt';
import { desc, lt } from 'drizzle-orm';
import { db, schema } from '../../db';
import { keepDays } from './site-settings';
import { loginLimit, loginLimitIp } from './auth-state';
import { hashIp } from './security';

export type AuditAction =
  | 'giris' | 'giris-hatali' | 'giris-kotasi' | 'cikis' | 'oturum-kapat'
  | 'passkey-ekle' | 'passkey-sil' | 'parola' | 'dogrula' | 'kurtarma-olustur' | 'giris-ayari' | 'kilit' | 'veritabani-bakim' | 'saglayici'
  | 'api-anahtari' | 'api-ekle' | 'webhook' | 'yazi-ice-aktar' | 'yazi-yayimla' | 'yazi-hizli-duzenle' | 'yazi-sil' | 'yazi-cop' | 'yazi-geri-al' | 'duyuru-iptal' | 'etiket-degistir' | 'etiket-sil' | 'kayit-sil' | 'yorum-sil' | 'mesaj-sil' | 'baglanti-sil' | 'baglanti-kaydet' | 'baglanti-gizle' | 'baglanti-sirala'
  | 'yedek' | 'yedek-indir' | 'yedek-yukle' | 'yedek-dene' | 'kayit-indir' | 'gorsel-temizle' | 'gorsel-sil' | 'gorsel-degistir' | 'disa-aktar' | 'liste-sil' | 'abone-sil' | 'abone-ice-aktar' | 'abone-disa-aktar' | 'duyuru' | 'bulten-gonder' | 'bulten-gitti' | 'bulten-sil' | 'bulten-duraklat' | 'bulten-surdur' | 'bulten-iptal' | 'abone-onay' | 'abone-surdur' | 'dizi-kaydet' | 'dizi-sil' | 'kategori-kaydet' | 'kategori-sil' | 'yazi-kategori-kaydet' | 'yazi-kategori-sil' | 'inceleme-kategori-kaydet' | 'inceleme-kategori-sil' | 'inceleme-derleme-kaydet' | 'inceleme-derleme-sil' | 'dil-kaydet' | 'dil-sil' | 'modul-ac' | 'modul-kapat' | 'modul-ayar' | 'seo-kaydet' | 'yonlendirme-kaydet' | 'yonlendirme-sil' | '404-temizle' | 'seo-toplu' | 'search-console' | 'baglanti-duzelt' | 'seo-rapor' | 'site-kaydet' | 'tema-yukle' | 'tema-sec' | 'tema-sil' | 'site-modu' | 'ornek-sil' | 'sayfa-kaydet' | 'sayfa-yayimla' | 'sayfa-cop' | 'sayfa-geri-al' | 'sayfa-sil' | 'kayit-geri-al' | 'indirme-yukle' | 'indirme-cop' | 'indirme-geri' | 'indirme-sil' | 'kisi-disa-aktar' | 'kisi-sil';

export const AUDIT_LABEL: Record<AuditAction, string> = {
  get giris() { return pt('Signed in'); },
  get 'giris-hatali'() { return pt('Failed sign-in attempt'); },
  get 'giris-kotasi'() { return pt('Sign-in code limit reached'); },
  get cikis() { return pt('Signed out'); },
  get 'oturum-kapat'() { return pt('Session ended'); },
  get 'passkey-ekle'() { return pt('Passkey added'); },
  get 'passkey-sil'() { return pt('Passkey deleted'); },
  get parola() { return pt('Password set'); },
  get dogrula() { return pt('Identity confirmed again'); },
  get 'kurtarma-olustur'() { return pt('New recovery codes created'); },
  get 'giris-ayari'() { return pt('Sign-in setting changed'); },
  get kilit() { return pt('Panel locked down'); },
  get 'veritabani-bakim'() { return pt('Database compacted'); },
  get saglayici() { return pt('Infrastructure setting changed'); },
  get 'api-anahtari'() { return pt('API keys changed'); },
  get 'api-ekle'() { return pt('Added through the API'); },
  get webhook() { return pt('Webhooks changed'); },
  get 'yazi-ice-aktar'() { return pt('Posts imported'); },
  get 'yazi-yayimla'() { return pt('Post published'); },
  get 'yazi-hizli-duzenle'() { return pt('Post title or category changed from the list'); },
  get 'yazi-sil'() { return pt('Post deleted'); },
  get 'yazi-cop'() { return pt('Post moved to the trash'); },
  get 'yazi-geri-al'() { return pt('Post restored from the trash'); },
  get 'duyuru-iptal'() { return pt('Subscriber announcement cancelled'); },
  get 'etiket-degistir'() { return pt('Tag renamed'); },
  get 'etiket-sil'() { return pt('Tag deleted'); },
  get 'kayit-sil'() { return pt('Entry moved to the trash'); },
  get 'yorum-sil'() { return pt('Comment deleted'); },
  get 'mesaj-sil'() { return pt('Message deleted'); },
  get 'kisi-disa-aktar'() { return pt('Personal data exported'); },
  get 'kisi-sil'() { return pt('Personal data deleted'); },
  get 'baglanti-sil'() { return pt('Link deleted'); },
  get 'baglanti-kaydet'() { return pt('Link saved'); },
  get 'baglanti-gizle'() { return pt('Link hidden or shown again'); },
  get 'baglanti-sirala'() { return pt('Links reordered'); },
  get yedek() { return pt('Manual backup made'); },
  get 'yedek-indir'() { return pt('Backup downloaded'); },
  get 'yedek-yukle'() { return pt('Backup restored'); },
  get 'yedek-dene'() { return pt('Backup tested'); },
  get 'kayit-indir'() { return pt('Activity log downloaded'); },
  get 'gorsel-temizle'() { return pt('Unused images deleted'); },
  get 'gorsel-sil'() { return pt('Image deleted from the media library'); },
  get 'gorsel-degistir'() { return pt('Image file replaced'); },
  get 'disa-aktar'() { return pt('Content exported'); },
  get 'indirme-yukle'() { return pt('File uploaded to Downloads'); },
  get 'indirme-cop'() { return pt('Download moved to the trash'); },
  get 'indirme-geri'() { return pt('Download restored from the trash'); },
  get 'indirme-sil'() { return pt('Download deleted'); },
  get 'liste-sil'() { return pt('List deleted'); },
  get 'abone-sil'() { return pt('Subscriber deleted'); },
  get duyuru() { return pt('New post announced to subscribers'); },
  get 'abone-ice-aktar'() { return pt('Subscribers imported'); },
  get 'abone-disa-aktar'() { return pt('Subscriber list downloaded'); },
  get 'bulten-gonder'() { return pt('Newsletter sending started'); },
  get 'bulten-gitti'() { return pt('Newsletter sent'); },
  get 'bulten-sil'() { return pt('Newsletter draft deleted'); },
  get 'bulten-duraklat'() { return pt('Newsletter sending paused'); },
  get 'bulten-surdur'() { return pt('Newsletter sending resumed'); },
  get 'bulten-iptal'() { return pt('Newsletter sending cancelled'); },
  get 'abone-onay'() { return pt('Confirmation email sent again'); },
  get 'abone-surdur'() { return pt('Sending to a subscriber resumed'); },
  get 'dizi-kaydet'() { return pt('Welcome email saved'); },
  get 'dizi-sil'() { return pt('Welcome email deleted'); },
  get 'kategori-kaydet'() { return pt('Section saved'); },
  get 'ornek-sil'() { return pt('Sample content deleted'); },
  get 'tema-yukle'() { return pt('Theme installed'); },
  get 'tema-sec'() { return pt('Theme activated'); },
  get 'tema-sil'() { return pt('Theme deleted'); },
  get 'kategori-sil'() { return pt('Section deleted'); },
  get 'yazi-kategori-kaydet'() { return pt('Category saved'); },
  get 'yazi-kategori-sil'() { return pt('Category deleted'); },
  get 'inceleme-kategori-kaydet'() { return pt('Review category saved'); },
  get 'inceleme-kategori-sil'() { return pt('Review category deleted'); },
  get 'inceleme-derleme-kaydet'() { return pt('Review collection saved'); },
  get 'inceleme-derleme-sil'() { return pt('Review collection deleted'); },
  get 'dil-kaydet'() { return pt('Language saved'); },
  get 'dil-sil'() { return pt('Language deleted'); },
  get 'modul-ac'() { return pt('Module switched on'); },
  get 'modul-kapat'() { return pt('Module switched off'); },
  get 'modul-ayar'() { return pt('Module settings saved'); },
  get 'seo-kaydet'() { return pt('SEO settings saved'); },
  get 'yonlendirme-kaydet'() { return pt('Redirect saved'); },
  get 'yonlendirme-sil'() { return pt('Redirect deleted'); },
  get '404-temizle'() { return pt('404 records cleared'); },
  get 'seo-toplu'() { return pt('SEO fields of posts edited in bulk'); },
  get 'search-console'() { return pt('Search Console connection changed'); },
  get 'baglanti-duzelt'() { return pt('Links in posts changed to new addresses'); },
  get 'seo-rapor'() { return pt('SEO report settings changed'); },
  get 'site-kaydet'() { return pt('Site settings saved'); },
  get 'site-modu'() { return pt('Site access changed'); },
  get 'sayfa-kaydet'() { return pt('Page saved'); },
  get 'sayfa-yayimla'() { return pt('Page published'); },
  get 'sayfa-cop'() { return pt('Page moved to the trash'); },
  get 'sayfa-geri-al'() { return pt('Page restored from the trash'); },
  get 'sayfa-sil'() { return pt('Page deleted'); },
  get 'kayit-geri-al'() { return pt('Entry restored from the trash'); },
};

/** Girişi, giriş yollarını ve sitenin anahtarlarını ilgilendiren olaylar: "biri girdi" özetinde ve webhook'ta kullanılır. */
export const SECURITY_ACTIONS: AuditAction[] = [
  'giris', 'giris-hatali', 'giris-kotasi', 'oturum-kapat', 'passkey-ekle', 'passkey-sil', 'parola', 'kurtarma-olustur', 'giris-ayari', 'kilit', 'saglayici', 'api-anahtari', 'webhook',
  'yedek-indir', 'yedek-yukle', 'kayit-indir', 'disa-aktar', 'abone-disa-aktar', 'kisi-disa-aktar', 'tema-yukle',
];

let lastPrune = 0;
/** Güvenlik olaylarını dinleyen (webhook, bkz. middleware). Kuyruk bu dosyayı dolaylı olarak kullandığı için oradan bağlanır. */
let listener: ((e: { action: AuditAction; detail: string | null; ctx?: AuditCtx }) => void) | null = null;
export const onSecurityEvent = (fn: NonNullable<typeof listener>) => void (listener = fn);

export type AuditCtx = { ip?: string; userAgent?: string | null; country?: string | null; newDevice?: boolean };

/** Olayı kaydeder; kayıt hiçbir zaman asıl işlemi bozmaz. */

export function audit(action: AuditAction, detail?: string | null, ctx?: AuditCtx) {
  try {
    db.insert(schema.auditLog)
      .values({ action, detail: detail?.slice(0, 300) ?? null, ipHash: ctx?.ip ? hashIp(ctx.ip) : null, userAgent: ctx?.userAgent?.slice(0, 200) ?? null, country: ctx?.country ?? null, newDevice: ctx?.newDevice ?? false })
      .run();
    if (SECURITY_ACTIONS.includes(action)) listener?.({ action, detail: detail?.slice(0, 300) ?? null, ctx });
    if (Date.now() - lastPrune > 86_400_000) {
      lastPrune = Date.now();
      db.delete(schema.auditLog).where(lt(schema.auditLog.createdAt, new Date(Date.now() - keepDays('audit') * 86_400_000))).run();
    }
  } catch (err) {
    console.error('[activity log]', err);
  }
}

/** Hatalı giriş denemesi: aynı kaynaktan dakikada en fazla bir, toplamda saatte en fazla 30 kayıt yazılır.
 *  Böylece döngüyle gönderilen istekler kaydı şişirip gerçek olayları gözden kaçırtamaz. */
export function auditFailedLogin(detail: string, ctx: AuditCtx & { ip: string }) {
  if (!loginLimitIp('kayit-giris', ctx.ip, 1, 60_000) || !loginLimit('kayit-giris', 30, 3600_000)) return;
  audit('giris-hatali', detail, ctx);
}

export const listAudit = (limit = 100) => db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id)).limit(limit).all();
