import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import type { Booking } from '../api'

/** Форма «cookie» из библиотеки фигур M3 Expressive: круг с мягкими волнами по краю */
function cookiePath(lobes = 9, r = 46, amp = 4, cx = 50, cy = 50) {
  const pts: string[] = []
  const steps = 180
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2
    const rr = r + amp * Math.cos(lobes * t)
    pts.push(`${(cx + rr * Math.cos(t)).toFixed(2)},${(cy + rr * Math.sin(t)).toFixed(2)}`)
  }
  return `M${pts.join('L')}Z`
}

const COOKIE = cookiePath()
const CONFETTI_COLORS = ['primary', 'tertiary', 'secondary', 'primary-container', 'tertiary-container']
const SHAPES = ['circle', 'square', 'pill']

/** Конфетти: частицы разлетаются из центра бейджа и падают */
function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => {
        const angle = (i / 42) * Math.PI * 2 + Math.random() * 0.4
        const dist = 120 + Math.random() * 160
        return {
          '--x': `${Math.cos(angle) * dist}px`,
          '--y': `${Math.sin(angle) * dist * 0.7 - 60}px`,
          '--r': `${Math.round(Math.random() * 720 - 360)}deg`,
          '--d': `${Math.round(Math.random() * 120)}ms`,
          '--c': `var(--md-sys-color-${CONFETTI_COLORS[i % CONFETTI_COLORS.length]})`,
          shape: SHAPES[i % SHAPES.length],
        }
      }),
    [],
  )
  return (
    <div className="confetti" aria-hidden>
      {pieces.map(({ shape, ...style }, i) => (
        <span key={i} data-shape={shape} style={style as CSSProperties} />
      ))}
    </div>
  )
}

interface Props {
  booking: Booking
  summary: string
  onDone: () => void
}

export function Success({ booking, summary, onDone }: Props) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => titleRef.current?.focus(), [])
  return (
    <section className="success">
      <div className="success__badge" aria-hidden>
        <Confetti />
        <svg viewBox="0 0 100 100">
          <path d={COOKIE} />
        </svg>
        <svg className="success__check" viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </div>
      <h2 className="success__title" ref={titleRef} tabIndex={-1}>Заявка отправлена!</h2>
      <p className="success__when">{summary}</p>
      <p className="success__text">
        {booking.name}, время съёмок за вами. Номер заявки — <b>№{booking.id}</b>.
        Сотрудник медиастудии свяжется с вами, если понадобятся детали.
      </p>
      <md-filled-tonal-button onClick={onDone}>
        <md-icon aria-hidden slot="icon">add</md-icon>
        Новая заявка
      </md-filled-tonal-button>
    </section>
  )
}
