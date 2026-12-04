import {
  argbFromHex,
  hexFromArgb,
  Hct,
  MaterialDynamicColors,
  SchemeTonalSpot,
} from '@material/material-color-utilities'

/** Seed-цвет бренда — вся палитра строится от него. TonalSpot даёт мягкие, пастельные тона. */
export const SEED_COLOR = '#8FCFA4' // пастельный мятно-зелёный

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'mc-theme'

function schemeVars(isDark: boolean): string {
  // specVersion '2025' — цветовая спецификация M3 Expressive
  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(SEED_COLOR)), isDark, 0, '2025')
  const colors = new MaterialDynamicColors().allColors
    .filter((c) => !c.name.endsWith('palette_key_color'))
    .map((c) => `--md-sys-color-${c.name.replaceAll('_', '-')}: ${hexFromArgb(c.getArgb(scheme))};`)
    .join('\n')
  return `color-scheme: ${isDark ? 'dark' : 'light'}; --blob-opacity: ${isDark ? 0.3 : 0.75}; ${colors}`
}

/**
 * Без выбора пользователя тема следует системной; выбранная хранится в
 * атрибуте data-theme на <html> и в localStorage.
 */
export function applyTheme() {
  const light = schemeVars(false)
  const dark = schemeVars(true)
  const style = document.createElement('style')
  style.id = 'md-sys-color'
  style.textContent = `
:root { ${light} }
@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) { ${dark} } }
:root[data-theme='dark'] { ${dark} }
`
  document.head.prepend(style)

  const saved = readSaved()
  if (saved) document.documentElement.dataset.theme = saved
}

function readSaved(): Theme | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

export function currentTheme(): Theme {
  const attr = document.documentElement.dataset.theme
  if (attr === 'light' || attr === 'dark') return attr
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * Переключает тему с круговым «раскрытием» новой темы из точки (x, y) — через
 * View Transitions API. Где он не поддерживается, цвета просто плавно меняются.
 */
export function setTheme(next: Theme, origin?: { x: number; y: number }) {
  const apply = () => {
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* без сохранения — не страшно */
    }
  }

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!document.startViewTransition || reduce || !origin) {
    document.documentElement.classList.add('theme-fade')
    apply()
    setTimeout(() => document.documentElement.classList.remove('theme-fade'), 500)
    return
  }

  const { x, y } = origin
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  const transition = document.startViewTransition(apply)
  transition.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'cubic-bezier(0.3, 0, 0, 1)', pseudoElement: '::view-transition-new(root)' },
    )
  })
}
