import type { CSSProperties } from 'react'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Icon } from '@astryxdesign/core/Icon'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { daysInMonth, formatLongDate, monthName, weekdayMon, ymd } from '../dates'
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

/**
 * Свой календарь вместо Calendar из Astryx: в каждом дне нужна отметка
 * «есть свободное время» и число свободных окон для скринридера.
 */
export function Calendar(p: Props) {
  const total = daysInMonth(p.year, p.month)
  const offset = weekdayMon(p.year, p.month, 1)
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ]

  return (
    <section className="calendar" aria-label="Выбор даты">
      <HStack hAlign="between" vAlign="center" gap={2}>
        <h2 className="calendar__title" aria-live="polite" key={`${p.year}-${p.month}`} data-dir={p.direction}>
          {monthName(p.month)} <span className="calendar__year">{p.year}</span>
        </h2>
        <HStack gap={1}>
          <IconButton
            label="Предыдущий месяц"
            variant="ghost"
            icon={<Icon icon="chevronLeft" />}
            isDisabled={!p.canPrev}
            onClick={p.onPrev}
          />
          <IconButton
            label="Следующий месяц"
            variant="ghost"
            icon={<Icon icon="chevronRight" />}
            isDisabled={!p.canNext}
            onClick={p.onNext}
          />
        </HStack>
      </HStack>

      <ol
        className="calendar__grid"
        aria-label={`${monthName(p.month)} ${p.year}`}
        key={`${p.year}-${p.month}`}
        data-dir={p.direction}
        data-loading={p.loading || undefined}
      >
        {WEEKDAYS.map((w, i) => (
          <li key={w} className="calendar__weekday" data-weekend={i >= 5 || undefined} aria-hidden>
            {w}
          </li>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <li key={`e${i}`} aria-hidden />
          const key = ymd(p.year, p.month, d)
          const info = p.days[key]
          const free = info?.free_count ?? 0
          const enabled = free > 0
          const isSelected = p.selected === key
          return (
            <li key={key}>
              <button
                type="button"
                className="day"
                disabled={!enabled}
                aria-pressed={isSelected}
                aria-label={`${formatLongDate(key)}${
                  enabled
                    ? `, свободно: ${free}`
                    : info?.slots.length
                      ? ', всё занято'
                      : info
                        ? info.note
                          ? `, не работаем: ${info.note}`
                          : ', выходной'
                        : ', недоступно'
                }`}
                title={info?.note ?? undefined}
                data-selected={isSelected || undefined}
                data-today={key === p.today || undefined}
                data-free={enabled || undefined}
                style={{ '--i': i } as CSSProperties}
                onClick={() => p.onSelect(key)}
              >
                {d}
                {enabled && <span className="day__dot" aria-hidden />}
              </button>
            </li>
          )
        })}
      </ol>

      <HStack gap={2} vAlign="center">
        <span className="legend-dot" aria-hidden />
        <Text type="supporting" color="secondary">
          есть свободное время
        </Text>
      </HStack>
    </section>
  )
}
