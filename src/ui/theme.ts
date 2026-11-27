// The theme preference lives in this browser (the browser engine cannot read its global prefs back).
export type Theme = 'light' | 'dark' | 'midnight' | 'auto'
const KEY = 'theme'
const themes: readonly string[] = ['light', 'dark', 'midnight']
const systemDark = matchMedia('(prefers-color-scheme: dark)')

export const getTheme = (): Theme => {
  const saved = localStorage.getItem(KEY)
  return saved && themes.includes(saved) ? (saved as Theme) : 'auto'
}

/** `<html data-theme>` is always a real token set: `auto` resolves to light or dark from the system. */
function apply() {
  const theme = getTheme()
  document.documentElement.dataset.theme = theme === 'auto' ? (systemDark.matches ? 'dark' : 'light') : theme
}

/** Saves the preference and applies it. The page cross-fades as one picture (base.css, `data-dir='theme'`), which costs a fraction of fading every element's colours. */
export function setTheme(theme: Theme) {
  localStorage.setItem(KEY, theme)
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply()
  const root = document.documentElement
  root.dataset.dir = 'theme'
  void document.startViewTransition(apply).finished.finally(() => root.dataset.dir === 'theme' && (root.dataset.dir = 'nav'))
}

systemDark.addEventListener('change', apply)
apply()
