import { useEffect, useState, type MouseEvent } from 'react'
import { currentTheme, setTheme, type Theme } from '../theme'

/** Мягкие «плавающие» пятна на фоне — живой фон без отвлечения */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden>
      <span className="blob blob--1" />
      <span className="blob blob--2" />
      <span className="blob blob--3" />
      <span className="blob blob--4" />
    </div>
  )
}

export function Brand({ suffix }: { suffix?: string }) {
  return (
    <a className="brand" href="/">
      <span className="brand__mark" aria-hidden>
        <md-icon aria-hidden>spa</md-icon>
      </span>
      Медиа-центр
      {suffix && <span className="brand__suffix">{suffix}</span>}
    </a>
  )
}

/** Кнопка светлой/тёмной темы: иконки солнца и луны «перекатываются» друг в друга */
export function ThemeToggle() {
  const [theme, setState] = useState<Theme>(currentTheme)

  useEffect(() => {
    // Пока пользователь не выбрал тему сам — следуем системной
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setState(currentTheme())
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  function toggle(e: MouseEvent<HTMLElement>) {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    const r = e.currentTarget.getBoundingClientRect()
    setState(next)
    setTheme(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 })
  }

  const label = theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'
  return (
    <button type="button" className="theme-toggle" data-theme={theme} aria-label={label} title={label} onClick={toggle}>
      <md-icon className="theme-toggle__sun">light_mode</md-icon>
      <md-icon className="theme-toggle__moon">dark_mode</md-icon>
    </button>
  )
}
