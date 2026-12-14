// Hareket kaydı: kim (hangi cihazdan), ne zaman, ne yaptı. Tek kullanıcılı panelde güvenlik için.
import { desc, lt } from 'drizzle-orm';
import { db, schema } from '../../db';
import { hashIp, rateLimit } from './security';

export type AuditAction =
  | 'giris' | 'giris-hatali' | 'giris-kotasi' | 'cikis' | 'oturum-kapat'
  | 'passkey-ekle' | 'passkey-sil' | 'dogrula' | 'kurtarma-olustur' | 'giris-ayari' | 'veritabani-bakim' | 'saglayici'
  | 'yazi-yayimla' | 'yazi-sil' | 'yazi-cop' | 'yazi-geri-al' | 'duyuru-iptal' | 'etiket-degistir' | 'etiket-sil' | 'kayit-sil' | 'yorum-sil' | 'mesaj-sil' | 'baglanti-sil'
  | 'yedek' | 'yedek-indir' | 'gorsel-temizle' | 'gorsel-sil' | 'gorsel-degistir' | 'disa-aktar' | 'liste-sil' | 'abone-sil' | 'abone-ice-aktar' | 'abone-disa-aktar' | 'duyuru' | 'bulten-gonder' | 'bulten-gitti' | 'bulten-sil' | 'kategori-kaydet' | 'kategori-sil' | 'dil-kaydet' | 'dil-sil' | 'modul-ac' | 'modul-kapat' | 'modul-ayar' | 'seo-kaydet' | 'yonlendirme-kaydet' | 'yonlendirme-sil' | '404-temizle' | 'seo-toplu' | 'search-console' | 'baglanti-duzelt' | 'seo-rapor' | 'site-kaydet' | 'site-modu' | 'sayfa-kaydet' | 'sayfa-sil' | 'kayit-geri-al';

export const AUDIT_LABEL: Record<AuditAction, string> = {
  giris: 'Giriş yapıldı',
  'giris-hatali': 'Hatalı giriş denemesi',
  'giris-kotasi': 'Giriş kodu sınırına ulaşıldı',
  cikis: 'Çıkış yapıldı',
  'oturum-kapat': 'Oturum kapatıldı',
  'passkey-ekle': 'Passkey eklendi',
  'passkey-sil': 'Passkey silindi',
  dogrula: 'Kimlik yeniden doğrulandı',
  'kurtarma-olustur': 'Yeni kurtarma kodları oluşturuldu',
  'giris-ayari': 'Giriş ayarı değişti',
  'veritabani-bakim': 'Veritabanı sıkıştırıldı',
  saglayici: 'Altyapı ayarı değişti',
  'yazi-yayimla': 'Yazı yayımlandı',
  'yazi-sil': 'Yazı silindi',
  'yazi-cop': 'Yazı çöp kutusuna taşındı',
  'yazi-geri-al': 'Yazı çöp kutusundan geri alındı',
  'duyuru-iptal': 'Abone duyurusu iptal edildi',
  'etiket-degistir': 'Etiket yeniden adlandırıldı',
  'etiket-sil': 'Etiket silindi',
  'kayit-sil': 'Kayıt çöp kutusuna taşındı',
  'yorum-sil': 'Yorum silindi',
  'mesaj-sil': 'Mesaj silindi',
  'baglanti-sil': 'Bağlantı silindi',
  yedek: 'Elle yedek alındı',
  'yedek-indir': 'Yedek indirildi',
  'gorsel-temizle': 'Kullanılmayan görseller silindi',
  'gorsel-sil': 'Medya kütüphanesinden görsel silindi',
  'gorsel-degistir': 'Görselin dosyası değiştirildi',
  'disa-aktar': 'İçerik dışa aktarıldı',
  'liste-sil': 'Liste silindi',
  'abone-sil': 'Abone silindi',
  duyuru: 'Yeni yazı abonelere duyuruldu',
  'abone-ice-aktar': 'Aboneler içe aktarıldı',
  'abone-disa-aktar': 'Abone listesi indirildi',
  'bulten-gonder': 'E-bülten gönderimi başlatıldı',
  'bulten-gitti': 'E-bülten gönderildi',
  'bulten-sil': 'E-bülten taslağı silindi',
  'kategori-kaydet': 'Kategori kaydedildi',
  'kategori-sil': 'Kategori silindi',
  'dil-kaydet': 'Dil kaydedildi',
  'dil-sil': 'Dil silindi',
  'modul-ac': 'Modül açıldı',
  'modul-kapat': 'Modül kapatıldı',
  'modul-ayar': 'Modül ayarları kaydedildi',
  'seo-kaydet': 'SEO ayarları kaydedildi',
  'yonlendirme-kaydet': 'Yönlendirme kaydedildi',
  'yonlendirme-sil': 'Yönlendirme silindi',
  '404-temizle': '404 kayıtları temizlendi',
  'seo-toplu': 'Yazıların SEO alanları toplu düzenlendi',
  'search-console': 'Search Console bağlantısı değişti',
  'baglanti-duzelt': 'Yazılardaki bağlantılar yeni adrese çevrildi',
  'seo-rapor': 'SEO raporu ayarları değişti',
  'site-kaydet': 'Site ayarları kaydedildi',
  'site-modu': 'Sitenin erişim durumu değişti',
  'sayfa-kaydet': 'Sayfa kaydedildi',
  'sayfa-sil': 'Sayfa silindi',
  'kayit-geri-al': 'Kayıt çöp kutusundan geri alındı',
};

const KEEP_DAYS = 180;
let lastPrune = 0;

/** Olayı kaydeder; kayıt hiçbir zaman asıl işlemi bozmaz. */
export type AuditCtx = { ip?: string; userAgent?: string | null; country?: string | null };

export function audit(action: AuditAction, detail?: string | null, ctx?: AuditCtx) {
  try {
    db.insert(schema.auditLog)
      .values({ action, detail: detail?.slice(0, 300) ?? null, ipHash: ctx?.ip ? hashIp(ctx.ip) : null, userAgent: ctx?.userAgent?.slice(0, 200) ?? null, country: ctx?.country ?? null })
      .run();
    if (Date.now() - lastPrune > 86_400_000) {
      lastPrune = Date.now();
      db.delete(schema.auditLog).where(lt(schema.auditLog.createdAt, new Date(Date.now() - KEEP_DAYS * 86_400_000))).run();
    }
  } catch (err) {
    console.error('[hareket kaydı]', err);
  }
}

/** Hatalı giriş denemesi: aynı kaynaktan dakikada en fazla bir, toplamda saatte en fazla 30 kayıt yazılır.
 *  Böylece döngüyle gönderilen istekler kaydı şişirip gerçek olayları gözden kaçırtamaz. */
export function auditFailedLogin(detail: string, ctx: AuditCtx & { ip: string }) {
  if (!rateLimit(`kayit-giris:${ctx.ip}`, 1, 60_000) || !rateLimit('kayit-giris', 30, 3600_000)) return;
  audit('giris-hatali', detail, ctx);
}

export const listAudit = (limit = 100) => db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id)).limit(limit).all();
