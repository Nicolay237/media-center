import { useEffect, useRef, useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { Megaphone } from 'lucide-react'
import { api, type News } from '../api'
import { formatLocal } from '../dates'

const SHOWN = 2

function NewsCard({ item }: { item: News }) {
  const bodyRef = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [overflow, setOverflow] = useState(false)

  // Измеряем в свёрнутом виде: кнопка нужна, только если текст реально обрезан
  useEffect(() => {
    const el = bodyRef.current
    if (!el || open) return
    const check = () => setOverflow(el.scrollHeight > el.clientHeight + 1)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [open, item.body])

  return (
    <article className="news-card">
      <span className="news-card__icon" aria-hidden>
        <Icon icon={Megaphone} size="sm" />
      </span>
      <div className="news-card__text">
        <h2 className="news-card__title">{item.title}</h2>
        <p className="news-card__body" ref={bodyRef} data-clamped={!open || undefined}>
          {item.body}
        </p>
        {(overflow || open) && (
          <div>
            <Button
              variant="ghost"
              size="sm"
              label={open ? 'Свернуть' : 'Подробнее'}
              onClick={() => setOpen((o) => !o)}
            />
          </div>
        )}
        <Text type="supporting" color="secondary">
          {formatLocal(item.created_at.slice(0, 10))}
        </Text>
      </div>
    </article>
  )
}

/** Новости центра над календарём; при ошибке или пустом списке ничего не показываем */
export function NewsFeed() {
  const [items, setItems] = useState<News[]>([])
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    api
      .news(10)
      .then(setItems)
      .catch(() => setItems([]))
  }, [])

  if (!items.length) return null
  const shown = expanded ? items : items.slice(0, SHOWN)

  return (
    <VStack as="section" gap={3} aria-label="Новости" hAlign="stretch">
      {shown.map((n) => (
        <NewsCard key={n.id} item={n} />
      ))}
      {items.length > SHOWN && (
        <div>
          <Button
            variant="ghost"
            size="sm"
            label={expanded ? 'Свернуть' : `Все новости (${items.length})`}
            onClick={() => setExpanded((e) => !e)}
          />
        </div>
      )}
    </VStack>
  )
}
