/** Panel teması: "system" sistemi izler; seçim yalnızca bu tarayıcıda saklanır. */
export type Theme = 'system' | 'light' | 'dark';
export const THEME_KEY = 'yonetim-tema';

export function readTheme(): Theme {
  const t = localStorage.getItem(THEME_KEY);
  return t === 'light' || t === 'dark' ? t : 'system';
}

export function applyTheme(theme: Theme) {
  if (theme === 'system') localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new CustomEvent('yonetim:tema', { detail: theme }));
}
