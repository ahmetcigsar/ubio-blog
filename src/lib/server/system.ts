// Sistem sayfası: entegrasyonların durumu ve tek tıkla denenmesi.
import { deleteObjects, putObject } from './storage';
import { sendEmail } from './email';
import { env, r2Ready } from './env';
import { searchSource } from './sources';
import { backupMisconfigured, backupReady } from './backup';
import { turnstileMode } from './security';
import { activeProvider, configuredProviders, pingAi, PROVIDER_INFO, providerModel } from './ai';
import { moduleOn } from './modules';

export type IntegrationKey = 'r2' | 'email' | 'turnstile' | 'tmdb' | 'spotify' | 'youtube' | 'openlibrary' | 'backup' | 'analytics' | 'ai';

export interface Integration {
  key: IntegrationKey;
  label: string;
  purpose: string;
  ready: boolean;
  /** Eksikse tanımlanması gereken ortam değişkenleri. */
  needs: string;
  testable: boolean;
  /** Sistem sayfasında altyapı (sitenin çalışması için) ve içerik kaynakları (kayıt araması) ayrı listelenir. */
  group: 'altyapi' | 'kaynak';
}

export function integrations(): Integration[] {
  return [
    { key: 'r2', label: 'Görsel depolama', purpose: 'Kapak ve yazı görselleri Cloudflare R2’de saklanır.', ready: r2Ready, needs: 'R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, MEDIA_BASE_URL', testable: true, group: 'altyapi' },
    { key: 'email', label: 'E-posta', purpose: 'Giriş kodu, yorum bildirimi ve mesaj yanıtları.', ready: Boolean(env.email.token && env.email.from), needs: 'CF_EMAIL_API_TOKEN, EMAIL_FROM', testable: Boolean(env.adminEmail), group: 'altyapi' },
    { key: 'backup', label: 'Veritabanı yedeği', purpose: 'Günde bir kez ayrı ve herkese kapalı bir R2 bucket’ına.', ready: backupReady && !backupMisconfigured, needs: 'R2_BACKUP_BUCKET (medya bucket’ından farklı)', testable: false, group: 'altyapi' },
    { key: 'turnstile', label: 'Bot koruması', purpose: 'Yorum, iletişim ve abonelik formlarında Cloudflare Turnstile. Üretimde anahtarlar yoksa bu formlar kapalıdır (bilerek kapatmak için TURNSTILE_OFF=1).', ready: turnstileMode() !== 'missing', needs: 'TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY', testable: false, group: 'altyapi' },
    { key: 'tmdb', label: 'TMDB', purpose: 'Film ve dizi araması, afişler, yönetmenler.', ready: Boolean(env.tmdbKey), needs: 'TMDB_API_KEY', testable: true, group: 'kaynak' },
    { key: 'spotify', label: 'Spotify', purpose: 'Albüm ve şarkı araması, sanatçı takipçileri.', ready: Boolean(env.spotify.id && env.spotify.secret), needs: 'SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET', testable: true, group: 'kaynak' },
    { key: 'youtube', label: 'YouTube', purpose: 'Video araması ve kanal abone sayısı.', ready: Boolean(env.youtubeKey), needs: 'YOUTUBE_API_KEY', testable: true, group: 'kaynak' },
    { key: 'openlibrary', label: 'Open Library', purpose: 'Kitap araması ve kapaklar. Anahtar gerekmez.', ready: true, needs: '', testable: true, group: 'kaynak' },
    { key: 'analytics', label: 'Ziyaret istatistikleri', purpose: 'Çerezsiz Cloudflare Web Analytics.', ready: Boolean(env.analyticsToken), needs: 'CF_ANALYTICS_TOKEN', testable: false, group: 'altyapi' },
    { key: 'ai', label: 'Yapay zekâ yardımı', purpose: aiPurpose(), ready: configuredProviders().length > 0, needs: 'ANTHROPIC_API_KEY, OPENAI_API_KEY ya da GEMINI_API_KEY (en az biri)', testable: configuredProviders().length > 0, group: 'altyapi' },
  ];
}

/** Çeviri, öneri ve alt metin; hangi sağlayıcının kullanıldığı ve anahtarı tanımlı olanlar. */
function aiPurpose() {
  const base = 'Çeviri, özet ve SEO önerileri, alt metin, not çevirisi (Claude, ChatGPT ya da Gemini). Sağlayıcı Modüller’den seçilir.';
  const list = configuredProviders();
  if (!list.length) return base;
  const active = activeProvider()!;
  const others = list.filter((p) => p !== active).map((p) => PROVIDER_INFO[p].label);
  return `${base} Kullanılan: ${PROVIDER_INFO[active].label} (${providerModel(active)})${others.length ? `; anahtarı tanımlı diğerleri: ${others.join(', ')}` : ''}.${moduleOn('ai') ? '' : ' Modül şu an kapalı.'}`;
}

/** Entegrasyonu gerçekten çağırarak dener; süreyi ve kısa bir sonucu döndürür. */
export async function testIntegration(key: IntegrationKey): Promise<{ ok: boolean; ms: number; message: string }> {
  const started = Date.now();
  const done = (ok: boolean, message: string) => ({ ok, ms: Date.now() - started, message });
  try {
    switch (key) {
      case 'r2': {
        const k = `panel-deneme/${Date.now()}.txt`;
        await putObject(k, new TextEncoder().encode('ok'), 'text/plain');
        await deleteObjects([k], { keep: false });
        return done(true, r2Ready ? 'Yazma ve silme çalışıyor.' : 'Yerel klasöre yazıldı (geliştirme).');
      }
      case 'email': {
        if (!env.adminEmail) return done(false, 'ADMIN_EMAIL tanımlı değil.');
        await sendEmail({ to: env.adminEmail, subject: 'Deneme e-postası · ahmet.bio', text: 'Yönetim panelinden gönderilen deneme e-postasıdır. Bu e-postayı aldıysanız ayarlar doğru.' });
        return done(true, env.dev && !env.email.token ? 'Geliştirmede sunucu günlüğüne yazıldı.' : `${env.adminEmail} adresine gönderildi.`);
      }
      case 'tmdb':
      case 'spotify':
      case 'youtube':
      case 'openlibrary': {
        const q = { tmdb: 'Stalker', spotify: 'Kind of Blue', youtube: 'Miles Davis', openlibrary: 'Invisible Cities' }[key];
        const r = await searchSource(key, q);
        return done(r.length > 0, r.length ? `“${q}” araması ${r.length} sonuç döndürdü.` : 'Arama sonuç döndürmedi.');
      }
      case 'ai': {
        // Anahtarı tanımlı her sağlayıcı ayrı ayrı denenir (Modüller'de kapalı olsa da).
        const results = await Promise.all(
          configuredProviders().map(async (p) => {
            const t = Date.now();
            try {
              const ok = await pingAi(p);
              return { ok, text: `${PROVIDER_INFO[p].label}: ${ok ? `yanıt verdi (${((Date.now() - t) / 1000).toLocaleString('tr', { maximumFractionDigits: 1 })} sn)` : 'beklenmeyen yanıt'}` };
            } catch (err) {
              return { ok: false, text: `${PROVIDER_INFO[p].label}: ${(err as Error).message}` };
            }
          }),
        );
        return done(results.length > 0 && results.every((r) => r.ok), results.map((r) => r.text).join(' · ') || 'Hiçbir anahtar tanımlı değil.');
      }
      default:
        return done(false, 'Bu entegrasyon buradan denenemez.');
    }
  } catch (err) {
    return done(false, (err as Error).message || 'Bağlantı kurulamadı.');
  }
}
