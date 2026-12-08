import logo from '../assets/logo.webp'
import type { MouseEvent } from 'react'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Icon } from '@astryxdesign/core/Icon'
import { Moon, Sun } from 'lucide-react'
import { setTheme, useThemeMode } from '../theme'

/** Мягкие «плавающие» пятна на фоне — живой фон без отвлечения */
export function Backdrop() {
  return (
    <span className="backdrop" aria-hidden>
      <span className="blob blob--1" />
      <span className="blob blob--2" />
      <span className="blob blob--3" />
    </span>
  )
}

export function Brand({ suffix }: { suffix?: string }) {
  return (
    <a className="brand" href="/">
      <img className="brand__mark" src={logo} alt="" width={52} height={52} />
      Медиа-центр
      {suffix && <span className="brand__suffix">{suffix}</span>}
    </a>
  )
}

/** Кнопка светлой/тёмной темы: новая тема «раскрывается» кругом от кнопки */
export function ThemeToggle() {
  const mode = useThemeMode()
  const label = mode === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'

  function toggle(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setTheme(mode === 'dark' ? 'light' : 'dark', { x: r.left + r.width / 2, y: r.top + r.height / 2 })
  }

  return (
    <IconButton
      label={label}
      tooltip={label}
      variant="ghost"
      icon={<Icon icon={mode === 'dark' ? Sun : Moon} />}
      onClick={toggle}
    />
  )
}
