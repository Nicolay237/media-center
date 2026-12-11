import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { Check, Send, Trash2 } from 'lucide-react'
import { adminApi, type TelegramSettings } from '../api'

type ReminderUnit = 'minutes' | 'hours' | 'days'

const UNIT_MINUTES: Record<ReminderUnit, number> = { minutes: 1, hours: 60, days: 1440 }

function reminderParts(minutes: number): { amount: string; unit: ReminderUnit } {
  if (minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: 'days' }
  if (minutes % 60 === 0) return { amount: String(minutes / 60), unit: 'hours' }
  return { amount: String(minutes), unit: 'minutes' }
}

export function TelegramView({ onError }: { onError: (e: unknown) => void }) {
  const [settings, setSettings] = useState<TelegramSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [unit, setUnit] = useState<ReminderUnit>('minutes')
  const [chatId, setChatId] = useState('')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const requestVersion = useRef(0)

  useEffect(() => {
    const version = ++requestVersion.current
    adminApi.telegram()
      .then((current) => {
        if (requestVersion.current !== version) return
        const parts = reminderParts(current.reminder_minutes)
        setSettings(current)
        setAmount(parts.amount)
        setUnit(parts.unit)
      })
      .catch((e: unknown) => {
        if (requestVersion.current !== version) return
        onError(e)
        setError((e as Error).message)
      })
      .finally(() => {
        if (requestVersion.current === version) setLoading(false)
      })
    return () => {
      if (requestVersion.current === version) requestVersion.current += 1
    }
  }, [onError])

  function retryLoad() {
    setLoading(true)
    setError(null)
    const version = ++requestVersion.current
    adminApi.telegram()
      .then((current) => {
        if (requestVersion.current !== version) return
        const parts = reminderParts(current.reminder_minutes)
        setSettings(current)
        setAmount(parts.amount)
        setUnit(parts.unit)
      })
      .catch((e: unknown) => {
        if (requestVersion.current !== version) return
        onError(e)
        setError((e as Error).message)
      })
      .finally(() => {
        if (requestVersion.current === version) setLoading(false)
      })
  }

  const minutes = useMemo(() => {
    if (!/^\d+$/.test(amount)) return null
    const value = Number(amount) * UNIT_MINUTES[unit]
    return Number.isSafeInteger(value) && value >= 1 && value <= 10080 ? value : null
  }, [amount, unit])

  function changeUnit(nextUnit: ReminderUnit) {
    if (nextUnit === unit) return
    const currentValue = Number(amount)
    if (!Number.isSafeInteger(currentValue) || currentValue < 1) {
      setUnit(nextUnit)
      return
    }
    const currentMinutes = currentValue * UNIT_MINUTES[unit]
    if (currentMinutes % UNIT_MINUTES[nextUnit] === 0) {
      setAmount(String(currentMinutes / UNIT_MINUTES[nextUnit]))
      setUnit(nextUnit)
      setError(null)
    } else {
      const parts = reminderParts(currentMinutes)
      setAmount(parts.amount)
      setUnit(parts.unit)
      setError('Интервал сохранён точно в более мелких единицах.')
    }
  }

  async function saveReminder(event: FormEvent) {
    event.preventDefault()
    if (busy || minutes === null) return
    setBusy('reminder')
    setError(null)
    setNotice(null)
    try {
      const updated = await adminApi.saveTelegramReminder(minutes)
      setSettings(updated)
      setNotice('Время напоминания сохранено.')
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function addRecipient(event: FormEvent) {
    event.preventDefault()
    const normalizedId = chatId.trim()
    const normalizedName = name.trim()
    if (busy || !settings?.enabled || !/^[1-9]\d{0,15}$/.test(normalizedId) || !normalizedName) return
    setBusy('add')
    setError(null)
    setNotice(null)
    try {
      const updated = await adminApi.addTelegramRecipient({ chat_id: normalizedId, name: normalizedName })
      setSettings(updated)
      setChatId('')
      setName('')
      setNotice('Получатель добавлен.')
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function removeRecipient(id: string, recipientName: string) {
    if (!settings || busy || !confirm(`Удалить получателя «${recipientName}»?`)) return
    setBusy(`delete:${id}`)
    setError(null)
    setNotice(null)
    try {
      setSettings(await adminApi.deleteTelegramRecipient(id))
      setNotice(`Получатель «${recipientName}» удалён.`)
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function sendTest(id: string) {
    if (busy || !settings?.enabled) return
    setBusy(`test:${id}`)
    setError(null)
    setNotice(null)
    try {
      await adminApi.testTelegramRecipient(id)
      setNotice('Тестовое сообщение отправлено.')
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <Center minHeight={160}>
        <Spinner size="lg" aria-label="Загружаем настройки Telegram" />
      </Center>
    )
  }

  if (!settings) {
    return (
      <VStack gap={3}>
        {error && <Banner status="error" title={error} />}
        <Button
          label="Повторить"
          onClick={retryLoad}
          isDisabled={busy !== null}
        />
      </VStack>
    )
  }

  return (
    <VStack gap={5} className="telegram-admin">
      {!settings.enabled && (
        <Banner status="warning" title="Telegram-бот выключен. Добавьте токен и имя бота в настройки сервера." />
      )}
      {error && <Banner status="error" title={error} />}
      {notice && <Banner status="success" title={notice} />}

      <Card padding={5} elevation="low" className="panel">
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>Напоминание о съёмке</Heading>
            <Text color="secondary">Подписанный пользователь получит сообщение до назначенного времени.</Text>
          </VStack>
          <form onSubmit={saveReminder}>
            <VStack gap={3}>
              <TextInput
                label="Интервал до съёмки"
                type="text"
                inputMode="numeric"
                value={amount}
                onChange={(value) => setAmount(value.replace(/\D/g, '').slice(0, 5))}
                status={minutes === null && amount ? { type: 'error', message: 'Укажите интервал от 1 минуты до 7 дней.' } : undefined}
              />
              <SegmentedControl label="Единица времени" value={unit} onChange={(value) => changeUnit(value as ReminderUnit)}>
                <SegmentedControlItem value="minutes" label="Минуты" />
                <SegmentedControlItem value="hours" label="Часы" />
                <SegmentedControlItem value="days" label="Дни" />
              </SegmentedControl>
              <HStack wrap="wrap" gap={2} vAlign="center">
                <Button
                  type="submit"
                  variant="primary"
                  label="Сохранить время"
                  icon={<Icon icon={Check} />}
                  isLoading={busy === 'reminder'}
                  isDisabled={busy !== null || minutes === null || minutes === settings.reminder_minutes}
                />
                <Text color="secondary">Не больше 7 дней.</Text>
              </HStack>
            </VStack>
          </form>
        </VStack>
      </Card>

      <Card padding={5} elevation="low" className="panel">
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>Уведомления о новых заявках</Heading>
            <Text color="secondary">Добавьте сотрудников, которым бот будет сообщать о новых записях.</Text>
          </VStack>
          {settings.bot_username ? (
            <Text color="secondary">
              Откройте <a href={`https://t.me/${encodeURIComponent(settings.bot_username)}`} target="_blank" rel="noreferrer">@{settings.bot_username}</a>, отправьте боту команду <b>/id</b> и добавьте полученный ID ниже.
            </Text>
          ) : (
            <Text color="secondary">Укажите имя бота в настройках сервера, чтобы получить ссылку для подключения.</Text>
          )}

          <form onSubmit={addRecipient} className="telegram-admin__form">
            <VStack gap={3}>
              <TextInput
                label="Имя сотрудника"
                value={name}
                onChange={(value) => setName(value.slice(0, 80))}
                isRequired
                autoComplete="name"
              />
              <TextInput
                label="Telegram ID из команды /id"
                value={chatId}
                onChange={(value) => setChatId(value.replace(/\D/g, '').slice(0, 16))}
                type="text"
                inputMode="numeric"
                isRequired
                description="ID — только цифры, до 16 знаков. Username вместо ID не подойдёт."
              />
              <Button
                type="submit"
                variant="primary"
                label="Добавить сотрудника"
                icon={<Icon icon={Send} />}
                isLoading={busy === 'add'}
                isDisabled={busy !== null || !settings.enabled || !name.trim() || !/^[1-9]\d{0,15}$/.test(chatId.trim())}
              />
            </VStack>
          </form>

          {settings.recipients.length === 0 ? (
            <Text color="secondary">Получателей пока нет. Добавьте первого сотрудника по его Telegram ID.</Text>
          ) : (
            <ul className="telegram-recipients">
              {settings.recipients.map((recipient) => (
                <li key={recipient.chat_id} className="telegram-recipient">
                  <VStack gap={1} className="telegram-recipient__identity">
                    <Text weight="semibold">{recipient.name}</Text>
                    <Text type="supporting" color="secondary">ID: {recipient.chat_id}</Text>
                  </VStack>
                  <HStack gap={1} wrap="wrap" className="telegram-recipient__actions">
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Отправить тест"
                      icon={<Icon icon={Send} />}
                      isLoading={busy === `test:${recipient.chat_id}`}
                      isDisabled={busy !== null || !settings.enabled}
                      onClick={() => void sendTest(recipient.chat_id)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Удалить"
                      icon={<Icon icon={Trash2} />}
                      isLoading={busy === `delete:${recipient.chat_id}`}
                      isDisabled={busy !== null}
                      onClick={() => void removeRecipient(recipient.chat_id, recipient.name)}
                    />
                  </HStack>
                </li>
              ))}
            </ul>
          )}
        </VStack>
      </Card>
    </VStack>
  )
}
