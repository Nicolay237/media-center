import type { CSSProperties } from 'react'
import { daysInMonth, formatLongDate, monthName, parseYmd, weekdayMon, ymd } from '../dates'
import type { Day } from '../api'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

interface Props {
  year: number
  month: number // 0-11
  direction: 1 | -1
  days: Record<string, Day>
  loading: boolean
  selected: string | null
  today: string
  canPrev: boolean
  canNext: boolean
  onPrev: () => void
  onNext: () => void
  onSelect: (date: string) => void
}

export function Calendar(p: Props) {
  const total = daysInMonth(p.year, p.month)
  const offset = weekdayMon(p.year, p.month, 1)
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ]

  return (
    <section className="calendar" aria-label="Выбор даты">
      <header className="calendar__head">
        <h2 className="calendar__title" aria-live="polite" key={`${p.year}-${p.month}`} data-dir={p.direction}>
          {monthName(p.month)} <span className="calendar__year">{p.year}</span>
        </h2>
        <div className="calendar__nav">
          <md-icon-button aria-label="Предыдущий месяц" disabled={!p.canPrev} onClick={p.onPrev}>
            <md-icon aria-hidden>chevron_left</md-icon>
          </md-icon-button>
          <md-icon-button aria-label="Следующий месяц" disabled={!p.canNext} onClick={p.onNext}>
            <md-icon aria-hidden>chevron_right</md-icon>
          </md-icon-button>
        </div>
      </header>

      <div
        className="calendar__grid"
        role="group"
        aria-label={`${monthName(p.month)} ${p.year}`}
        key={`${p.year}-${p.month}`}
        data-dir={p.direction}
        data-loading={p.loading || undefined}
      >
        {WEEKDAYS.map((w, i) => (
          <div key={w} className="calendar__weekday" data-weekend={i >= 5 || undefined} aria-hidden>
            {w}
          </div>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <div key={`e${i}`} />
          const key = ymd(p.year, p.month, d)
          const info = p.days[key]
          const free = info?.free_count ?? 0
          const enabled = free > 0
          const isSelected = p.selected === key
          return (
            <button
              key={key}
              type="button"
              className="day"
              disabled={!enabled}
              aria-pressed={isSelected}
              aria-label={`${formatLongDate(key)}${
                enabled ? `, свободно: ${free}` : info?.slots.length ? ', всё занято' : info ? ', выходной' : ', недоступно'
              }`}
              data-selected={isSelected || undefined}
              data-today={key === p.today || undefined}
              data-free={enabled || undefined}
              style={{ '--i': i } as CSSProperties}
              onClick={() => p.onSelect(key)}
            >
              <span className="day__num">{d}</span>
              {enabled && <span className="day__dot" aria-hidden />}
            </button>
          )
        })}
      </div>

      <p className="calendar__legend">
        <span className="legend-dot" aria-hidden /> есть свободное время
      </p>
    </section>
  )
}

export function monthOf(date: string) {
  const { y, m } = parseYmd(date)
  return { year: y, month: m }
}
