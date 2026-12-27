// Kurulum sihirbazının kaydettikleri. Ayrı bir veri tutulmaz: her adım, panelin kendi sayfalarının (Site, Diller, Kategoriler,
// Modüller, Sistem) yazdığı ayarları yazar; sonra oradan değiştirilir.
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, refreshLanguages, settingKey, type Locale } from '../i18n';
import { isPanelLocale, type PanelMessages } from '../panel-i18n';
import { isTimeZone } from '../time';
import { setSetting } from './content';
import { createImageFromFile, ImageError } from './images';
import { changeDefaultLanguage } from './languages';
import { saveModule } from './modules';
import { moduleDef } from '../modules';
import { captchaConfig, chooseCaptcha } from './providers';
import { addSampleContent, canAddSamples, removeSampleContent } from './sample-content';
import { activateTheme } from './themes';

/** Adımdaki hata; metni iletiler dosyasındaki anahtardır. */
export class SetupError<K extends string = string> extends Error {
  constructor(readonly key: K) {
    super(key);
  }
}
type SiteErrorKey = Extract<keyof PanelMessages['setup']['site'], 'nameMissing' | 'timeZoneInvalid' | 'avatarFailed'>;

const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? '').trim().slice(0, max);

/** Sitenin ana dili. Sitede henüz içerik yoktur: önceki dil çeviri olarak saklanmaz, kapatılır. */
function chooseSiteLanguage(to: Locale) {
  const from = defaultLocale();
  if (to === from) return;
  changeDefaultLanguage(to);
  setSetting('formerLocales', '');
  db.update(schema.languages).set({ enabled: false }).where(eq(schema.languages.code, from)).run();
  refreshLanguages();
  // Adıma geri dönülüp dil değiştirildiyse eski dilde kalan tanıtım cümlesi yedek metin olarak görünmesin.
  db.delete(schema.settings).where(eq(schema.settings.key, settingKey('tagline', from))).run();
}

/** Sitenin adı, tanıtımı, ana dili, saat dilimi ve profil görseli. Önce hepsi doğrulanır. */
export async function saveSite(form: FormData) {
  const name = text(form, 'name', 60);
  if (!name) throw new SetupError<SiteErrorKey>('nameMissing');
  const zone = text(form, 'timeZone', 64);
  if (!isTimeZone(zone)) throw new SetupError<SiteErrorKey>('timeZoneInvalid');
  const file = form.get('avatar');
  let avatar: string | null = null;
  if (file instanceof File && file.size > 0) {
    try {
      avatar = await createImageFromFile(file, name);
    } catch (err) {
      if (!(err instanceof ImageError)) console.error('[setup] avatar:', err);
      throw new SetupError<SiteErrorKey>('avatarFailed');
    }
  }
  const language = text(form, 'language', 20);
  if (isPanelLocale(language)) chooseSiteLanguage(language);
  setSetting('name', name);
  setSetting('timeZone', zone);
  setSetting(settingKey('tagline', defaultLocale()), text(form, 'tagline', 200));
  if (avatar) setSetting('avatar', avatar);
}

/** Tema ve istenirse örnek içerik. Adıma geri dönülüp işaret kaldırılırsa eklenen örnekler silinir; ana dil değiştiyse
 *  örnekler yeni dilde yeniden eklenir (bkz. sample-content). */
export async function saveLook(form: FormData) {
  if (form.has('theme')) activateTheme(text(form, 'theme', 80) || null);
  if (form.get('sample') !== 'on') return void (await removeSampleContent());
  if (!canAddSamples()) return;
  try {
    await addSampleContent();
  } catch (err) {
    console.error('[setup] sample content:', err);
    throw new SetupError<'sampleFailed'>('sampleFailed');
  }
}

/** Görünen kategoriler, açık özellikler ve formların bot koruması. */
export function saveContent(form: FormData) {
  const on = (k: string) => form.get(k) === 'on';
  // Anahtarlar önce denetlenir: eksikse adımın hiçbir seçimi yazılmaz.
  if (captchaConfig().source !== 'env') {
    const turnstile = form.get('protection') === 'turnstile';
    const siteKey = text(form, 'siteKey', 200);
    const secretKey = text(form, 'secretKey', 200);
    if (turnstile && !(siteKey && secretKey)) throw new SetupError<'keysMissing'>('keysMissing');
    chooseCaptcha(turnstile ? { kind: 'turnstile', siteKey, secretKey } : { kind: 'none' });
  }
  // Form hangi modülleri sorduysa (gizli `modules` alanı) yalnızca onlar yazılır: listede olmayan bir modül,
  // kutusu işaretlenmedi diye kapatılmaz. Alan yoksa sihirbazın ilk hâlindeki iki modül.
  const offered = String(form.get('modules') ?? '').split(',').map((k) => moduleDef(k)).filter((m) => m !== null && m.group !== 'site' && m.key !== 'contact').map((m) => m!.key);
  for (const key of offered.length ? offered : (['newsletter', 'comments'] as const)) saveModule(key, { enabled: on(key) });
  if (on('comments')) setSetting('commentsDefault', 'on');
  setSetting('contactForm', on('contact') ? 'on' : 'off');
}
