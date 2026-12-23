// Saate göre selamlama (panelin Özet sayfası ve giriş sayfası): sitenin saat dilimiyle.
import { pt } from './pt';
import { zonedHour } from './time';

export function greetingNow(now = new Date()): string {
  const hour = zonedHour(now);
  return hour < 5 ? pt('Good night') : hour < 12 ? pt('Good morning') : hour < 18 ? pt('Good afternoon') : pt('Good evening');
}
/** "Günaydın, Ahmet"; ad yoksa yalnızca selam. */
export const greetByName = (name: string | undefined, now = new Date()) => (name ? pt('{greeting}, {name}', { greeting: greetingNow(now), name }) : greetingNow(now));
