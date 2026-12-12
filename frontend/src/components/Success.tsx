import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { Mail, Plus, Send } from 'lucide-react'
import type { Booking } from '../api'

/** Круг с мягкими волнами по краю */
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
const CONFETTI_COLORS = ['accent', 'success', 'warning', 'info', 'text-green']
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
          '--c': `var(--color-${CONFETTI_COLORS[i % CONFETTI_COLORS.length]})`,
          shape: SHAPES[i % SHAPES.length],
        }
      }),
    [],
  )
  return (
    <span className="confetti" aria-hidden>
      {pieces.map(({ shape, ...style }, i) => (
        <span key={i} data-shape={shape} style={style as CSSProperties} />
      ))}
    </span>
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
    <VStack as="section" gap={3} hAlign="center" className="success">
      <span className="success__badge" aria-hidden>
        <Confetti />
        <svg viewBox="0 0 100 100">
          <path d={COOKIE} />
        </svg>
        <svg className="success__check" viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <h2 className="success__title" ref={titleRef} tabIndex={-1}>
        Вы записаны на съёмку
      </h2>
      <Text type="large" weight="semibold" color="accent">
        {summary}
      </Text>
      <Text as="p" color="secondary" justify="center" textWrap="pretty">
        {booking.name}, ваша заявка №{booking.id} принята. Если понадобятся подробности, мы свяжемся с вами.
      </Text>
      <VStack as="section" gap={2} hAlign="center" className="success__notifications">
        <h3 className="success__notifications-title">
          {booking.telegram_url ? 'Куда присылать уведомления?' : 'Уведомления'}
        </h3>
        <Text as="p" color="secondary" justify="center" textWrap="pretty">
          {booking.telegram_url
            ? 'Напомним о съёмке и сообщим, если запись отменят.'
            : 'Telegram временно недоступен. Уведомления по почте появятся позже.'}
        </Text>
        <HStack as="nav" gap={1.5} hAlign="center" wrap="wrap" className="success__notification-actions">
          <Button
            variant="primary"
            label="Telegram"
            icon={<Icon icon={Send} />}
            isDisabled={!booking.telegram_url}
            {...(booking.telegram_url
              ? { href: booking.telegram_url, target: '_blank', rel: 'noreferrer' }
              : {})}
          />
          <Button
            label="По почте · Скоро"
            icon={<Icon icon={Mail} />}
            isDisabled
          />
        </HStack>
        {booking.telegram_url && (
          <Text as="p" color="secondary" justify="center" textWrap="pretty">
            Откройте Telegram и нажмите «Запустить», чтобы подключить уведомления.
          </Text>
        )}
      </VStack>
      <Button label="Новая заявка" icon={<Icon icon={Plus} />} onClick={onDone} />
    </VStack>
  )
}
