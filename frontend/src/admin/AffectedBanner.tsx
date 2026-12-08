import { Banner } from '@astryxdesign/core/Banner'
import type { Affected } from '../api'
import { formatLocal, plural } from '../dates'

/** Записи, попавшие в нерабочее время: их нужно отменить или перенести вручную */
export function AffectedBanner({ affected, onDismiss }: { affected: Affected[]; onDismiss?: () => void }) {
  if (!affected.length) return null
  const n = affected.length
  return (
    <Banner
      status="warning"
      title={`${n} ${plural(n, 'запись попадает', 'записи попадают', 'записей попадают')} в нерабочее время — отмените ${plural(n, 'её', 'их', 'их')} или перенесите вручную`}
      isDismissable={Boolean(onDismiss)}
      dismissLabel="Закрыть"
      onDismiss={onDismiss}
    >
      <ul className="affected">
        {affected.map((a) => (
          <li key={a.id}>
            {/* Время в ISO уже со смещением центра — берём как написано */}
            <strong>{formatLocal(a.start.slice(0, 16))}</strong>, {a.name}, {a.phone}
          </li>
        ))}
      </ul>
    </Banner>
  )
}
