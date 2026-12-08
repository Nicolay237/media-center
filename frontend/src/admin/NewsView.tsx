import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import { Pencil, Send, Trash2 } from 'lucide-react'
import { adminApi, api, type News } from '../api'
import { dateIn, formatLocal } from '../dates'

const TITLE_MAX = 150
const BODY_MAX = 3000

export function NewsView({ onError }: { onError: (e: unknown) => void }) {
  const toast = useToast()
  const [list, setList] = useState<News[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [until, setUntil] = useState('')
  const [saving, setSaving] = useState(false)
  const [today, setToday] = useState('')

  // «Сегодня» — по часовому поясу центра, а не браузера
  useEffect(() => {
    api
      .config()
      .then((c) => setToday(dateIn(new Date().toISOString(), c.timezone)))
      .catch(() => setToday(new Intl.DateTimeFormat('en-CA').format(new Date())))
  }, [])

  const load = useCallback(() => {
    adminApi
      .adminNews()
      .then((l) => setList([...l].sort((a, b) => b.created_at.localeCompare(a.created_at))))
      .catch((e) => {
        onError(e)
        setError((e as Error).message)
      })
  }, [onError])

  useEffect(load, [load])

  function reset() {
    setEditing(null)
    setTitle('')
    setBody('')
    setUntil('')
  }

  function edit(n: News) {
    setEditing(n.id)
    setTitle(n.title)
    setBody(n.body)
    setUntil(n.visible_until ?? '')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function submit() {
    if (!title.trim() || !body.trim()) return
    setSaving(true)
    setError(null)
    const payload = { title: title.trim(), body: body.trim(), visible_until: until || null }
    try {
      if (editing === null) await adminApi.createNews(payload)
      else await adminApi.updateNews(editing, payload)
      toast({ body: editing === null ? 'Новость опубликована' : 'Новость сохранена', uniqueID: 'news-saved' })
      reset()
      load()
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function remove(n: News) {
    if (!confirm(`Удалить новость «${n.title}»?`)) return
    try {
      await adminApi.deleteNews(n.id)
      if (editing === n.id) reset()
      load()
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    }
  }

  return (
    <VStack gap={5} className="news-admin">
      <Card padding={5} elevation="low" className="panel">
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>{editing === null ? 'Новая новость' : 'Редактирование новости'}</Heading>
            <Text color="secondary">Новости показываются над календарём на странице записи</Text>
          </VStack>
          <TextInput label="Заголовок" value={title} onChange={(v) => setTitle(v.slice(0, TITLE_MAX))} />
          <TextArea label="Текст" rows={4} value={body} onChange={(v) => setBody(v.slice(0, BODY_MAX))} />
          <div className="news-admin__until">
            <DateInput
              label="Показывать до"
              isOptional
              hasClear
              weekStartsOn="mon"
              presentation="adaptive-bottom-sheet"
              value={until ? (until as never) : undefined}
              onChange={(v) => setUntil(v ?? '')}
            />
          </div>
          <HStack gap={2} wrap="wrap">
            <Button
              variant="primary"
              label={editing === null ? 'Опубликовать' : 'Сохранить'}
              icon={<Icon icon={Send} />}
              isLoading={saving}
              isDisabled={!title.trim() || !body.trim()}
              onClick={submit}
            />
            {editing !== null && <Button variant="ghost" label="Отмена" onClick={reset} />}
          </HStack>
        </VStack>
      </Card>

      {error && <Banner status="error" title={error} />}

      {!list && !error && (
        <Center minHeight={160}>
          <Spinner size="lg" aria-label="Загружаем новости" />
        </Center>
      )}
      {list && !list.length && <Text color="secondary">Новостей пока нет.</Text>}
      {list && list.length > 0 && (
        <ul className="news-list">
          {list.map((n) => {
            const hidden = Boolean(today) && n.visible_until !== null && n.visible_until < today
            return (
              <li key={n.id}>
                <Card padding={4} elevation="low" className="panel news-item" data-hidden={hidden || undefined}>
                  <VStack gap={2}>
                    <HStack hAlign="between" vAlign="start" gap={2} wrap="wrap">
                      <VStack gap={0.5} className="news-item__head">
                        <Heading level={3}>{n.title}</Heading>
                        <Text type="supporting" color="secondary">
                          {formatLocal(n.created_at.slice(0, 10))}
                        </Text>
                      </VStack>
                      <HStack gap={1} vAlign="center">
                        {hidden ? (
                          <Badge label="скрыта" />
                        ) : (
                          n.visible_until && <Badge variant="info" label={`до ${formatLocal(n.visible_until)}`} />
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Изменить"
                          icon={<Icon icon={Pencil} />}
                          onClick={() => edit(n)}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Удалить"
                          icon={<Icon icon={Trash2} />}
                          onClick={() => remove(n)}
                        />
                      </HStack>
                    </HStack>
                    <p className="news-item__body">{n.body}</p>
                  </VStack>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </VStack>
  )
}
