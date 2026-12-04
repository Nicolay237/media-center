import type { CSSProperties } from 'react'
import type { Day } from '../api'
import { formatLongDate, formatTime, hourIn, plural } from '../dates'
import { useCountUp } from '../hooks'

interface Props {
  day: Day | null
  timezone: string
  selected: string | null
  nothingFree?: boolean
  onSelect: (start: string) => void
}

const GROUPS = [
  { title: 'Утро', icon: 'wb_twilight', test: (h: number) => h < 12 },
  { title: 'День', icon: 'light_mode', test: (h: number) => h >= 12 && h < 17 },
  { title: 'Вечер', icon: 'dark_mode', test: (h: number) => h >= 17 },
]

export function SlotList({ day, timezone, selected, nothingFree, onSelect }: Props) {
  const freeCount = useCountUp(day?.slots.filter((s) => s.available).length ?? 0, 500)
  if (!day) {
    return (
      <div className="empty">
        <div className="empty__shape" aria-hidden>
          <md-icon aria-hidden>calendar_month</md-icon>
        </div>
        {nothingFree ? (
          <>
            <p className="empty__title">Свободного времени пока нет</p>
            <p className="empty__text">Все ближайшие дни заняты. Загляните позже — мы регулярно открываем новые даты.</p>
          </>
        ) : (
          <>
            <p className="empty__title">Выберите день</p>
            <p className="empty__text">Дни, в которые есть свободное время, отмечены точкой.</p>
          </>
        )}
      </div>
    )
  }

  const free = day.slots.filter((s) => s.available)

  return (
    <section className="slots" aria-label="Выбор времени">
      <header className="pane-head">
        <p className="pane-head__eyebrow">
          {plural(freeCount, 'Свободен', 'Свободно', 'Свободно')} {freeCount} {plural(freeCount, 'вариант', 'варианта', 'вариантов')} времени
        </p>
        <h2 className="pane-head__title">{formatLongDate(day.date)}</h2>
      </header>

      {GROUPS.map((g) => {
        const items = free.filter((s) => g.test(hourIn(s.start, timezone)))
        if (!items.length) return null
        return (
          <div key={g.title} className="slot-group">
            <h3 className="slot-group__title">
              <md-icon aria-hidden>{g.icon}</md-icon>
              {g.title}
            </h3>
            <div className="slot-group__chips" role="group" aria-label={g.title}>
              {items.map((s, i) => (
                <button
                  key={s.start}
                  type="button"
                  aria-pressed={selected === s.start}
                  className="slot"
                  style={{ '--i': i } as CSSProperties}
                  data-selected={selected === s.start || undefined}
                  onClick={() => onSelect(s.start)}
                >
                  {formatTime(s.start, timezone)}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}
