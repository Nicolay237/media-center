import type { ComponentType, SVGProps } from 'react'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { VStack } from '@astryxdesign/core/VStack'
import { CalendarDays, Moon, Sun, Sunrise } from 'lucide-react'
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

const GROUPS: { title: string; icon: ComponentType<SVGProps<SVGSVGElement>>; test: (h: number) => boolean }[] = [
  { title: 'Утро', icon: Sunrise, test: (h) => h < 12 },
  { title: 'День', icon: Sun, test: (h) => h >= 12 && h < 17 },
  { title: 'Вечер', icon: Moon, test: (h) => h >= 17 },
]

export function SlotList({ day, timezone, selected, nothingFree, onSelect }: Props) {
  const freeCount = useCountUp(day?.slots.filter((s) => s.available).length ?? 0, 500)
  if (!day) {
    return nothingFree ? (
      <EmptyState
        icon={<Icon icon={CalendarDays} size="lg" />}
        title="Свободного времени пока нет"
        description="Все ближайшие дни заняты. Загляните позже — мы регулярно открываем новые даты."
      />
    ) : (
      <EmptyState
        icon={<Icon icon={CalendarDays} size="lg" />}
        title="Выберите день"
        description="Дни, в которые есть свободное время, отмечены точкой."
      />
    )
  }

  const free = day.slots.filter((s) => s.available)

  if (!day.slots.length && day.note) {
    return (
      <EmptyState
        icon={<Icon icon={CalendarDays} size="lg" />}
        title={formatLongDate(day.date)}
        description={day.note}
      />
    )
  }

  return (
    <VStack as="section" gap={5} aria-label="Выбор времени">
      <VStack gap={1}>
        <Text type="supporting" color="secondary">
          {plural(freeCount, 'Свободен', 'Свободно', 'Свободно')} {freeCount}{' '}
          {plural(freeCount, 'вариант', 'варианта', 'вариантов')} времени
        </Text>
        <Heading level={2}>{formatLongDate(day.date)}</Heading>
      </VStack>

      {GROUPS.map((g) => {
        const items = free.filter((s) => g.test(hourIn(s.start, timezone)))
        if (!items.length) return null
        return (
          <VStack key={g.title} gap={2}>
            <HStack gap={1.5} vAlign="center">
              <Icon icon={g.icon} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                {g.title}
              </Text>
            </HStack>
            <HStack gap={2} wrap="wrap" role="group" aria-label={g.title}>
              {items.map((s) => (
                <ToggleButton
                  key={s.start}
                  label={formatTime(s.start, timezone)}
                  isPressed={selected === s.start}
                  onPressedChange={() => onSelect(s.start)}
                />
              ))}
            </HStack>
          </VStack>
        )
      })}
    </VStack>
  )
}
