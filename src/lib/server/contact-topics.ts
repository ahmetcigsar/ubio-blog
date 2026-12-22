// İletişim formundaki konu seçimi (İletişim sayfasının ayarları): her dilde satır satır yazılır, satırlar sırayla
// eşleşir. Mesajla varsayılan dildeki ad saklanır; ziyaretçi kendi dilindeki adı görür.
import { settingKey } from '../i18n';
import type { Locale } from '../locale';
import { getSettings } from './content';

export const MAX_TOPICS = 12;
const lines = (raw: string | undefined) => (raw ?? '').split('\n').map((l) => l.trim().slice(0, 60)).filter(Boolean).slice(0, MAX_TOPICS);

/** Kaydedilecek biçim: boş satırlar atılır, uzunlar kırpılır. */
export const cleanTopics = (raw: string) => lines(raw).join('\n');

/** Formdaki konular; tanımlı değilse boş (alan gösterilmez). Çevirisi olmayan konu varsayılan dilde görünür. */
export function contactTopics(locale: Locale): { value: string; label: string }[] {
  const s = getSettings();
  const own = lines(s[settingKey('contactTopics', locale)]);
  return lines(s.contactTopics).map((value, i) => ({ value, label: own[i] ?? value }));
}
