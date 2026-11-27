import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { money, parseMoney } from '../format'
import styles from './AmountInput.module.css'
import { cx } from './cx'

type Props = {
  /** Integer cents. */
  value: number
  /** Called with the new cents when it changed. Return the mutation promise so the cell shows the typed value until data refreshes. */
  onCommit: (cents: number) => void | Promise<unknown>
  /** What this amount is, e.g. `Budgeted for Groceries`. */
  'aria-label': string
  isDisabled?: boolean
  className?: string
}

/**
 * A money cell you click to edit. Enter or Tab commits, Esc cancels.
 * Arithmetic works (`40*3`), and a leading `+`, `*` or `/` applies to the current value (`+10`).
 */
export function AmountInput({ value, onCommit, isDisabled, className, ...rest }: Props) {
  const [editing, setEditing] = useState(false)
  const [pending, setPending] = useState<number | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const shown = pending ?? value

  useEffect(() => {
    if (!editing && refocus.current) button.current?.focus()
    refocus.current = false
  }, [editing])

  function finish(text: string | null, viaKeyboard: boolean) {
    refocus.current = viaKeyboard
    setEditing(false)
    const next = text === null ? null : text.trim() === '' ? 0 : parseMoney(text, value)
    if (next === null || next === value) return
    setPending(next)
    void Promise.resolve(onCommit(next))
      .catch(() => {})
      .finally(() => setPending(null))
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') finish(e.currentTarget.value, true)
    else if (e.key === 'Escape') finish(null, true)
    else return
    e.preventDefault()
  }

  if (editing) {
    return (
      <input
        className={cx(styles.cell, styles.input, className)}
        aria-label={rest['aria-label']}
        inputMode="decimal"
        autoComplete="off"
        defaultValue={money(value)}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={onKeyDown}
        onBlur={(e) => editing && finish(e.currentTarget.value, false)}
      />
    )
  }
  return (
    <button
      ref={button}
      type="button"
      data-money=""
      className={cx(styles.cell, styles.button, shown === 0 && styles.zero, className)}
      aria-label={`${rest['aria-label']}, ${money(shown)}. Edit`}
      disabled={isDisabled}
      onClick={() => setEditing(true)}
    >
      {money(shown)}
    </button>
  )
}
