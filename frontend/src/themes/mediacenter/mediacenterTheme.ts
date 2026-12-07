import { defineTheme } from '@astryxdesign/core/theme'
import { matchaTheme } from '@astryxdesign/theme-matcha/built'

/**
 * Тема Медиа-центра: matcha (землистые зелёные) со скруглёнными кнопками.
 * В сборке matcha не задан --radius-full, из-за чего «таблетки» становились
 * прямоугольниками, — задаём его явно и скругляем кнопки и бейджи.
 * Рукописный Playwrite у заголовков matcha не содержит кириллицу (буквы
 * уходили в запасной шрифт, а цифры оставались рукописными) — заголовки
 * целиком набираем шрифтом с засечками.
 */
export const mediacenterTheme = defineTheme({
  name: 'mediacenter',
  extends: matchaTheme,
  // typography заменяется целиком, поэтому повторяем настройки matcha
  typography: {
    scale: { base: 16, ratio: 1.25 },
    body: {
      family: 'DM Sans',
      fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    },
    heading: {
      family: 'Georgia',
      fallbacks: '"Noto Serif", "Times New Roman", Times, serif',
    },
    code: {
      family: 'JetBrains Mono',
      fallbacks: '"SF Mono", Monaco, Consolas, monospace',
    },
  },
  tokens: {
    '--radius-full': '9999px',
  },
  components: {
    button: { base: { borderRadius: '9999px' } },
    badge: { base: { borderRadius: '9999px' } },
    // Кнопки выбора времени: «таблетки» с обводкой, выбранная — залита акцентом
    'toggle-button': {
      base: {
        borderRadius: '9999px',
        boxShadow: 'inset 0 0 0 1px var(--color-border-emphasized)',
      },
      isPressed: { boxShadow: 'none' },
    },
  },
})
