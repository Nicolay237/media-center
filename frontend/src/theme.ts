import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

export type Mode = 'light' | 'dark'

const STORAGE_KEY = 'mc-theme'
const listeners = new Set<() => void>()
const mq = matchMedia('(prefers-color-scheme: dark)')
let saved: Mode | null = readSaved()

// Пока пользователь не выбрал тему сам — следуем системной
mq.addEventListener('change', () => emit())

function readSaved(): Mode | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

function emit() {
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function currentTheme(): Mode {
  return saved ?? (mq.matches ? 'dark' : 'light')
}

/** Текущий режим (светлый/тёмный) для <Theme mode> и кнопки переключения */
export function useThemeMode(): Mode {
  return useSyncExternalStore(subscribe, currentTheme)
}

/**
 * Переключает тему с круговым «раскрытием» новой темы из точки (x, y) — через
 * View Transitions API. Где он не поддерживается, цвета просто меняются.
 */
export function setTheme(next: Mode, origin?: { x: number; y: number }) {
  const apply = () => {
    saved = next
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* без сохранения — не страшно */
    }
    // React должен перерисоваться до снимка «после» у View Transition
    flushSync(emit)
  }

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!document.startViewTransition || reduce || !origin) {
    apply()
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
