interface Props {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}

/**
 * Переключатель в стиле M3, полностью управляемый React.
 *
 * Не используем md-switch: у веб-компонента своё внутреннее состояние, и React
 * обновляет его `selected`, только когда значение в React меняется. Если событие
 * переключения не дошло до обработчика, переключатель визуально щёлкал, а данные
 * формы оставались прежними — в админке сохранялось не то, что видно на экране.
 * Здесь вид всегда строится из `checked`, расхождение невозможно.
 */
export function Switch({ checked, onChange, label, disabled }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="m3-switch"
      data-checked={checked || undefined}
      onClick={(e) => {
        // Переключатель может стоять внутри <label> — не даём клику уйти дальше
        e.preventDefault()
        e.stopPropagation()
        onChange(!checked)
      }}
    >
      <span className="m3-switch__handle">
        <md-icon aria-hidden>{checked ? 'check' : 'close'}</md-icon>
      </span>
    </button>
  )
}
