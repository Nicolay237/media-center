import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Theme } from '@astryxdesign/core/theme'
import { themes, defaultThemeSlug } from '../astryx-themes'
import { useThemeMode } from '../theme'

/**
 * Портал в <body> с той же темой: токены Astryx действуют только внутри <Theme>.
 * isInverted — контрастная плашка: в светлой теме тёмная и наоборот, с кнопками
 * в цветах своего режима.
 */
export function ThemedPortal({ children, isInverted = false }: { children: ReactNode; isInverted?: boolean }) {
  const mode = useThemeMode()
  const shown = isInverted ? (mode === 'dark' ? 'light' : 'dark') : mode
  return createPortal(
    <Theme theme={themes[defaultThemeSlug]} mode={shown}>
      {children}
    </Theme>,
    document.body,
  )
}
